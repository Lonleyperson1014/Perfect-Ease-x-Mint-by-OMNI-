import crypto from "crypto";

const clients = new Set();

export function subscribeEvents(res) {
  clients.add(res);
  res.on("close", () => clients.delete(res));
}

export function broadcastEvent(eventName, payload) {
  const data = `event: ${eventName}\ndata: ${JSON.stringify(payload)}\n\n`;
  for (const client of clients) {
    client.write(data);
  }
}

export function appendAuditLog({ category, actor, action, refId, status, details }) {
  const entry = {
    id: `aud_${crypto.randomUUID().slice(0, 8)}`,
    timestamp: new Date().toISOString(),
    category, // PAYMENT | WEBHOOK | DPP_MINT | COMPLIANCE
    actor,
    action,
    refId,
    status, // OK | VERIFIED | WARNING
    details,
  };
  store.auditLogs.unshift(entry);
  broadcastEvent("audit_log", entry);
  return entry;
}

function createSeedState() {
  const now = Date.now();
  return {
    payments: [
      {
        paymentId: "pay_seed_p2p_01",
        rail: "PERFECT_EASE_SPI_SIM",
        type: "P2P",
        pixKeyType: "UUID",
        pixKey: "550e8400-e29b-41d4-a716-446655440000",
        amount: 185.0,
        currency: "BRL",
        sku: "BATCH-AGRI-001",
        status: "SETTLED",
        clearingMs: 1420,
        brCodePayload: { version: "01", merchant: "Gaborone Cooperative", crc: "9A4F" },
        createdAt: new Date(now - 3600_000 * 3).toISOString(),
      },
      {
        paymentId: "pay_seed_p2b_02",
        rail: "PERFECT_EASE_SPI_SIM",
        type: "P2B",
        pixKeyType: "CNPJ",
        pixKey: "12.345.678/0001-90",
        amount: 640.0,
        currency: "BWP",
        sku: "HEMP-LOT-204",
        status: "SETTLED",
        clearingMs: 1890,
        brCodePayload: { version: "01", merchant: "SADC Craft Hub", crc: "3C12" },
        createdAt: new Date(now - 3600_000 * 2).toISOString(),
      },
      {
        paymentId: "pay_seed_b2b_03",
        rail: "PERFECT_EASE_SPI_SIM",
        type: "B2B",
        pixKeyType: "CNPJ",
        pixKey: "98.765.432/0001-11",
        amount: 24500.0,
        currency: "USD",
        sku: "BULK-EXPORT-889",
        status: "SETTLED",
        clearingMs: 2310,
        brCodePayload: { version: "01", merchant: "ABGO Bulk Corridor", crc: "7E08" },
        createdAt: new Date(now - 3600_000).toISOString(),
      },
    ],
    dpps: [
      {
        dppId: "dpp2_seed_001",
        paymentId: "pay_seed_p2p_01",
        sku: "BATCH-AGRI-001",
        architecture: "Sovereign Data Infrastructure (Non-AI)",
        sovereigntyOwner: "Producer Node / Local Cooperative",
        layers: ["IdentityLayer", "OriginProof", "SettlementLink"],
        compression: {
          protocol: "LayeringSyntax+DracoMesh/v2.0-sim",
          bandwidthProfile: "3G Constrained",
          rawBytes: 4120,
          compressedBytes: 540,
          compressionRatio: "7.63x",
          savingsPercent: 86.9,
          roundTripMs: 810,
          sub3SecondVerified: true,
          dracoSeal: "draco_sha256_a91f44c08b2e7710d34a912f",
        },
        mintedAt: new Date(now - 3600_000 * 3 + 1500).toISOString(),
      },
      {
        dppId: "dpp2_seed_002",
        paymentId: "pay_seed_p2b_02",
        sku: "HEMP-LOT-204",
        architecture: "Sovereign Data Infrastructure (Non-AI)",
        sovereigntyOwner: "Merchant Vault / Regional Hub",
        layers: ["IdentityLayer", "MaterialSpec", "SettlementLink"],
        compression: {
          protocol: "LayeringSyntax+DracoMesh/v2.0-sim",
          bandwidthProfile: "3G Constrained",
          rawBytes: 5280,
          compressedBytes: 685,
          compressionRatio: "7.71x",
          savingsPercent: 87.0,
          roundTripMs: 960,
          sub3SecondVerified: true,
          dracoSeal: "draco_sha256_55d201e99c1a40b2f771c803",
        },
        mintedAt: new Date(now - 3600_000 * 2 + 1900).toISOString(),
      },
      {
        dppId: "dpp2_seed_003",
        paymentId: "pay_seed_b2b_03",
        sku: "BULK-EXPORT-889",
        architecture: "Sovereign Data Infrastructure (Non-AI)",
        sovereigntyOwner: "Exporter Custody / Customs Bridge",
        layers: ["IdentityLayer", "BatchManifest", "ESGLedger", "SettlementLink"],
        compression: {
          protocol: "LayeringSyntax+DracoMesh/v2.0-sim",
          bandwidthProfile: "Offline Edge",
          rawBytes: 9840,
          compressedBytes: 1210,
          compressionRatio: "8.13x",
          savingsPercent: 87.7,
          roundTripMs: 1740,
          sub3SecondVerified: true,
          dracoSeal: "draco_sha256_88c019f442a6b51e904d227a",
        },
        mintedAt: new Date(now - 3600_000 + 2350).toISOString(),
      },
    ],
    auditLogs: [
      {
        id: "aud_seed_03",
        timestamp: new Date(now - 3600_000).toISOString(),
        category: "DPP_MINT",
        actor: "mint-by-omni-middleware",
        action: "DPP_2_0_SEALED",
        refId: "dpp2_seed_003",
        status: "VERIFIED",
        details: "B2B bulk settlement linked to Draco-compressed DPP (1740ms, Offline Edge).",
      },
      {
        id: "aud_seed_02",
        timestamp: new Date(now - 3600_000 * 2).toISOString(),
        category: "WEBHOOK",
        actor: "spi-gateway-sim",
        action: "HMAC_SIGNATURE_VALIDATED",
        refId: "pay_seed_p2b_02",
        status: "OK",
        details: "Sub-10s settlement webhook accepted for P2B merchant QR.",
      },
      {
        id: "aud_seed_01",
        timestamp: new Date(now - 3600_000 * 3).toISOString(),
        category: "COMPLIANCE",
        actor: "audit-engine",
        action: "AML_CFT_SCREEN_PASS",
        refId: "pay_seed_p2p_01",
        status: "OK",
        details: "Sovereign ownership preserved; no external PII leaked.",
      },
    ],
  };
}

export const store = createSeedState();

export function resetStore() {
  const fresh = createSeedState();
  store.payments = fresh.payments;
  store.dpps = fresh.dpps;
  store.auditLogs = fresh.auditLogs;
  broadcastEvent("sandbox_reset", { ok: true, timestamp: new Date().toISOString() });
  return store;
}
