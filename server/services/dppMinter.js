import crypto from "crypto";
import { compressDppPayload } from "../utils/dracoCompression.js";
import { store, appendAuditLog, broadcastEvent } from "../store.js";

export function mintDppFromPayment(payment, bandwidthProfile = "constrained_3g") {
  const dppId = `dpp2_${crypto.randomUUID().slice(0, 8)}`;
  const payloadHash = crypto
    .createHash("sha256")
    .update(`${payment.paymentId}:${payment.amount}:${payment.currency}:${payment.sku}`)
    .digest("hex");

  const draftRecord = {
    dppId,
    paymentId: payment.paymentId,
    sku: payment.sku || "BATCH-UNSPECIFIED",
    architecture: "Sovereign Data Infrastructure (Non-AI)",
    sovereigntyOwner:
      payment.type === "B2B"
        ? "Exporter Custody / Customs Bridge"
        : "Producer Node / Local Cooperative",
    settlementRef: {
      rail: payment.rail,
      type: payment.type,
      pixKeyType: payment.pixKeyType,
      amount: payment.amount,
      currency: payment.currency,
    },
    layers: [
      "IdentityLayer",
      "LayeringSyntaxEnvelope",
      "ProvenanceAttestation",
      "SettlementLink",
    ],
    cryptographicSeal: `sha256:${payloadHash}`,
    mintedAt: new Date().toISOString(),
  };

  const compression = compressDppPayload(draftRecord, bandwidthProfile);
  const dppRecord = { ...draftRecord, compression };

  store.dpps.unshift(dppRecord);
  broadcastEvent("dpp_minted", dppRecord);

  appendAuditLog({
    category: "DPP_MINT",
    actor: "mint-by-omni-middleware",
    action: "DPP_2_0_MINTED_AND_SEALED",
    refId: dppId,
    status: compression.sub3SecondVerified ? "VERIFIED" : "WARNING",
    details: `Linked to ${payment.paymentId}; ${compression.compressionRatio} compression, ${compression.roundTripMs}ms (${compression.bandwidthProfile}).`,
  });

  return dppRecord;
}
