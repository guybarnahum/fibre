// Role in Fibre: Runtime-agnostic HTTP boundary (fibre-payments-v1) and client port
// for the standalone Payments service (ADR-0047).
import { WEBHOOK_SIGNATURE_HEADER, WebhookSignatureError } from "./webhook-signature.mjs";

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });
}

async function readJsonBody(request) {
  try {
    return await request.json();
  } catch {
    throw new TypeError("request body must be valid JSON");
  }
}

export function createPaymentsHandler({ service }) {
  return async function handlePaymentsRequest(request) {
    const url = new URL(request.url);
    const path = url.pathname;
    const method = request.method.toUpperCase();
    try {
      if (method === "GET" && path === "/health") {
        return json({ service: "payments", protocol: "fibre-payments-v1", ok: true });
      }
      if (method === "POST" && path === "/deposits/intents") {
        const result = service.createDepositIntent(await readJsonBody(request));
        return json(result, result.created ? 201 : 200);
      }
      const intentMatch = /^\/deposits\/intents\/([^/]+)$/u.exec(path);
      if (method === "GET" && intentMatch) {
        const intent = service.getIntent(decodeURIComponent(intentMatch[1]));
        return intent === null ? json({ error: "intent_not_found" }, 404) : json({ intent });
      }
      if (method === "POST" && path === "/webhooks/signed") {
        const rawBody = await request.text();
        const signatureHeader = request.headers.get(WEBHOOK_SIGNATURE_HEADER) ?? "";
        const nowHeader = request.headers.get("x-fibre-test-now-ms");
        const result = await service.verifyAndHandleSignedWebhook({
          rawBody,
          signatureHeader,
          ...(nowHeader !== null && Number.isFinite(Number(nowHeader)) ? { nowMs: Number(nowHeader) } : {}),
        });
        return json(result, result.duplicate ? 200 : 201);
      }
      if (method === "POST" && path === "/webhooks") {
        const result = await service.confirmProviderWebhook(await readJsonBody(request));
        return json(result, result.duplicate ? 200 : 201);
      }
      if (method === "POST" && path === "/payouts") {
        const result = await service.requestPayout(await readJsonBody(request));
        return json(result, result.created ? 201 : 200);
      }
      const payoutMatch = /^\/payouts\/([^/]+)$/u.exec(path);
      if (method === "GET" && payoutMatch) {
        const payout = service.getPayout(decodeURIComponent(payoutMatch[1]));
        return payout === null ? json({ error: "payout_not_found" }, 404) : json({ payout });
      }
      const payoutOutcomeMatch = /^\/payouts\/([^/]+)\/outcomes$/u.exec(path);
      if (method === "POST" && payoutOutcomeMatch) {
        const body = await readJsonBody(request);
        const result = await service.confirmPayoutOutcome({
          ...body,
          payoutId: decodeURIComponent(payoutOutcomeMatch[1]),
        });
        return json(result, result.duplicate ? 200 : 201);
      }
      if (method === "GET" && path === "/reconciliation") {
        const procParam = url.searchParams.get("processorNetBackingCredits");
        let processorNetBackingCredits = null;
        if (procParam !== null) {
          if (procParam.trim() === "" || !/^-?\d+$/u.test(procParam.trim())) {
            throw new TypeError("processorNetBackingCredits must be a safe integer");
          }
          processorNetBackingCredits = Number(procParam.trim());
          if (!Number.isSafeInteger(processorNetBackingCredits)) {
            throw new TypeError("processorNetBackingCredits must be a safe integer");
          }
        }
        const report = await service.reconcileWithBanking({ processorNetBackingCredits });
        return json(report, report.ok ? 200 : 409);
      }
      return json({ error: "not_found" }, 404);
    } catch (error) {
      if (error instanceof WebhookSignatureError) {
        return json({ error: error.message }, 401);
      }
      const status = error instanceof TypeError || error instanceof URIError ? 400
        : error instanceof RangeError ? 422 : 409;
      return json({ error: error.message }, status);
    }
  };
}

export function createPaymentsClient({ service = null, baseUrl = "https://payments.internal", fetch: fetchFn = null } = {}) {
  if (service !== null) {
    return Object.freeze({
      async createDepositIntent(input) { return service.createDepositIntent(input); },
      async getIntent(intentId) { return service.getIntent(intentId); },
      async getPayout(payoutId) { return service.getPayout(payoutId); },
      async confirmProviderWebhook(input) { return service.confirmProviderWebhook(input); },
      async confirmPayoutOutcome(input) { return service.confirmPayoutOutcome(input); },
      async deliverSignedWebhook({ rawBody, signatureHeader, nowMs }) {
        return service.verifyAndHandleSignedWebhook({ rawBody, signatureHeader, nowMs });
      },
      async requestPayout(input) { return service.requestPayout(input); },
      async reconcileWithBanking(input) { return service.reconcileWithBanking(input); },
    });
  }
  if (typeof fetchFn !== "function") {
    throw new TypeError("createPaymentsClient requires either service or fetch");
  }
  const root = baseUrl.replace(/\/+$/u, "");
  async function readPayload(res) {
    const payload = await res.json().catch(() => null);
    if (!res.ok) throw new Error(`Payments HTTP ${res.status}: ${payload?.error ?? "request failed"}`);
    if (payload === null || typeof payload !== "object") {
      throw new Error(`Payments HTTP ${res.status}: invalid JSON response`);
    }
    return payload;
  }
  async function call(path, init = {}) {
    const res = await fetchFn(new Request(`${root}${path}`, {
      ...init,
      headers: { "content-type": "application/json", ...(init.headers ?? {}) },
    }));
    return readPayload(res);
  }
  return Object.freeze({
    async createDepositIntent(input) { return call("/deposits/intents", { method: "POST", body: JSON.stringify(input) }); },
    async getIntent(intentId) {
      const res = await fetchFn(new Request(`${root}/deposits/intents/${encodeURIComponent(intentId)}`));
      if (res.status === 404) return null;
      const payload = await readPayload(res);
      return payload.intent;
    },
    async getPayout(payoutId) {
      const res = await fetchFn(new Request(`${root}/payouts/${encodeURIComponent(payoutId)}`));
      if (res.status === 404) return null;
      const payload = await readPayload(res);
      return payload.payout;
    },
    async confirmProviderWebhook(input) { return call("/webhooks", { method: "POST", body: JSON.stringify(input) }); },
    async confirmPayoutOutcome(input) {
      return call(`/payouts/${encodeURIComponent(input.payoutId)}/outcomes`, {
        method: "POST",
        body: JSON.stringify(input),
      });
    },
    async deliverSignedWebhook({ rawBody, signatureHeader, nowMs = null }) {
      const headers = {
        "content-type": "application/json",
        [WEBHOOK_SIGNATURE_HEADER]: signatureHeader,
      };
      if (nowMs !== null) headers["x-fibre-test-now-ms"] = String(nowMs);
      const res = await fetchFn(new Request(`${root}/webhooks/signed`, {
        method: "POST",
        headers,
        body: rawBody,
      }));
      const payload = await res.json().catch(() => null);
      return Object.freeze({ status: res.status, ok: res.ok, payload });
    },
    async requestPayout(input) { return call("/payouts", { method: "POST", body: JSON.stringify(input) }); },
    async reconcileWithBanking({ processorNetBackingCredits = null } = {}) {
      const qs = processorNetBackingCredits === null
        ? ""
        : `?processorNetBackingCredits=${encodeURIComponent(String(processorNetBackingCredits))}`;
      return call(`/reconciliation${qs}`);
    },
  });
}
