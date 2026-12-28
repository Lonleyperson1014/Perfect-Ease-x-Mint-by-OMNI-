import express from "express";
import crypto from "crypto";
import { store, appendAuditLog, broadcastEvent, subscribeEvents, resetStore } from "../store.js";
import { mintDppFromPayment } from "../services/dppMinter.js";

const router = express.Router();
const WEBHOOK_SECRET = process.env.SANDBOX_WEBHOOK_SECRET || "omni_bcb_sandbox_secret";

function buildBrCodePayload({ paymentId, type, pixKeyType, pixKey, amount, currency, sku }) {
  const raw = JSON.stringify({
    format: "BR_CODE_SIM_V1",
    txid: paymentId,
    transferType: type,
    key: { type: pixKeyType, value: pixKey },
    amount,
    currency,
    assetBatchSku: sku || null,
  });
  const crcSim = crypto
    .createHash("sha256")
    .update(raw)
    .digest("hex")
    .slice(0, 4)
    .toUpperCase();

  return {
    payloadFormatIndicator: "01",
    pointOfInitiationMethod: type === "P2B" ? "12" : "11",
    merchantAccountInformation: {
      gui: "br.gov.bcb.pix.sim",
      keyType: pixKeyType,
      key: pixKey,
    },
    transactionAmount: Number(amount).toFixed(2),
    currencyCode: currency,
    txid: paymentId,
    sku: sku || "GEN-BATCH-001",
    crcSim,
  };
}

function signPayload(rawBody) {
  return crypto.createHmac("sha256", WEBHOOK_SECRET).update(rawBody).digest("hex");
}

// SSE live telemetry feed for split-screen dashboard
router.get("/events", (req, res) => {
  res.setHeader("Content-Type", "text/event-stream");
  res.setHeader("Cache-Control", "no-cache");
  res.setHeader("Connection", "keep-alive");
  res.flushHeaders();
  res.write(`event: connected\ndata: ${JSON.stringify({ ok: true })}\n\n`);
  subscribeEvents(res);
});

// 1. Initiate Perfect Ease payment & generate BR Code JSON payload
router.post("/payments/initiate", (req, res) => {
  const {
    type = "P2B",
    pixKeyType = "CNPJ",
    pixKey = "12.345.678/0001-90",
    amount = 250,
    currency = "BRL",
    sku = "BATCH-LIVE-01",
    bandwidthProfile = "constrained_3g",
  } = req.body || {};

  const paymentId = `pay_${crypto.randomUUID().slice(0, 8)}`;
  const brCodePayload = buildBrCodePayload({
    paymentId,
    type,
    pixKeyType,
    pixKey,
    amount,
    currency,
    sku,
  });

  const payment = {
    paymentId,
    rail: "PERFECT_EASE_SPI_SIM",
    type,
    pixKeyType,
    pixKey,
    amount: Number(amount),
    currency,
    sku,
    bandwidthProfile,
    status: "INITIATED",
    clearingMs: null,
    brCodePayload,
    createdAt: new Date().toISOString(),
  };

  store.payments.unshift(payment);
  broadcastEvent("payment_initiated", payment);

  appendAuditLog({
    category: "PAYMENT",
    actor: "perfect-ease-gateway",
    action: "BR_CODE_PAYMENT_INITIATED",
    refId: paymentId,
    status: "OK",
    details: `${type} transfer of ${amount} ${currency} via ${pixKeyType}.`,
  });

  const webhookBody = JSON.stringify({
    event: "spi.payment.confirmed",
    paymentId,
    status: "SETTLED",
    clearingMs: 1640,
    bandwidthProfile,
  });

  res.status(201).json({
    payment,
    suggestedWebhookHeaders: {
      "x-omni-signature": signPayload(webhookBody),
    },
  });
});

// 2. Simulated SPI webhook -> verifies HMAC -> triggers Mint by OMNI DPP 2.0 minting
router.post("/webhooks/payment-confirmed", (req, res) => {
  const signature = req.header("x-omni-signature");
  const rawBody = req.rawBody || JSON.stringify(req.body || {});
  const expected = signPayload(rawBody);

  const allowSandboxBypass =
    process.env.ALLOW_UNSIGNED_SANDBOX_WEBHOOKS !== "false" && !signature;

  if (!allowSandboxBypass) {
    if (!signature || signature.length !== expected.length) {
      appendAuditLog({
        category: "WEBHOOK",
        actor: "spi-gateway-sim",
        action: "HMAC_SIGNATURE_REJECTED",
        refId: req.body?.paymentId || "unknown",
        status: "WARNING",
        details: "Invalid or missing x-omni-signature header.",
      });
      return res.status(401).json({ error: "Invalid webhook signature" });
    }
    const valid = crypto.timingSafeEqual(Buffer.from(signature), Buffer.from(expected));
    if (!valid) {
      return res.status(401).json({ error: "Webhook signature mismatch" });
    }
  }

  const { paymentId, clearingMs = 1640, bandwidthProfile } = req.body || {};
  const payment = store.payments.find((p) => p.paymentId === paymentId);

  if (!payment) {
    return res.status(404).json({ error: "Payment intent not found" });
  }

  payment.status = "SETTLED";
  payment.clearingMs = Number(clearingMs);
  payment.settledAt = new Date().toISOString();

  appendAuditLog({
    category: "WEBHOOK",
    actor: "spi-gateway-sim",
    action: "PAYMENT_CONFIRMED_WEBHOOK_ACCEPTED",
    refId: payment.paymentId,
    status: "VERIFIED",
    details: `Cleared in ${payment.clearingMs}ms; dispatching Mint by OMNI DPP pipeline.`,
  });

  broadcastEvent("payment_settled", payment);

  const dpp = mintDppFromPayment(
    payment,
    bandwidthProfile || payment.bandwidthProfile || "constrained_3g"
  );

  return res.json({ ok: true, payment, dpp });
});

// 3. Read DPPs, Payments & Audit Logs
router.get("/payments", (_req, res) => {
  res.json({ count: store.payments.length, payments: store.payments });
});

router.get("/dpps", (_req, res) => {
  res.json({ count: store.dpps.length, dpps: store.dpps });
});

router.get("/audit-logs", (req, res) => {
  const { category, format } = req.query;
  let logs = store.auditLogs;
  if (category && category !== "ALL") {
    logs = logs.filter((l) => l.category === category);
  }

  if (format === "csv") {
    const headers = ["id,timestamp,category,actor,action,refId,status,details"];
    const rows = logs.map((l) =>
      [
        l.id,
        l.timestamp,
        l.category,
        l.actor,
        l.action,
        l.refId,
        l.status,
        `"${String(l.details).replaceAll('"', '""')}"`,
      ].join(",")
    );
    res.setHeader("Content-Type", "text/csv");
    res.setHeader("Content-Disposition", 'attachment; filename="audit-trail.csv"');
    return res.send([headers, ...rows].join("\n"));
  }

  return res.json({ count: logs.length, logs });
});

// 4. Reset sandbox to seeded baseline
router.post("/sandbox/reset", (_req, res) => {
  resetStore();
  res.json({
    ok: true,
    payments: store.payments.length,
    dpps: store.dpps.length,
    auditLogs: store.auditLogs.length,
  });
});

export default router;
