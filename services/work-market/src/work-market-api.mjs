// Role in Fibre: Runtime-agnostic HTTP boundary (fibre-work-v1) and client port
// for the standalone Work Market service (ADR-0047). Serves Web Fetch requests
// on Cloudflare Workers or local Node, and adapts direct in-process or HTTP calls.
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

export function createWorkMarketHandler({ store }) {
  return async function handleWorkMarketRequest(request) {
    const url = new URL(request.url);
    const path = url.pathname;
    const method = request.method.toUpperCase();
    try {
      if (method === "GET" && path === "/health") {
        return json({ service: "work-market", protocol: "fibre-work-v1", ok: true });
      }
      if (method === "GET" && path === "/overview") {
        const limit = url.searchParams.get("limit");
        return json(store.overview({ limit: limit ? Number(limit) : 25 }));
      }
      if (method === "GET" && path === "/offers") {
        const craftKind = url.searchParams.get("craftKind");
        const before = url.searchParams.get("before");
        const limit = url.searchParams.get("limit");
        return json({
          offers: store.listOffers({
            craftKind: craftKind || null,
            before: before || null,
            limit: limit ? Number(limit) : 50,
          }),
        });
      }
      if (method === "POST" && path === "/offers") {
        const body = await readJsonBody(request);
        const result = store.admitOffer(body.offer ?? body, { createdAt: body.createdAt });
        return json(result, result.created ? 201 : 200);
      }
      let match = /^\/offers\/([^/]+)$/u.exec(path);
      if (method === "GET" && match) {
        const offer = store.getOffer(decodeURIComponent(match[1]));
        return offer === null ? json({ error: "offer_not_found" }, 404) : json({ offer });
      }
      match = /^\/offers\/([^/]+)\/responses$/u.exec(path);
      if (method === "POST" && match) {
        const body = await readJsonBody(request);
        const response = store.recordResponse({ ...body, offerId: decodeURIComponent(match[1]) });
        return json({ response }, 201);
      }
      match = /^\/offers\/([^/]+)\/bids$/u.exec(path);
      if (method === "POST" && match) {
        const body = await readJsonBody(request);
        const result = store.recordBid({ ...body, offerId: decodeURIComponent(match[1]) });
        return json(result, result.created ? 201 : 200);
      }
      if (method === "GET" && match) {
        const includeCv = url.searchParams.get("includeCv") === "1" || url.searchParams.get("includeCv") === "true";
        return json({ bids: store.listBids(decodeURIComponent(match[1]), { includeCv }) });
      }
      match = /^\/offers\/([^/]+)\/award$/u.exec(path);
      if (method === "POST" && match) {
        const body = await readJsonBody(request);
        const result = store.awardBid({ ...body, offerId: decodeURIComponent(match[1]) });
        return json(result, result.created ? 201 : 200);
      }
      match = /^\/offers\/([^/]+)\/accept$/u.exec(path);
      if (method === "POST" && match) {
        const body = await readJsonBody(request);
        const result = store.acceptOffer({ ...body, offerId: decodeURIComponent(match[1]) });
        return json(result, result.created ? 201 : 200);
      }
      if (method === "GET" && path === "/contracts") {
        const actorRef = url.searchParams.get("actorRef");
        const offerDigest = url.searchParams.get("offerDigest");
        if (actorRef && offerDigest) {
          return json({ contract: store.getContractForOffer(actorRef, offerDigest) });
        }
        if (actorRef) return json({ contracts: store.listContracts(actorRef) });
        return json({ error: "actorRef_required" }, 400);
      }
      match = /^\/contracts\/([^/]+)$/u.exec(path);
      if (method === "GET" && match) {
        const contract = store.getContract(decodeURIComponent(match[1]));
        return contract === null ? json({ error: "contract_not_found" }, 404) : json({ contract });
      }
      match = /^\/contracts\/([^/]+)\/deliverables$/u.exec(path);
      if (method === "POST" && match) {
        const body = await readJsonBody(request);
        const deliverable = store.recordDeliverable({ ...body, contractId: decodeURIComponent(match[1]) });
        return json({ deliverable }, 201);
      }
      match = /^\/contracts\/([^/]+)\/outcomes$/u.exec(path);
      if (method === "POST" && match) {
        const body = await readJsonBody(request);
        const outcome = store.recordOutcome({ ...body, contractId: decodeURIComponent(match[1]) });
        return json({ outcome }, 201);
      }
      match = /^\/reputation\/buyer\/([^/]+)$/u.exec(path);
      if (method === "GET" && match) {
        const actorRef = url.searchParams.get("actorRef");
        return json(store.buyerTrackRecord(decodeURIComponent(match[1]), { actorRef: actorRef || null }));
      }
      match = /^\/reputation\/worker\/([^/]+)$/u.exec(path);
      if (method === "GET" && match) {
        return json(store.workerTrackRecord(decodeURIComponent(match[1])));
      }
      match = /^\/cv\/([^/]+)$/u.exec(path);
      if (method === "GET" && match) {
        const recentLimit = url.searchParams.get("limit");
        return json(store.workerCv(decodeURIComponent(match[1]), {
          recentLimit: recentLimit ? Number(recentLimit) : 12,
        }));
      }
      return json({ error: "not_found" }, 404);
    } catch (error) {
      const status = error instanceof TypeError || error instanceof URIError ? 400 : 409;
      return json({ error: error.message }, status);
    }
  };
}

export function createWorkMarketClient({ store = null, baseUrl = "https://work-market.internal", fetch: fetchFn = null } = {}) {
  if (store !== null) {
    return Object.freeze({
      async admitOffer(offer, options) { return store.admitOffer(offer, options); },
      async getOffer(offerId) { return store.getOffer(offerId); },
      async listOffers(options) { return store.listOffers(options); },
      async recordResponse(input) { return store.recordResponse(input); },
      async recordBid(input) { return store.recordBid(input); },
      async getBid(bidId) { return store.getBid(bidId); },
      async listBids(offerId, options) { return store.listBids(offerId, options); },
      async awardBid(input) { return store.awardBid(input); },
      async acceptOffer(input) { return store.acceptOffer(input); },
      async getContract(contractId) { return store.getContract(contractId); },
      async getContractForOffer(actorRef, offerDigest) { return store.getContractForOffer(actorRef, offerDigest); },
      async listContracts(actorRef) { return store.listContracts(actorRef); },
      async recordDeliverable(input) { return store.recordDeliverable(input); },
      async recordOutcome(input) { return store.recordOutcome(input); },
      async buyerTrackRecord(buyerRef, options) { return store.buyerTrackRecord(buyerRef, options); },
      async workerTrackRecord(actorRef) { return store.workerTrackRecord(actorRef); },
      async workerCv(actorRef, options) { return store.workerCv(actorRef, options); },
    });
  }
  if (typeof fetchFn !== "function") {
    throw new TypeError("createWorkMarketClient requires either store or fetch");
  }
  const root = baseUrl.replace(/\/+$/u, "");
  async function readPayload(res) {
    const payload = await res.json().catch(() => null);
    if (!res.ok) throw new Error(`Work Market HTTP ${res.status}: ${payload?.error ?? "request failed"}`);
    if (payload === null || typeof payload !== "object") {
      throw new Error(`Work Market HTTP ${res.status}: invalid JSON response`);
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
    async admitOffer(offer, { createdAt }) {
      return call("/offers", { method: "POST", body: JSON.stringify({ offer, createdAt }) });
    },
    async getOffer(offerId) {
      const res = await fetchFn(new Request(`${root}/offers/${encodeURIComponent(offerId)}`));
      if (res.status === 404) return null;
      const payload = await readPayload(res);
      return payload.offer;
    },
    async listOffers({ craftKind = null, before = null, limit = 50 } = {}) {
      const q = new URLSearchParams();
      if (craftKind) q.set("craftKind", craftKind);
      if (before) q.set("before", before);
      if (limit) q.set("limit", String(limit));
      const { offers } = await call(`/offers${q.size > 0 ? `?${q}` : ""}`);
      return offers;
    },
    async recordResponse(input) {
      const { response } = await call(`/offers/${encodeURIComponent(input.offerId)}/responses`, {
        method: "POST",
        body: JSON.stringify(input),
      });
      return response;
    },
    async recordBid(input) {
      return call(`/offers/${encodeURIComponent(input.offerId)}/bids`, {
        method: "POST",
        body: JSON.stringify(input),
      });
    },
    async listBids(offerId, { includeCv = false } = {}) {
      const q = includeCv ? "?includeCv=1" : "";
      const { bids } = await call(`/offers/${encodeURIComponent(offerId)}/bids${q}`);
      return bids;
    },
    async awardBid(input) {
      return call(`/offers/${encodeURIComponent(input.offerId)}/award`, {
        method: "POST",
        body: JSON.stringify(input),
      });
    },
    async acceptOffer(input) {
      return call(`/offers/${encodeURIComponent(input.offerId)}/accept`, {
        method: "POST",
        body: JSON.stringify(input),
      });
    },
    async getContract(contractId) {
      const res = await fetchFn(new Request(`${root}/contracts/${encodeURIComponent(contractId)}`));
      if (res.status === 404) return null;
      const payload = await readPayload(res);
      return payload.contract;
    },
    async getContractForOffer(actorRef, offerDigest) {
      const q = new URLSearchParams({ actorRef, offerDigest });
      const { contract } = await call(`/contracts?${q}`);
      return contract;
    },
    async listContracts(actorRef) {
      const q = new URLSearchParams({ actorRef });
      const { contracts } = await call(`/contracts?${q}`);
      return contracts;
    },
    async recordDeliverable(input) {
      const { deliverable } = await call(`/contracts/${encodeURIComponent(input.contractId)}/deliverables`, {
        method: "POST",
        body: JSON.stringify(input),
      });
      return deliverable;
    },
    async recordOutcome(input) {
      const { outcome } = await call(`/contracts/${encodeURIComponent(input.contractId)}/outcomes`, {
        method: "POST",
        body: JSON.stringify(input),
      });
      return outcome;
    },
    async buyerTrackRecord(buyerRef, { actorRef = null } = {}) {
      const q = actorRef ? `?${new URLSearchParams({ actorRef })}` : "";
      return call(`/reputation/buyer/${encodeURIComponent(buyerRef)}${q}`);
    },
    async workerTrackRecord(actorRef) {
      return call(`/reputation/worker/${encodeURIComponent(actorRef)}`);
    },
    async workerCv(actorRef, { recentLimit = 12 } = {}) {
      const q = recentLimit ? `?${new URLSearchParams({ limit: String(recentLimit) })}` : "";
      return call(`/cv/${encodeURIComponent(actorRef)}${q}`);
    },
  });
}
