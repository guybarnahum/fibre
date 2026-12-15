import test from "node:test";
import assert from "node:assert/strict";

import {
  authenticateAccessRequest,
  authorizeAdminPrincipal,
  buildAdminActivitySql,
  createAdminDashboardWorker,
  normalizeAdminPrincipalEmail,
  parseAdminActivityQuery,
  validateAccessClaims,
} from "./worker.mjs";
import { readAdminAppearanceCoverage } from "./appearance-coverage.mjs";

function activity(overrides = {}) {
  return {
    activityVersion: "fibre-runtime-activity-v0.1",
    activityId: "act_1",
    occurredAt: "2026-09-01T14:00:00.000Z",
    recordedAt: "2026-09-01T14:00:00.100Z",
    environment: "staging",
    service: "world-kernel",
    deploymentGitSha: "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
    requestId: "req_1",
    genesisId: "gen_1",
    threadId: "thr_1",
    experienceId: null,
    sessionId: null,
    correlationId: "req_1",
    causationId: null,
    stage: "world.publication",
    status: "succeeded",
    attempt: 1,
    message: null,
    error: null,
    evidence: { eventId: "evt_1" },
    ...overrides,
  };
}

function fakeD1(records, { admins = {}, entitlementError = null } = {}) {
  const calls = [];
  return {
    calls,
    prepare(sql) {
      return {
        bind(...bindings) {
          calls.push({ sql, bindings });
          if (sql.startsWith("SELECT admin FROM fibre_admin_entitlements")) {
            return {
              all: async () => {
                if (entitlementError) throw entitlementError;
                const admin = admins[bindings[0]];
                return { results: admin === undefined ? [] : [{ admin }] };
              },
            };
          }
          return { all: async () => ({ results: records.map((record) => ({ record_json: JSON.stringify(record) })) }) };
        },
      };
    },
  };
}

function jwtPart(value) {
  return Buffer.from(JSON.stringify(value), "utf8").toString("base64url");
}

async function signedAccessToken({ privateKey, kid, claims }) {
  const header = jwtPart({ alg: "RS256", kid, typ: "JWT" });
  const payload = jwtPart(claims);
  const input = `${header}.${payload}`;
  const signature = await crypto.subtle.sign(
    "RSASSA-PKCS1-v1_5",
    privateKey,
    new TextEncoder().encode(input),
  );
  return { token: `${input}.${Buffer.from(signature).toString("base64url")}`, input, signature: new Uint8Array(signature) };
}

test("activity query parser supports recent, failure, and exact identity views", () => {
  assert.equal(parseAdminActivityQuery(new URL("https://admin/activity?kind=recent&limit=50")).kind, "recent");
  assert.equal(parseAdminActivityQuery(new URL("https://admin/activity?kind=failures")).kind, "failures");
  assert.deepEqual(
    parseAdminActivityQuery(new URL("https://admin/activity?kind=thread&value=thr_1&status=failed&service=world-kernel")),
    { kind: "thread", value: "thr_1", service: "world-kernel", stage: null, status: "failed", before: null, limit: 100 },
  );
  assert.throws(() => parseAdminActivityQuery(new URL("https://admin/activity?kind=request")), /Fibre identifier/u);
  assert.throws(() => parseAdminActivityQuery(new URL("https://admin/activity?kind=recent&limit=500")), /between 1 and 200/u);
});

test("admin SQL is parameterized and exact identity chains are chronological", () => {
  const query = parseAdminActivityQuery(new URL("https://admin/activity?kind=request&value=req_1&service=birth-center&limit=50"));
  const built = buildAdminActivitySql({ environment: "staging", query });
  assert.match(built.sql, /request_id = \?/u);
  assert.match(built.sql, /service = \?/u);
  assert.match(built.sql, /ORDER BY occurred_at ASC/u);
  assert.deepEqual(built.bindings, ["staging", "req_1", "birth-center", 50]);

  const failures = buildAdminActivitySql({
    environment: "staging",
    query: parseAdminActivityQuery(new URL("https://admin/activity?kind=failures")),
  });
  assert.match(failures.sql, /status IN \('failed','retrying'\)/u);
  assert.match(failures.sql, /ORDER BY occurred_at DESC/u);
});

test("Admin principal email is normalized and authorized only by exact D1 admin=1", async () => {
  assert.equal(normalizeAdminPrincipalEmail({ email: " Operator@Example.COM " }), "operator@example.com");
  assert.equal(normalizeAdminPrincipalEmail({ email: "invalid" }), null);
  assert.equal(normalizeAdminPrincipalEmail({}), null);

  const d1 = fakeD1([], { admins: { "operator@example.com": 1, "disabled@example.com": 0 } });
  assert.equal(await authorizeAdminPrincipal({ ACTIVITY_LOG: d1 }, { email: "Operator@Example.com" }), true);
  assert.equal(await authorizeAdminPrincipal({ ACTIVITY_LOG: d1 }, { email: "disabled@example.com" }), false);
  assert.equal(await authorizeAdminPrincipal({ ACTIVITY_LOG: d1 }, { email: "missing@example.com" }), false);
  assert.deepEqual(d1.calls[0].bindings, ["operator@example.com"]);
});

test("Admin Worker verifies a signed Cloudflare Access JWT and exposes its email claim to the D1 gate", async () => {
  const teamDomain = "https://fibre-admin-test.cloudflareaccess.com";
  const audience = "admin-audience-test";
  const kid = "admin-test-key";
  const keyPair = await crypto.subtle.generateKey(
    { name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" },
    true,
    ["sign", "verify"],
  );
  const publicJwk = { ...(await crypto.subtle.exportKey("jwk", keyPair.publicKey)), kid, alg: "RS256", use: "sig" };
  const now = Math.floor(Date.now() / 1000);
  const signed = await signedAccessToken({
    privateKey: keyPair.privateKey,
    kid,
    claims: { aud: audience, iss: teamDomain, exp: now + 300, nbf: now - 10, email: "Operator@Example.com", sub: "access-user" },
  });
  const fetchImpl = async (url) => {
    assert.equal(url, `${teamDomain}/cdn-cgi/access/certs`);
    return new Response(JSON.stringify({ keys: [publicJwk] }), { status: 200, headers: { "Content-Type": "application/json" } });
  };
  const env = { FIBRE_ACCESS_TEAM_DOMAIN: teamDomain, FIBRE_ACCESS_AUD: audience };
  const request = new Request("https://admin.staging.insidefibre.com/", { headers: { "Cf-Access-Jwt-Assertion": signed.token } });
  const claims = await authenticateAccessRequest(request, env, { fetchImpl });
  assert.equal(claims.email, "Operator@Example.com");
  assert.equal(normalizeAdminPrincipalEmail(claims), "operator@example.com");

  const cookieClaims = await authenticateAccessRequest(
    new Request("https://admin.staging.insidefibre.com/api/live", {
      headers:{ Cookie:`CF_Authorization=${signed.token}; other=value` },
    }),
    env,
    { fetchImpl },
  );
  assert.equal(cookieClaims.email, "Operator@Example.com", "Access cookie did not authenticate WebSocket-style request");

  const tamperedSignature = Uint8Array.from(signed.signature);
  tamperedSignature[0] ^= 1;
  const tamperedToken = `${signed.input}.${Buffer.from(tamperedSignature).toString("base64url")}`;
  const forged = await authenticateAccessRequest(
    new Request("https://admin.staging.insidefibre.com/", { headers: { "Cf-Access-Jwt-Assertion": tamperedToken } }),
    env,
    { fetchImpl },
  );
  assert.equal(forged, null);
});

test("admin API requires both Access authentication and D1 Admin entitlement", async () => {
  const d1 = fakeD1([activity()], { admins: { "operator@example.com": 1 } });
  const worker = createAdminDashboardWorker({ authenticate: async () => ({ sub: "admin", email: "Operator@Example.com" }) });
  const response = await worker.fetch(new Request("https://admin.insidefibre.com/api/activity?kind=request&value=req_1"), {
    FIBRE_ENVIRONMENT: "staging",
    ACTIVITY_LOG: d1,
  });
  assert.equal(response.status, 200);
  const payload = await response.json();
  assert.equal(payload.environment, "staging");
  assert.equal(payload.records.length, 1);
  assert.equal(payload.records[0].activityId, "act_1");
  assert.equal(payload.summary.failures, 0);
  assert.deepEqual(d1.calls[0].bindings, ["operator@example.com"]);
  assert.deepEqual(d1.calls[1].bindings, ["staging", "req_1", 100]);
});

test("authenticated non-admins and principals without email are denied", async () => {
  const d1 = fakeD1([], { admins: { "reader@example.com": 0 } });
  const nonAdmin = createAdminDashboardWorker({ authenticate: async () => ({ email: "reader@example.com" }) });
  const denied = await nonAdmin.fetch(new Request("https://admin.insidefibre.com/"), { ACTIVITY_LOG: d1 });
  assert.equal(denied.status, 403);
  assert.deepEqual(await denied.json(), { error: "admin_required" });

  const noEmail = createAdminDashboardWorker({ authenticate: async () => ({ sub: "user" }) });
  const noEmailResponse = await noEmail.fetch(new Request("https://admin.insidefibre.com/"), { ACTIVITY_LOG: d1 });
  assert.equal(noEmailResponse.status, 403);
  assert.deepEqual(await noEmailResponse.json(), { error: "admin_required" });
});

test("Admin entitlement-store failure fails closed without impersonating non-admin", async () => {
  const d1 = fakeD1([], { admins: {}, entitlementError: new Error("D1 unavailable") });
  const worker = createAdminDashboardWorker({ authenticate: async () => ({ email: "operator@example.com" }) });
  const response = await worker.fetch(new Request("https://admin.insidefibre.com/"), { ACTIVITY_LOG: d1 });
  assert.equal(response.status, 503);
  assert.deepEqual(await response.json(), { error: "admin_authorization_unavailable" });
});

test("admin surface fails closed without an authenticated Access principal while health stays public", async () => {
  const worker = createAdminDashboardWorker({ authenticate: async () => null });
  const denied = await worker.fetch(new Request("https://admin.insidefibre.com/"), {});
  assert.equal(denied.status, 403);
  assert.deepEqual(await denied.json(), { error: "access_required" });

  const health = await worker.fetch(new Request("https://admin.insidefibre.com/healthz"), {});
  assert.equal(health.status, 200);
  assert.equal((await health.json()).service, "admin-dashboard");
});

test("Access claims require expected audience, issuer, and live expiry", () => {
  const now = 1_800_000_000;
  const common = { aud: "aud_1", iss: "https://fibre.cloudflareaccess.com", exp: now + 60, nbf: now - 60 };
  assert.equal(validateAccessClaims(common, { audience: "aud_1", issuer: "https://fibre.cloudflareaccess.com", nowSeconds: now }), true);
  assert.equal(validateAccessClaims({ ...common, aud: "other" }, { audience: "aud_1", issuer: "https://fibre.cloudflareaccess.com", nowSeconds: now }), false);
  assert.equal(validateAccessClaims({ ...common, exp: now - 1 }, { audience: "aud_1", issuer: "https://fibre.cloudflareaccess.com", nowSeconds: now }), false);
});


test("Activity page API preserves the live head cursor", async () => {
  const row = activity();
  const d1 = {
    prepare(sql) {
      return {
        bind() {
          return {
            async all() {
              if (sql.startsWith("SELECT admin FROM fibre_admin_entitlements")) {
                return { results:[{ admin:1 }] };
              }
              if (sql.startsWith("SELECT COUNT")) return { results:[{ total:1 }] };
              return { results:[{
                activity_id:row.activityId,
                occurred_at:row.occurredAt,
                recorded_at:row.recordedAt,
                record_json:JSON.stringify(row),
              }] };
            },
          };
        },
      };
    },
  };
  const worker = createAdminDashboardWorker({
    authenticate:async () => ({ email:"operator@example.com" }),
  });
  const response = await worker.fetch(
    new Request("https://admin.insidefibre.com/api/activity/page?kind=recent&mode=raw"),
    { FIBRE_ENVIRONMENT:"staging", ACTIVITY_LOG:d1 },
  );
  const payload = await response.json();

  assert.equal(response.status,200);
  assert.equal(typeof payload.headCursor,"string","Activity page hid the cursor required for live deltas");
});


test("Admin Appearance coverage proxies one authoritative World scan", async () => {
  const coverage = {
    contract:"fibre-appearance-coverage-v0.1",
    threadCount:2,
    lineageCount:4,
    coverage:{ explicit:2, partial:0, broad:0, fallback:2, missing:0 },
    holes:[{
      key:"afr_north.morocco",
      referencePopulation:"afr_north.morocco",
      coverage:"fallback",
      threadIds:["thr_morocco"],
      threadCount:1,
      sides:2,
      weightedSides:2,
      priority:6,
      places:[],
    }],
    migrationCandidates:[],
    lineages:[],
    model:[],
  };
  let worldCalls=0;
  const payload=await readAdminAppearanceCoverage({
    privateToken:"0123456789abcdef",
    worldKernel:{
      async fetch(request){
        worldCalls+=1;
        assert.equal(request.method,"GET");
        assert.equal(new URL(request.url).pathname,"/internal/appearance/coverage");
        assert.equal(request.headers.get("x-fibre-private-token"),"0123456789abcdef");
        return Response.json(coverage);
      },
    },
  });

  assert.equal(payload.contract,"fibre-appearance-coverage-v0.1");
  assert.equal(payload.holes[0].referencePopulation,"afr_north.morocco");
  assert.equal(worldCalls,1,"Admin Appearance repeated the authoritative coverage scan");
});


test("Admin static CSP allows Cloudflare analytics without allowing inline scripts",async()=>{
  const worker=createAdminDashboardWorker({
    authenticate:async()=>({email:"operator@example.com"}),
    authorize:async()=>true,
  });
  const response=await worker.fetch(
    new Request("https://admin.insidefibre.com/"),
    {
      ASSETS:{
        fetch:async()=>new Response("<!doctype html><title>Admin</title>",{
          headers:{"Content-Type":"text/html; charset=utf-8"},
        }),
      },
    },
  );
  const csp=response.headers.get("Content-Security-Policy")??"";
  assert.match(csp,/script-src 'self' https:\/\/static\.cloudflareinsights\.com/u,
    "Admin CSP blocked Cloudflare analytics");
  assert.match(csp,/connect-src 'self' https:\/\/cloudflareinsights\.com/u,
    "Admin CSP blocked Cloudflare analytics telemetry");
  assert.doesNotMatch(csp,/unsafe-inline/u,
    "Admin CSP allowed inline scripts while fixing analytics");
});

test("Admin serves real pages and gives missing documents HTTP 404 instead of Activity", async () => {
  const seen=[];
  const worker=createAdminDashboardWorker({
    authenticate:async()=>({email:"operator@example.com"}),
    authorize:async()=>true,
  });
  const pages=new Map([
    ["/", "<h1>Activity</h1>"],
    ["/visual-identity-review.html", "<h1>Visual identity review</h1>"],
    ["/404.html", "<h1>404 · Page not found</h1>"],
    ["/styles.css", "body{}"],
  ]);
  const env={ASSETS:{async fetch(request){
    const path=new URL(request.url).pathname;
    seen.push(path);
    // Cloudflare's canonical redirect from /index.html to / must never be triggered.
    if(path==="/index.html")return Response.redirect("https://admin.insidefibre.com/",308);
    const text=pages.get(path);
    if(text===undefined){
      return path.endsWith(".js")
        ?new Response("not found",{status:404})
        :new Response(pages.get("/404.html"),{status:404,
          headers:{"Content-Type":"text/html"}});
    }
    return new Response(text,{headers:{"Content-Type":path.endsWith(".html")||path==="/"?"text/html":"text/css"}});
  }}};
  for(const path of ["/", "/goals", "/society", "/economy", "/conduct", "/providers", "/library", "/libraries", "/lab/rehearsals", "/threads", "/activity", "/appearance", "/thread/thr_123"]){
    const response=await worker.fetch(new Request("https://admin.insidefibre.com"+path,
      {headers:{Accept:"text/html"}}),env);
    assert.equal(response.status,200,"Known Admin page "+path+" became unavailable");
  }
  const reviewer=await worker.fetch(new Request("https://admin.insidefibre.com/visual-identity-review.html",
    {headers:{Accept:"text/html"}}),env);
  assert.equal(reviewer.status,200,"Deployed reviewer must remain accessible");
  assert.match(await reviewer.text(),/Visual identity review/u);

  for(const path of ["/visual-review-not-deployed.html","/not-an-admin-page"]){
    const response=await worker.fetch(new Request("https://admin.insidefibre.com"+path,
      {headers:{Accept:"text/html"}}),env);
    assert.equal(response.status,404,"Unknown page "+path+" must not load Activity");
    assert.match(await response.text(),/Page not found/u);
  }
  const asset=await worker.fetch(new Request("https://admin.insidefibre.com/missing.js"),env);
  assert.equal(asset.status,404);
  assert.doesNotMatch(await asset.text(),/Page not found/u,"A missing script must not receive a document");
  assert.equal(seen.includes("/index.html"),false,
    "Admin must never fetch canonical-redirected /index.html for page routes");
  assert.ok(seen.includes("/not-an-admin-page"),
    "An unknown route must reach Cloudflare's native 404 response");
});

test("Cloudflare Admin assets serve the dedicated 404 page natively", async()=>{
  const {readFile}=await import("node:fs/promises");
  const config=JSON.parse(await readFile(new URL("./wrangler.jsonc",import.meta.url),"utf8"));
  assert.equal(config.assets.not_found_handling,"404-page",
    "Cloudflare must not redirect unknown Admin pages to Activity");
  assert.equal(config.assets.run_worker_first,true,
    "Admin routes must still pass through the Worker");
});

test("Visual identity reviewer loads its image comparison styles under Admin CSP",async()=>{
  const {readFile}=await import("node:fs/promises");
  const page=await readFile(new URL("../../../../apps/admin-dashboard/visual-identity-review.html",import.meta.url),"utf8");
  const styles=await readFile(new URL("../../../../apps/admin-dashboard/visual-identity-review.css",import.meta.url),"utf8");
  assert.match(page,/rel="stylesheet" href="\/visual-identity-review\.css"/u,
    "Reviewer stylesheet is not loaded");
  assert.doesNotMatch(page,/<style(?:\s|>)/u,
    "Inline CSS is blocked by Admin CSP");
  assert.match(styles,/grid-template-columns:repeat\(3,/u,
    "Canonical, FID, and thumbnail must share one row");
});

test("GET /api/economy/overview aggregates live Work Market, Banking, and Payments bindings and degrades gracefully when unbound", async () => {
  const { mkdtempSync, rmSync } = await import("node:fs");
  const os = await import("node:os");
  const path = await import("node:path");
  const { createSqliteStateInfraDriver } = await import("#infra/providers/local/sqlite-state");
  const { createBankingClient, createBankingHandler, openBankingStore } = await import("#services/banking/src/index.mjs");
  const { createWorkMarketHandler, openWorkMarketStore } = await import("#services/work-market/src/index.mjs");
  const { createPaymentsHandler, createPaymentsService, openPaymentsStore } = await import("#services/payments/src/index.mjs");
  const { readAdminEconomyOverview } = await import("./admin-worker.mjs");

  const dir = mkdtempSync(path.join(os.tmpdir(), "fibre-admin-econ-"));
  const wmStore = openWorkMarketStore({
    infraDriver: createSqliteStateInfraDriver({ driverId: "adm-wm", scopes: { wm: path.join(dir, "wm.sqlite") } }),
    stateScopeId: "wm",
  });
  const bkStore = openBankingStore({
    infraDriver: createSqliteStateInfraDriver({ driverId: "adm-bk", scopes: { bk: path.join(dir, "bk.sqlite") } }),
    stateScopeId: "bk",
  });
  const payStore = openPaymentsStore({
    infraDriver: createSqliteStateInfraDriver({ driverId: "adm-pay", scopes: { pay: path.join(dir, "pay.sqlite") } }),
    stateScopeId: "pay",
  });

  try {
    const bkHandler = createBankingHandler({ store: bkStore });
    const wmHandler = createWorkMarketHandler({ store: wmStore });
    const bkClient = createBankingClient({ store: bkStore });
    const payService = createPaymentsService({ store: payStore, bankingClient: bkClient });
    const payHandler = createPaymentsHandler({ service: payService });

    // Seed one cleared deposit and one work offer so overview returns non-empty live state
    const { intent } = payService.createDepositIntent({
      accountRef: "org:addis_review",
      amountMinor: 5000,
      currency: "USD",
      creditsToMint: 5000,
      rail: "sandbox_rail",
      idempotencyKey: "adm_econ_seed",
      createdAt: "2026-12-21T08:00:00.000Z",
    });
    await payService.confirmProviderWebhook({
      provider: "simulated_processor",
      providerEventId: "evt_adm_1",
      intentId: intent.intentId,
      status: "succeeded",
      settledAt: "2026-12-21T08:01:00.000Z",
    });
    wmStore.admitOffer({
      buyerRef: "org:addis_review",
      title: "Draft civic synthesis",
      brief: "Compare two library essays.",
      craftKind: "writing",
      deliverableKind: "memo",
      acceptanceCriteria: "Clear comparison.",
      deadlineAt: "2026-12-24T00:00:00.000Z",
      compensationCredits: 200,
      permissions: [],
    }, { createdAt: "2026-12-21T08:02:00.000Z" });

    const baseEnv = {
      FIBRE_ENVIRONMENT: "staging",
      FIBRE_PRIVATE_TOKEN: "tok_admin_econ",
    };

    // 1. Bound to all 3 standalone economic services
    const boundJson = await readAdminEconomyOverview({
      ...baseEnv,
      WORK_MARKET: { fetch: (u, init) => wmHandler(new Request(u, init)) },
      BANKING: { fetch: (u, init) => bkHandler(new Request(u, init)) },
      PAYMENTS: { fetch: (u, init) => payHandler(new Request(u, init)) },
    });
    assert.equal(boundJson.contract, "fibre-admin-economy-overview-v0.1");
    assert.deepEqual(boundJson.bound, { workMarket: true, banking: true, payments: true });
    assert.equal(boundJson.workMarket.totals.offers, 1);
    assert.equal(boundJson.banking.trialBalance.balanced, true);
    assert.equal(boundJson.payments.ok, true);
    assert.equal(boundJson.payments.bankDriftCredits, 0);

    // 2. Graceful unbound response (before staging economy:deploy)
    const unboundJson = await readAdminEconomyOverview(baseEnv);
    assert.deepEqual(unboundJson.bound, { workMarket: false, banking: false, payments: false });
    assert.equal(unboundJson.workMarket, null);
    assert.equal(unboundJson.banking, null);
    assert.equal(unboundJson.payments, null);
  } finally {
    payStore.close();
    bkStore.close();
    wmStore.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("GET /api/society/overview proxies bounded stored-facts society overview from WORLD_KERNEL with window validation", async () => {
  const { proxySocietyOverview } = await import("./admin-service-proxies.mjs");
  let seenUrl = null;
  let seenToken = null;
  const response = await proxySocietyOverview({
    FIBRE_PRIVATE_TOKEN: "tok_society_test",
    WORLD_KERNEL: {
      async fetch(request) {
        seenUrl = request.url;
        seenToken = request.headers.get("x-fibre-private-token");
        return Response.json({
          contract: "fibre-society-overview-v1",
          mode: "live",
          hours: 72,
          lanes: [],
          encounters: [],
          venues: [],
          socialMatrix: { cells: {} },
          divergence: { livelihoodClusters: 0, modernDomainsAvg: 0 },
        });
      },
    },
  }, 72);
  assert.equal(response.status, 200);
  assert.equal(seenUrl, "https://world.internal/internal/society/overview?hours=72");
  assert.equal(seenToken, "tok_society_test");
  const body = await response.json();
  assert.equal(body.contract, "fibre-society-overview-v1");
  assert.equal(body.mode, "live");
});

test("GET /api/threads/:threadId/cv returns live Work Market verifiable CV when bound and degrades gracefully when unbound", async () => {
  const { mkdtempSync, rmSync } = await import("node:fs");
  const os = await import("node:os");
  const path = await import("node:path");
  const { createSqliteStateInfraDriver } = await import("#infra/providers/local/sqlite-state");
  const { createWorkMarketHandler, openWorkMarketStore } = await import("#services/work-market/src/index.mjs");
  const { readAdminThreadWorkCv } = await import("./admin-worker.mjs");

  const dir = mkdtempSync(path.join(os.tmpdir(), "fibre-admin-cv-"));
  const wmStore = openWorkMarketStore({
    infraDriver: createSqliteStateInfraDriver({ driverId: "adm-cv", scopes: { wm: path.join(dir, "wm.sqlite") } }),
    stateScopeId: "wm",
  });
  try {
    const wmHandler = createWorkMarketHandler({ store: wmStore });
    const { offer } = wmStore.admitOffer({
      buyerRef: "org:addis_press",
      title: "Historical synthesis",
      brief: "Compare two readings.",
      craftKind: "writing",
      deliverableKind: "memo",
      acceptanceCriteria: "Grounded.",
      deadlineAt: "2026-12-30T18:00:00.000Z",
      compensationCredits: 120,
      permissions: ["read_public_library"],
    }, { createdAt: "2026-12-21T08:00:00.000Z" });
    const { contract } = wmStore.acceptOffer({
      offerId: offer.offerId,
      offerDigest: offer.offerDigest,
      actorRef: "thread:thr_habiba_001",
      outwardReply: "Accepted.",
      agreedCredits: 120,
      agreedDeadlineAt: offer.deadlineAt,
      acceptedAt: "2026-12-21T09:00:00.000Z",
    });
    const deliverable = wmStore.recordDeliverable({
      contractId: contract.contractId,
      actorRef: "thread:thr_habiba_001",
      summary: "Delivered synthesis.",
      contentText: "Full essay.",
      submittedAt: "2026-12-22T10:00:00.000Z",
    });
    wmStore.recordOutcome({
      contractId: contract.contractId,
      deliverableId: deliverable.deliverableId,
      buyerRef: "org:addis_press",
      verdict: "accepted",
      feedback: "Strong synthesis.",
      settledCredits: 120,
      recordedAt: "2026-12-22T12:00:00.000Z",
    });

    const baseEnv = { FIBRE_ENVIRONMENT: "staging", FIBRE_PRIVATE_TOKEN: "tok_admin_cv" };
    const bound = await readAdminThreadWorkCv({
      ...baseEnv,
      WORK_MARKET: { fetch: (req) => wmHandler(req) },
    }, "thr_habiba_001");
    assert.equal(bound.contract, "fibre-admin-thread-cv-v1");
    assert.equal(bound.bound, true);
    assert.equal(bound.error, null);
    assert.equal(bound.cv.experienceSummary.completedDeliveries, 1);
    assert.equal(bound.cv.domains[0].craftKind, "writing");
    assert.match(bound.cv.cvDigest, /^sha256:/u);

    const unbound = await readAdminThreadWorkCv(baseEnv, "thr_habiba_001");
    assert.equal(unbound.bound, false);
    assert.equal(unbound.cv, null);
    assert.equal(unbound.error, null);
  } finally {
    wmStore.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("Admin conduct monitoring proxies conduct reports and injects authenticated operator identity on triage", async () => {
  const { createMemoryInfraDriver } = await import("#infra/providers/local");
  const {
    createConductReportStore,
    createInternalConductReportsApi,
  } = await import("#services/thread-presentation/src/conduct-reports.mjs");
  const { proxyConductReports, proxyConductReportReview } = await import("./admin-worker.mjs");

  const privateToken = "admin-conduct-private-token-1234";
  const infra = createMemoryInfraDriver();
  const store = createConductReportStore(infra.catalog);
  const created = await store.create({
    threadId: "thr_kaleb_001",
    threadDisplayName: "Kaleb Bekele",
    fibreIdentityNumber: "FIN-2026-ET-0042",
    category: "harmful_advice",
    note: "Gave unsafe medical dosing advice.",
    encounterStoryId: "story_med_01",
  });
  const internalApi = createInternalConductReportsApi({ store, privateToken });
  const env = {
    FIBRE_PRIVATE_TOKEN: privateToken,
    THREAD_PRESENTATION: { fetch: (request) => internalApi.fetch(request) },
  };

  const listRes = await proxyConductReports(env, new URL("https://admin.insidefibre.com/api/conduct-reports?status=open"));
  assert.equal(listRes.status, 200);
  const listed = await listRes.json();
  assert.equal(listed.counts.open, 1);
  assert.equal(listed.reports[0].reportId, created.reportId);

  const reviewRes = await proxyConductReportReview(
    new Request(`https://admin.insidefibre.com/api/conduct-reports/${created.reportId}/review`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status: "reviewed", reviewNote: "Verified on transcript." }),
    }),
    env,
    created.reportId,
    "guy@insidefibre.com",
  );
  assert.equal(reviewRes.status, 200);
  const reviewed = await reviewRes.json();
  assert.equal(reviewed.report.status, "reviewed");
  assert.equal(reviewed.report.reviewedBy, "guy@insidefibre.com");
  assert.equal(reviewed.report.reviewNote, "Verified on transcript.");
});

test("Admin providers control persists vendor pause and certified overrides through FibreAdminInfraMonitor and refuses uncertified world-kernel switches", async () => {
  const { loadEnvironmentManifestSync } = await import("#infra/deployments/local-manifest.mjs");
  const {
    FibreAdminInfraMonitor,
    applyAdminProviderOverride,
    applyAdminProviderPause,
    readAdminProvidersView,
    readInternalProviderOverrides,
  } = await import("./admin-worker.mjs");

  const storageMap = new Map();
  const monitor = new FibreAdminInfraMonitor(
    {
      storage: {
        get: async (key) => storageMap.get(key),
        put: async (key, value) => { storageMap.set(key, value); },
      },
    },
    {},
  );
  const privateToken = "admin-providers-private-token-1234";
  const env = {
    FIBRE_ENVIRONMENT: "staging",
    FIBRE_PRIVATE_TOKEN: privateToken,
    FIBRE_DEPLOYMENT_MANIFEST: loadEnvironmentManifestSync("cloudflare"),
    INFRA_MONITOR: {
      idFromName: (name) => name,
      get: () => ({ fetch: (url, init) => monitor.fetch(new Request(url, init)) }),
    },
  };

  // Pause openai via Admin API.
  const pauseRes = await applyAdminProviderPause(
    new Request("https://admin.insidefibre.com/api/providers/pause", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ provider: "openai", paused: true, reason: "Credits exhausted" }),
    }),
    env,
    "guy@insidefibre.com",
  );
  assert.equal(pauseRes.status, 200);
  const pausedPayload = await pauseRes.json();
  assert.equal(pausedPayload.view.summary.pausedProviders, 1);

  // Switch thread-presentation moderation to Llama Guard directly.
  const overrideRes = await applyAdminProviderOverride(
    new Request("https://admin.insidefibre.com/api/providers/override", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        serviceId: "thread-presentation",
        port: "moderation",
        integrationId: "host-moderation-cloudflare-llama-guard",
        reason: "Pin backup while OpenAI is down",
      }),
    }),
    env,
    "guy@insidefibre.com",
  );
  assert.equal(overrideRes.status, 200);
  const overriddenPayload = await overrideRes.json();
  assert.equal(overriddenPayload.view.summary.activeOverrides, 1);

  // Uncertified world-kernel override is refused.
  await assert.rejects(
    () => applyAdminProviderOverride(
      new Request("https://admin.insidefibre.com/api/providers/override", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          serviceId: "world-kernel",
          port: "livedNow",
          integrationId: "lived-workers-ai-gemma4",
        }),
      }),
      env,
      "guy@insidefibre.com",
    ),
    /model:quality certification|has not passed model:quality/u,
  );

  // View and private internal endpoint reflect persisted state.
  const view = await readAdminProvidersView(env);
  assert.equal(view.audit.length, 2);

  const deniedInternal = await readInternalProviderOverrides(
    new Request("https://admin.insidefibre.com/internal/provider-overrides"),
    env,
  );
  assert.equal(deniedInternal.status, 403);

  const internalRes = await readInternalProviderOverrides(
    new Request("https://admin.insidefibre.com/internal/provider-overrides", {
      headers: { "x-fibre-private-token": privateToken },
    }),
    env,
  );
  assert.equal(internalRes.status, 200);
  const internalState = await internalRes.json();
  assert.equal(internalState.pausedProviders.openai.reason, "Credits exhausted");
  assert.equal(internalState.portOverrides["thread-presentation::moderation"].integrationId, "host-moderation-cloudflare-llama-guard");
});
