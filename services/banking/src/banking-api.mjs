// Role in Fibre: Runtime-agnostic HTTP boundary (fibre-banking-v1) and client port
// for the standalone Banking service (ADR-0047). Serves Web Fetch requests on
// Cloudflare Workers or local Node, and adapts direct in-process or HTTP calls.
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

export function createBankingHandler({ store }) {
  return async function handleBankingRequest(request) {
    const url = new URL(request.url);
    const path = url.pathname;
    const method = request.method.toUpperCase();
    try {
      if (method === "GET" && path === "/health") {
        return json({ service: "banking", protocol: "fibre-banking-v1", ok: true });
      }
      if (method === "GET" && path === "/trial-balance") {
        return json(store.verifyTrialBalance());
      }
      if (method === "GET" && path === "/overview") {
        const limit = url.searchParams.get("limit");
        return json(store.overview({ limit: limit ? Number(limit) : 50 }));
      }
      let match = /^\/accounts\/([^/]+)\/balance$/u.exec(path);
      if (method === "GET" && match) {
        const accountRef = decodeURIComponent(match[1]);
        return json({ accountRef, balance: store.balance(accountRef) });
      }
      match = /^\/accounts\/([^/]+)\/statement$/u.exec(path);
      if (method === "GET" && match) {
        const limit = url.searchParams.get("limit");
        return json(store.statement(decodeURIComponent(match[1]), { limit: limit ? Number(limit) : 64 }));
      }
      if (method === "POST" && path === "/deposits") {
        const result = store.deposit(await readJsonBody(request));
        return json(result, result.created ? 201 : 200);
      }
      if (method === "POST" && path === "/transfers") {
        const result = store.transfer(await readJsonBody(request));
        return json(result, result.created ? 201 : 200);
      }
      if (method === "POST" && path === "/charges/living-cost") {
        const result = store.chargeLivingCost(await readJsonBody(request));
        return json(result, result.created ? 201 : 200);
      }
      if (method === "POST" && path === "/charges/tax-reserve") {
        const result = store.withholdCorporateTax(await readJsonBody(request));
        return json(result, result.created ? 201 : 200);
      }
      if (method === "POST" && path === "/escrows/hold") {
        const result = store.holdEscrow(await readJsonBody(request));
        return json(result, result.created ? 201 : 200);
      }
      match = /^\/escrows\/([^/]+)$/u.exec(path);
      if (method === "GET" && match) {
        const escrow = store.getEscrow(decodeURIComponent(match[1]));
        return escrow === null ? json({ error: "escrow_not_found" }, 404) : json({ escrow });
      }
      match = /^\/escrows\/([^/]+)\/release$/u.exec(path);
      if (method === "POST" && match) {
        const body = await readJsonBody(request);
        const result = store.releaseEscrow({ ...body, escrowId: decodeURIComponent(match[1]) });
        return json(result, result.created ? 201 : 200);
      }
      match = /^\/escrows\/([^/]+)\/refund$/u.exec(path);
      if (method === "POST" && match) {
        const body = await readJsonBody(request);
        const result = store.refundEscrow({ ...body, escrowId: decodeURIComponent(match[1]) });
        return json(result, result.created ? 201 : 200);
      }
      return json({ error: "not_found" }, 404);
    } catch (error) {
      const status = error instanceof TypeError || error instanceof URIError ? 400
        : error instanceof RangeError ? 422 : 409;
      return json({ error: error.message }, status);
    }
  };
}

export function createBankingClient({ store = null, baseUrl = "https://banking.internal", fetch: fetchFn = null } = {}) {
  if (store !== null) {
    return Object.freeze({
      async balance(accountRef) { return store.balance(accountRef); },
      async statement(accountRef, options) { return store.statement(accountRef, options); },
      async deposit(input) { return store.deposit(input); },
      async transfer(input) { return store.transfer(input); },
      async chargeLivingCost(input) { return store.chargeLivingCost(input); },
      async withholdCorporateTax(input) { return store.withholdCorporateTax(input); },
      async holdEscrow(input) { return store.holdEscrow(input); },
      async getEscrow(escrowId) { return store.getEscrow(escrowId); },
      async releaseEscrow(input) { return store.releaseEscrow(input); },
      async refundEscrow(input) { return store.refundEscrow(input); },
      async verifyTrialBalance() { return store.verifyTrialBalance(); },
    });
  }
  if (typeof fetchFn !== "function") {
    throw new TypeError("createBankingClient requires either store or fetch");
  }
  const root = baseUrl.replace(/\/+$/u, "");
  async function readPayload(res) {
    const payload = await res.json().catch(() => null);
    if (!res.ok) throw new Error(`Banking HTTP ${res.status}: ${payload?.error ?? "request failed"}`);
    if (payload === null || typeof payload !== "object") {
      throw new Error(`Banking HTTP ${res.status}: invalid JSON response`);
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
    async balance(accountRef) {
      const { balance } = await call(`/accounts/${encodeURIComponent(accountRef)}/balance`);
      return balance;
    },
    async statement(accountRef, { limit = 64 } = {}) {
      return call(`/accounts/${encodeURIComponent(accountRef)}/statement?limit=${encodeURIComponent(String(limit))}`);
    },
    async deposit(input) { return call("/deposits", { method: "POST", body: JSON.stringify(input) }); },
    async transfer(input) { return call("/transfers", { method: "POST", body: JSON.stringify(input) }); },
    async chargeLivingCost(input) { return call("/charges/living-cost", { method: "POST", body: JSON.stringify(input) }); },
    async withholdCorporateTax(input) { return call("/charges/tax-reserve", { method: "POST", body: JSON.stringify(input) }); },
    async holdEscrow(input) { return call("/escrows/hold", { method: "POST", body: JSON.stringify(input) }); },
    async getEscrow(escrowId) {
      const res = await fetchFn(new Request(`${root}/escrows/${encodeURIComponent(escrowId)}`));
      if (res.status === 404) return null;
      const payload = await readPayload(res);
      return payload.escrow;
    },
    async releaseEscrow(input) {
      return call(`/escrows/${encodeURIComponent(input.escrowId)}/release`, {
        method: "POST",
        body: JSON.stringify(input),
      });
    },
    async refundEscrow(input) {
      return call(`/escrows/${encodeURIComponent(input.escrowId)}/refund`, {
        method: "POST",
        body: JSON.stringify(input),
      });
    },
    async verifyTrialBalance() { return call("/trial-balance"); },
  });
}
