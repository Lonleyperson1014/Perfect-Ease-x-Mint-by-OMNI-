# Perfect Ease × Mint by OMNI (Sandbox)

Interactive sandbox demonstrating **Perfect Ease** (a Pix-inspired instant local payment rail simulator) alongside **Mint by OMNI** (a sovereign data and compliance infrastructure protocol using Layering Syntax and Draco-mesh DPP 2.0 compression—explicitly distinct from AI).

## Structure
- `server/server.js` — Express entrypoint & health check
- `server/routes/sandboxRoutes.js` — Payment initiation, HMAC webhook verification, SSE stream, DPP & audit exports
- `server/services/dppMinter.js` — Event-driven DPP 2.0 minting pipeline
- `server/utils/dracoCompression.js` — Mock Layering Syntax + Draco-mesh telemetry (`5G / Fiber`, `3G Constrained`, `Offline Edge`)

## Disclaimer
All Pix/BR Code payloads, keys (`UUID`/`CPF`/`CNPJ`), webhook signatures, and cryptographic seals in this repository are **simulated for demonstration purposes**.
