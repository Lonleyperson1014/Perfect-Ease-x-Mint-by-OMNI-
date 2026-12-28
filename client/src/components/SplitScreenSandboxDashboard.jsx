import React, { useEffect, useMemo, useRef, useState } from "react";

const API_BASE =
  (typeof import.meta !== "undefined" && import.meta.env && import.meta.env.VITE_API_BASE_URL) ||
  "";

function apiUrl(path) {
  return `${API_BASE}${path}`;
}

const BANDWIDTH_OPTIONS = [
  { id: "fiber_5g", label: "5G / Fiber" },
  { id: "constrained_3g", label: "3G Constrained" },
  { id: "offline_edge", label: "Offline Edge" },
];

export default function SplitScreenSandboxDashboard() {
  const [transferType, setTransferType] = useState("P2B");
  const [pixKeyType, setPixKeyType] = useState("CNPJ");
  const [pixKey, setPixKey] = useState("12.345.678/0001-90");
  const [amount, setAmount] = useState("250");
  const [currency, setCurrency] = useState("BRL");
  const [sku, setSku] = useState("BATCH-LIVE-01");
  const [bandwidthProfile, setBandwidthProfile] = useState("constrained_3g");

  const [payments, setPayments] = useState([]);
  const [dpps, setDpps] = useState([]);
  const [auditLogs, setAuditLogs] = useState([]);
  const [activeCategory, setActiveCategory] = useState("ALL");

  const [latestPayment, setLatestPayment] = useState(null);
  const [suggestedSignature, setSuggestedSignature] = useState("");
  const [sseStatus, setSseStatus] = useState("connecting");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [toast, setToast] = useState("");

  const eventSourceRef = useRef(null);

  const showToast = (msg) => {
    setToast(msg);
    window.clearTimeout(showToast._t);
    showToast._t = window.setTimeout(() => setToast(""), 3200);
  };

  async function hydrateInitialState() {
    try {
      const [payRes, dppRes, logRes] = await Promise.all([
        fetch(apiUrl("/api/payments")),
        fetch(apiUrl("/api/dpps")),
        fetch(apiUrl("/api/audit-logs")),
      ]);
      if (payRes.ok) {
        const data = await payRes.json();
        setPayments(data.payments || []);
        if (data.payments?.[0]) setLatestPayment(data.payments[0]);
      }
      if (dppRes.ok) {
        const data = await dppRes.json();
        setDpps(data.dpps || []);
      }
      if (logRes.ok) {
        const data = await logRes.json();
        setAuditLogs(data.logs || []);
      }
    } catch {
      setError("Unable to load initial sandbox state from /api/*.");
    }
  }

  useEffect(() => {
    hydrateInitialState();

    const es = new EventSource(apiUrl("/api/events"));
    eventSourceRef.current = es;

    es.addEventListener("connected", () => setSseStatus("live"));
    es.onerror = () => setSseStatus("reconnecting");

    es.addEventListener("payment_initiated", (ev) => {
      const payment = JSON.parse(ev.data);
      setPayments((prev) => [payment, ...prev.filter((p) => p.paymentId !== payment.paymentId)]);
      setLatestPayment(payment);
    });

    es.addEventListener("payment_settled", (ev) => {
      const payment = JSON.parse(ev.data);
      setPayments((prev) =>
        prev.map((p) => (p.paymentId === payment.paymentId ? payment : p))
      );
      setLatestPayment((cur) => (cur?.paymentId === payment.paymentId ? payment : cur));
    });

    es.addEventListener("dpp_minted", (ev) => {
      const dpp = JSON.parse(ev.data);
      setDpps((prev) => [dpp, ...prev.filter((d) => d.dppId !== dpp.dppId)]);
      showToast(`DPP 2.0 sealed: ${dpp.dppId}`);
    });

    es.addEventListener("audit_log", (ev) => {
      const entry = JSON.parse(ev.data);
      setAuditLogs((prev) => [entry, ...prev.filter((l) => l.id !== entry.id)]);
    });

    es.addEventListener("sandbox_reset", () => {
      hydrateInitialState();
      setSuggestedSignature("");
      showToast("Sandbox reset to baseline.");
    });

    return () => {
      es.close();
    };
  }, []);

  async function handleInitiatePayment(e) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const res = await fetch(apiUrl("/api/payments/initiate"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          type: transferType,
          pixKeyType,
          pixKey,
          amount: Number(amount),
          currency,
          sku,
          bandwidthProfile,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Payment initiation failed");
      setLatestPayment(data.payment);
      setSuggestedSignature(data.suggestedWebhookHeaders?.["x-omni-signature"] || "");
      showToast(`Initiated ${data.payment.paymentId}`);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function handleConfirmWebhook(targetPaymentId) {
    const paymentId = targetPaymentId || latestPayment?.paymentId;
    if (!paymentId) return;
    setBusy(true);
    setError("");
    try {
      const payload = {
        event: "spi.payment.confirmed",
        paymentId,
        status: "SETTLED",
        clearingMs: 1640,
        bandwidthProfile,
      };
      const rawBody = JSON.stringify(payload);
      const headers = { "Content-Type": "application/json" };
      if (suggestedSignature) {
        headers["x-omni-signature"] = suggestedSignature;
      }
      const res = await fetch(apiUrl("/api/webhooks/payment-confirmed"), {
        method: "POST",
        headers,
        body: rawBody,
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Webhook confirmation failed");
      showToast(`Settled ${paymentId} → ${data.dpp.dppId}`);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function handleResetSandbox() {
    setBusy(true);
    setError("");
    try {
      const res = await fetch(apiUrl("/api/sandbox/reset"), { method: "POST" });
      if (!res.ok) throw new Error("Failed to reset sandbox");
      await hydrateInitialState();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  const filteredLogs = useMemo(() => {
    if (activeCategory === "ALL") return auditLogs;
    return auditLogs.filter((l) => l.category === activeCategory);
  }, [auditLogs, activeCategory]);

  const latestDpp = dpps[0] || null;

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col">
      <header className="border-b border-slate-800 bg-slate-900/90 px-6 py-4 flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-3">
            <h1 className="text-lg font-semibold tracking-tight text-white">
              Perfect Ease × Mint by OMNI
            </h1>
            <span className="rounded-full border border-sky-500/40 bg-sky-500/10 px-2.5 py-0.5 text-xs font-medium text-sky-300">
              Non-AI Sovereign Sandbox
            </span>
          </div>
          <p className="text-xs text-slate-400 mt-0.5">
            Pix-inspired SPI rail simulation paired with Layering Syntax + Draco-mesh DPP 2.0 minting
          </p>
        </div>

        <div className="flex items-center gap-3">
          <span className="inline-flex items-center gap-2 rounded-md border border-slate-700 bg-slate-800/70 px-3 py-1.5 text-xs">
            <span
              className={`h-2 w-2 rounded-full ${
                sseStatus === "live"
                  ? "bg-emerald-400"
                  : sseStatus === "reconnecting"
                  ? "bg-amber-400"
                  : "bg-slate-500"
              }`}
            />
            SSE: {sseStatus}
          </span>

          <a
            href={apiUrl(`/api/audit-logs?category=${encodeURIComponent(activeCategory)}&format=csv`)}
            className="rounded-md border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700"
          >
            Export CSV
          </a>

          <button
            type="button"
            onClick={handleResetSandbox}
            disabled={busy}
            className="rounded-md border border-rose-500/40 bg-rose-500/10 px-3 py-1.5 text-xs font-medium text-rose-200 hover:bg-rose-500/20 disabled:opacity-50"
          >
            Reset Sandbox
          </button>
        </div>
      </header>

      {(error || toast) && (
        <div className="px-6 pt-3">
          {error && (
            <div className="rounded-md border border-rose-500/40 bg-rose-950/60 px-4 py-2 text-xs text-rose-200">
              {error}
            </div>
          )}
          {toast && (
            <div className="rounded-md border border-emerald-500/40 bg-emerald-950/60 px-4 py-2 text-xs text-emerald-200">
              {toast}
            </div>
          )}
        </div>
      )}

      <main className="grid grid-cols-1 lg:grid-cols-2 gap-6 p-6 flex-1">
        <section className="rounded-xl border border-slate-800 bg-slate-900/60 p-5 flex flex-col gap-5">
          <div className="flex items-center justify-between border-b border-slate-800 pb-3">
            <div>
              <h2 className="text-sm font-semibold uppercase tracking-wider text-amber-300">
                Perfect Ease — Instant Payment Rail
              </h2>
              <p className="text-xs text-slate-400">
                Initiate BR Code payloads & dispatch HMAC-signed SPI webhooks
              </p>
            </div>
            <span className="text-xs font-mono text-slate-400">
              {payments.length} txns
            </span>
          </div>

          <form onSubmit={handleInitiatePayment} className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            <label className="flex flex-col gap-1 text-xs text-slate-300">
              Flow Type
              <select
                value={transferType}
                onChange={(e) => setTransferType(e.target.value)}
                className="rounded-md border border-slate-700 bg-slate-950 px-2.5 py-2 text-slate-100"
              >
                <option value="P2P">P2P</option>
                <option value="P2B">P2B</option>
                <option value="B2B">B2B</option>
              </select>
            </label>

            <label className="flex flex-col gap-1 text-xs text-slate-300">
              Key Type
              <select
                value={pixKeyType}
                onChange={(e) => setPixKeyType(e.target.value)}
                className="rounded-md border border-slate-700 bg-slate-950 px-2.5 py-2 text-slate-100"
              >
                <option value="CNPJ">CNPJ</option>
                <option value="CPF">CPF</option>
                <option value="UUID">UUID</option>
              </select>
            </label>

            <label className="flex flex-col gap-1 text-xs text-slate-300">
              Currency
              <select
                value={currency}
                onChange={(e) => setCurrency(e.target.value)}
                className="rounded-md border border-slate-700 bg-slate-950 px-2.5 py-2 text-slate-100"
              >
                <option value="BRL">BRL</option>
                <option value="BWP">BWP</option>
                <option value="USD">USD</option>
              </select>
            </label>

            <label className="flex flex-col gap-1 text-xs text-slate-300 col-span-2 sm:col-span-1">
              Amount
              <input
                type="number"
                step="0.01"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                className="rounded-md border border-slate-700 bg-slate-950 px-2.5 py-2 text-slate-100"
                required
              />
            </label>

            <label className="flex flex-col gap-1 text-xs text-slate-300">
              Batch SKU
              <input
                type="text"
                value={sku}
                onChange={(e) => setSku(e.target.value)}
                className="rounded-md border border-slate-700 bg-slate-950 px-2.5 py-2 text-slate-100"
              />
            </label>

            <label className="flex flex-col gap-1 text-xs text-slate-300">
              Bandwidth Profile
              <select
                value={bandwidthProfile}
                onChange={(e) => setBandwidthProfile(e.target.value)}
                className="rounded-md border border-slate-700 bg-slate-950 px-2.5 py-2 text-slate-100"
              >
                {BANDWIDTH_OPTIONS.map((opt) => (
                  <option key={opt.id} value={opt.id}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </label>

            <label className="flex flex-col gap-1 text-xs text-slate-300 col-span-2 sm:col-span-3">
              Pix / Rail Key
              <input
                type="text"
                value={pixKey}
                onChange={(e) => setPixKey(e.target.value)}
                className="rounded-md border border-slate-700 bg-slate-950 px-2.5 py-2 font-mono text-slate-100"
                required
              />
            </label>

            <div className="col-span-2 sm:col-span-3 flex flex-wrap gap-3 pt-1">
              <button
                type="submit"
                disabled={busy}
                className="rounded-md bg-amber-400 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-amber-300 disabled:opacity-50"
              >
                Initiate Payment
              </button>

              <button
                type="button"
                disabled={busy || !latestPayment}
                onClick={() => handleConfirmWebhook(latestPayment?.paymentId)}
                className="rounded-md border border-emerald-400/50 bg-emerald-500/15 px-4 py-2 text-xs font-semibold text-emerald-200 hover:bg-emerald-500/25 disabled:opacity-40"
              >
                Simulate SPI Webhook & Mint DPP
              </button>
            </div>
          </form>

          <div className="rounded-lg border border-slate-800 bg-slate-950 p-3">
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs font-medium text-slate-300">
                Active BR Code Payload {latestPayment ? `(${latestPayment.paymentId})` : ""}
              </span>
              {latestPayment && (
                <span
                  className={`rounded px-2 py-0.5 text-[11px] font-mono ${
                    latestPayment.status === "SETTLED"
                      ? "bg-emerald-500/20 text-emerald-300"
                      : "bg-amber-500/20 text-amber-300"
                  }`}
                >
                  {latestPayment.status}
                </span>
              )}
            </div>
            <pre className="max-h-44 overflow-auto text-[11px] font-mono text-slate-300">
              {latestPayment
                ? JSON.stringify(latestPayment.brCodePayload, null, 2)
                : "No payment initiated yet."}
            </pre>
          </div>

          <div className="space-y-2 max-h-60 overflow-auto pr-1">
            {payments.map((p) => (
              <div
                key={p.paymentId}
                onClick={() => setLatestPayment(p)}
                className="cursor-pointer rounded-lg border border-slate-800 bg-slate-950/70 px-3 py-2 flex items-center justify-between gap-2 hover:border-slate-700"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2 text-xs font-mono">
                    <span className="text-white">{p.paymentId}</span>
                    <span className="text-slate-400">{p.type}</span>
                    <span className="text-amber-300">
                      {p.amount} {p.currency}
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-400 truncate">
                    SKU: {p.sku} · Key: {p.pixKeyType}
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  {p.status !== "SETTLED" && (
                    <button
                      type="button"
                      onClick={(ev) => {
                        ev.stopPropagation();
                        handleConfirmWebhook(p.paymentId);
                      }}
                      className="rounded border border-emerald-500/40 bg-emerald-500/10 px-2 py-1 text-[11px] text-emerald-200 hover:bg-emerald-500/20"
                    >
                      Settle
                    </button>
                  )}
                  <span className="text-[11px] font-mono text-slate-400">{p.status}</span>
                </div>
              </div>
            ))}
          </div>
        </section>

        <section className="rounded-xl border border-slate-800 bg-slate-900/60 p-5 flex flex-col gap-5">
          <div className="flex items-center justify-between border-b border-slate-800 pb-3">
            <div>
              <h2 className="text-sm font-semibold uppercase tracking-wider text-sky-300">
                Mint by OMNI — Sovereign DPP 2.0
              </h2>
              <p className="text-xs text-slate-400">
                Layering Syntax + Draco-mesh compression & immutable compliance log
              </p>
            </div>
            <span className="text-xs font-mono text-slate-400">{dpps.length} sealed</span>
          </div>

          {latestDpp ? (
            <div className="rounded-lg border border-sky-500/30 bg-slate-950 p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="text-xs font-mono text-sky-300">{latestDpp.dppId}</div>
                  <div className="text-xs text-slate-400">
                    SKU: {latestDpp.sku} · Owner: {latestDpp.sovereigntyOwner}
                  </div>
                </div>
                <span className="rounded bg-sky-500/15 px-2 py-0.5 text-[11px] font-mono text-sky-200">
                  {latestDpp.compression?.sub3SecondVerified ? "SUB-3S VERIFIED" : "CHECK"}
                </span>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-center">
                <div className="rounded border border-slate-800 bg-slate-900/80 p-2">
                  <div className="text-[10px] text-slate-400">Ratio</div>
                  <div className="text-sm font-mono text-white">
                    {latestDpp.compression?.compressionRatio}
                  </div>
                </div>
                <div className="rounded border border-slate-800 bg-slate-900/80 p-2">
                  <div className="text-[10px] text-slate-400">Savings</div>
                  <div className="text-sm font-mono text-emerald-300">
                    {latestDpp.compression?.savingsPercent}%
                  </div>
                </div>
                <div className="rounded border border-slate-800 bg-slate-900/80 p-2">
                  <div className="text-[10px] text-slate-400">Round Trip</div>
                  <div className="text-sm font-mono text-white">
                    {latestDpp.compression?.roundTripMs}ms
                  </div>
                </div>
                <div className="rounded border border-slate-800 bg-slate-900/80 p-2">
                  <div className="text-[10px] text-slate-400">Link</div>
                  <div className="text-xs font-mono text-slate-200 truncate">
                    {latestDpp.compression?.bandwidthProfile}
                  </div>
                </div>
              </div>

              <div className="text-[11px] font-mono text-slate-400 truncate">
                Seal: {latestDpp.compression?.dracoSeal}
              </div>
            </div>
          ) : (
            <div className="rounded-lg border border-slate-800 bg-slate-950 p-4 text-xs text-slate-400">
              No DPP 2.0 records minted yet.
            </div>
          )}

          <div className="flex flex-col gap-2 flex-1 min-h-0">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-medium text-slate-300">Live Audit Trail</span>
              <div className="flex flex-wrap gap-1">
                {["ALL", "PAYMENT", "WEBHOOK", "DPP_MINT", "COMPLIANCE"].map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setActiveCategory(cat)}
                    className={`rounded px-2 py-0.5 text-[11px] font-mono ${
                      activeCategory === cat
                        ? "bg-sky-400 text-slate-950 font-semibold"
                        : "bg-slate-800 text-slate-300 hover:bg-slate-700"
                    }`}
                  >
                    {cat}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-2 max-h-80 overflow-auto pr-1">
              {filteredLogs.map((log) => (
                <div
                  key={log.id}
                  className="rounded-lg border border-slate-800 bg-slate-950/70 px-3 py-2 text-xs"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-sky-300">{log.action}</span>
                    <span className="text-[11px] font-mono text-slate-400">{log.category}</span>
                  </div>
                  <div className="text-slate-300 mt-0.5">{log.details}</div>
                  <div className="text-[10px] font-mono text-slate-500 mt-1">
                    {log.refId} · {log.status} · {new Date(log.timestamp).toLocaleTimeString()}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>
      </main>
    </div>
  );
}
