// Role in Fibre: Runtime-agnostic HTTP boundary (fibre-payments-v1) and client port
// for the standalone Payments service (ADR-0047).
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
      const match = /^\/deposits\/intents\/([^/]+)$/u.exec(path);
      if (method === "GET" && match) {
        const intent = service.getIntent(decodeURIComponent(match[1]));
        return intent === null ? json({ error: "intent_not_found" }, 404) : json({ intent });
      }
      if (method === "POST" && path === "/webhooks") {
        const result = await service.confirmProviderWebhook(await readJsonBody(request));
        return json(result, result.duplicate ? 200 : 201);
      }
      if (method === "POST" && path === "/payouts") {
        const result = await service.requestPayout(await readJsonBody(request));
        return json(result, result.created ? 201 : 200);
      }
      return json({ error: "not_found" }, 404);
    } catch (error) {
      const status = error instanceof TypeError ? 400 : error instanceof RangeError ? 422 : 409;
      return json({ error: error.message }, status);
    }
  };
}

export function createPaymentsClient({ service = null, baseUrl = "https://payments.internal", fetch: fetchFn = null } = {}) {
  if (service !== null) {
    return Object.freeze({
      async createDepositIntent(input) { return service.createDepositIntent(input); },
      async getIntent(intentId) { return service.getIntent(intentId); },
      async confirmProviderWebhook(input) { return service.confirmProviderWebhook(input); },
      async requestPayout(input) { return service.requestPayout(input); },
    });
  }
  if (typeof fetchFn !== "function") {
    throw new TypeError("createPaymentsClient requires either service or fetch");
  }
  const root = baseUrl.replace(/\/+$/u, "");
  async function call(path, init = {}) {
    const res = await fetchFn(new Request(`${root}${path}`, {
      ...init,
      headers: { "content-type": "application/json", ...(init.headers ?? {}) },
    }));
    const payload = await res.json();
    if (!res.ok) throw new Error(`Payments HTTP ${res.status}: ${payload.error ?? "request failed"}`);
    return payload;
  }
  return Object.freeze({
    async createDepositIntent(input) { return call("/deposits/intents", { method: "POST", body: JSON.stringify(input) }); },
    async getIntent(intentId) {
      const res = await fetchFn(new Request(`${root}/deposits/intents/${encodeURIComponent(intentId)}`));
      if (res.status === 404) return null;
      const payload = await res.json();
      if (!res.ok) throw new Error(`Payments HTTP ${res.status}: ${payload.error ?? "request failed"}`);
      return payload.intent;
    },
    async confirmProviderWebhook(input) { return call("/webhooks", { method: "POST", body: JSON.stringify(input) }); },
    async requestPayout(input) { return call("/payouts", { method: "POST", body: JSON.stringify(input) }); },
  });
}
