// Role in Fibre: Internal HTTP route dispatcher for Cloudflare World Kernel
// (`FibreWorldDurableObject`), handling operator audits, snapshots, schema
// migration, thread directory, observatory, repair, and reconciliation controls.
//
// Where this sits in Fibre:
//   Layer 7 (Infrastructure & Deployments — Cloudflare World Kernel host).
//   Called by `FibreWorldDurableObject.fetch` inside `withStateCost(...)` so
//   every routed request automatically reports SQLite row-read/write telemetry.
//
// Key invariants (for humans & AI):
//   - Every operator/internal endpoint (except public-facing `/internal/threads/:id/identity`)
//     enforces constant-time `x-fibre-private-token` verification against
//     `env.FIBRE_PRIVATE_TOKEN`.
//   - `/internal/world-schema/migrate` is the ONLY endpoint allowed to run
//     before `worldSchemaStatus().ready === true` and resets cached `schemaStatus`
//     + `runtime` after a clean install.
//   - `/internal/reconciliation/stop` pauses (never permanently shuts down)
//     the reconciliation loop so a subsequent `/wake` reliably restarts alarms.
//   - Route fallback order at the bottom preserves exact precedence:
//     `repairApi` → `visualRecoveryApi` → `inspectionApi` → `birthApi` → `404`.
import { privateTokenAuthorized } from "#infra/service";
import { openEmbodimentInspectionStore } from "#services/world-kernel/src/embodiment-store.mjs";
import { openLivedExperienceStore } from "#services/world-kernel/src/lived-experience-store.mjs";
import { keepLibraryBooks } from "#services/world-kernel/src/scene-glance.mjs";
import { fetchGutenbergText } from "#integrations/books/gutenberg-text.mjs";
import { composeWorldCatalogue, createRemoteLibraryCatalogue } from "#integrations/library/remote-library-client.mjs";
import { readWorldEventOverview } from "#services/world-kernel/src/world-event-observatory.mjs";
import { readSocietyOverview } from "#services/world-kernel/src/society-overview.mjs";
import { readWorldSnapshotPage } from "#services/world-kernel/src/world-snapshot.mjs";
import { readPublicSociety } from "#services/world-kernel/src/public-society.mjs";
import { openLivedNowStore, openLivedNowInspectionStore } from "#services/world-kernel/src/lived-now-store.mjs";
import { auditLivedContinuity } from "#services/world-kernel/src/lived-now-boundary.mjs";
import { openGenesisFirstLifeStore } from "#services/world-kernel/src/genesis-first-life-store.mjs";
import { readThreadBirthCityNames } from "#services/world-kernel/src/thread-directory-store.mjs";
import { THREAD_REPAIR_CONTRACT } from "#services/world-kernel/src/thread-genesis-repair-api.mjs";
import { installWorldSchemas } from "#services/world-kernel/src/world-schema-installation.mjs";
import { auditWorldIntegrityBatch } from "#services/world-kernel/src/world-integrity-audit.mjs";
import {
  THREAD_RE_GENESIS_ROUTE,
  createThreadReGenesisApi,
} from "#services/world-kernel/src/thread-re-genesis.mjs";
import {
  resumeAlarmAfterSchemaInstall,
  installWorldSchemaForRevision,
} from "./schema-lifecycle.mjs";
import {
  bodyThreadObservatory,
  currentThreadObservatory,
  originsThreadObservatory,
  threadObservatory,
} from "./observatory-projections.mjs";

export const WORLD_SCOPE_ID = "world";
export const THREAD_OBSERVATORY_ROUTE = /^\/internal\/threads\/([A-Za-z0-9][A-Za-z0-9._:-]{0,255})\/observatory$/u;

const THREAD_IDENTITY_ROUTE = /^\/internal\/threads\/([A-Za-z0-9][A-Za-z0-9._:-]{0,255})\/identity$/u;
const THREAD_REPAIR_ROUTE = /^\/internal\/threads\/([A-Za-z0-9][A-Za-z0-9._:-]{0,255})\/repair$/u;
const THREAD_DIRECTORY_ROUTE = "/internal/thread-directory/search";
const THREAD_DIRECTORY_NAMES_ROUTE = "/internal/thread-directory/names";
const THREAD_DIRECTORY_ENTRIES_ROUTE = "/internal/thread-directory/entries";
const THREAD_DIRECTORY_PRESENCE_ROUTE = "/internal/thread-directory/presence";
const THREAD_DIRECTORY_ENTRY_ROUTE = /^\/internal\/thread-directory\/entry\/([A-Za-z0-9][A-Za-z0-9._:-]{0,255})$/u;
const APPEARANCE_COVERAGE_ROUTE = "/internal/appearance/coverage";
const APPEARANCE_CALIBRATIONS_ROUTE = "/internal/appearance/calibrations";
const THREAD_MIGRATIONS_ROUTE = "/internal/thread-migrations";
const THREAD_MIGRATION_ENTRY_ROUTE = /^\/internal\/thread-migrations\/([^/]+)$/u;

export function privateOperatorAuthorized(request, env) {
  return privateTokenAuthorized(request, env?.FIBRE_PRIVATE_TOKEN);
}

function repairJson(status, payload, cacheHit) {
  return Response.json(payload, {
    status,
    headers: {
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
      "content-security-policy": "default-src 'none'",
      "x-fibre-health-projection": cacheHit ? "hit" : "miss",
    },
  });
}

function directorySearch(url) {
  const allowed = new Set(["q", "fin", "limit"]);
  for (const key of url.searchParams.keys()) {
    if (!allowed.has(key)) throw new TypeError(`unsupported Thread directory parameter ${key}`);
  }
  const limitText = url.searchParams.get("limit") ?? "50";
  if (!/^\d+$/u.test(limitText)) throw new TypeError("Thread directory limit is invalid");
  const limit = Number(limitText);
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > 5000) {
    throw new TypeError("Thread directory limit is invalid");
  }
  const query = url.searchParams.get("q");
  const fin = url.searchParams.get("fin");
  if (query !== null && query.length > 240) throw new TypeError("Thread directory query is too long");
  if (fin !== null && fin.length > 64) throw new TypeError("Thread directory FIN is too long");
  return { query, fin, limit };
}

export async function reconciliationState(runtime) {
  const scheduledTimeMs = await runtime.infraDriver.scheduler.get(WORLD_SCOPE_ID);
  return Object.freeze({
    scheduled: scheduledTimeMs !== null,
    scheduledTimeMs,
    running: runtime.reconciliationProcess.running,
  });
}

// ---------------------------------------------------------------------------
// Main internal route dispatcher for FibreWorldDurableObject
// ---------------------------------------------------------------------------

export async function handleWorldInternalRequest(host, request, url) {
  // 1. Integrity audit, public society, library keep, snapshot, events & first-life recovery
  if (url.pathname === "/internal/integrity/audit") {
    if (request.method !== "POST") return Response.json({ error: { code: "METHOD_NOT_ALLOWED" } }, { status: 405 });
    if (!privateOperatorAuthorized(request, host.env)) {
      return Response.json({ error: { code: "PRIVATE_TOKEN_REQUIRED" } }, { status: 403 });
    }
    try {
      const input = await request.json();
      if (!input || typeof input !== "object" || Array.isArray(input)) {
        throw new TypeError("audit body must be an object");
      }
      return Response.json(auditWorldIntegrityBatch(host.worldStorage, input));
    } catch (error) {
      if (error instanceof TypeError) {
        return Response.json({ error: { code: "INVALID_AUDIT_REQUEST", message: error.message } }, { status: 400 });
      }
      throw error;
    }
  }

  // For Presentation's public society view: which of its public Threads rest,
  // and who met whom at a public venue lately (no words, nothing private).
  if (url.pathname === "/internal/public-society") {
    if (request.method !== "POST") return Response.json({ error: "METHOD_NOT_ALLOWED" }, { status: 405 });
    if (!privateOperatorAuthorized(request, host.env)) {
      return Response.json({ error: "PRIVATE_TOKEN_REQUIRED" }, { status: 403 });
    }
    try {
      const input = await request.json();
      return Response.json(readPublicSociety(host.worldStorage, { threadIds: input?.threadIds }));
    } catch (error) {
      if (error instanceof TypeError || error instanceof SyntaxError) {
        return Response.json({ error: "INVALID_PUBLIC_SOCIETY_REQUEST", message: error.message }, { status: 400 });
      }
      throw error;
    }
  }

  // For an operator: the library keeps its books now, a few at a time, so
  // readings never wait on the catalogue, and access is proven from here.
  if (url.pathname === "/internal/library/keep") {
    if (request.method !== "POST") return Response.json({ error: "METHOD_NOT_ALLOWED" }, { status: 405 });
    if (!privateOperatorAuthorized(request, host.env)) {
      return Response.json({ error: "PRIVATE_TOKEN_REQUIRED" }, { status: 403 });
    }
    const body = await request.json().catch(() => ({}));
    const limit = Number.isSafeInteger(body?.limit) && body.limit >= 1 && body.limit <= 12 ? body.limit : 6;
    const experience = openLivedExperienceStore(host.worldStorage);
    const booksCatalogue = { fetchText: (query) => fetchGutenbergText(query) };
    const catalogue = host.env?.LIBRARY
      ? composeWorldCatalogue({
        books: booksCatalogue,
        library: createRemoteLibraryCatalogue({ fetcher: host.env.LIBRARY }),
      })
      : booksCatalogue;
    try {
      return Response.json(await keepLibraryBooks({
        experienceStore: experience,
        limit,
        at: new Date().toISOString(),
        catalogue,
      }));
    } finally {
      experience.close?.();
    }
  }

  // For an operator rehearsing the World locally (world:fast-forward): the
  // whole World, a table page at a time. Read-only and Thread-private.
  if (url.pathname === "/internal/world/snapshot") {
    if (request.method !== "GET") return Response.json({ error: "METHOD_NOT_ALLOWED" }, { status: 405 });
    if (!privateOperatorAuthorized(request, host.env)) {
      return Response.json({ error: "PRIVATE_TOKEN_REQUIRED" }, { status: 403 });
    }
    const table = url.searchParams.get("table");
    if (table === null) {
      return Response.json({
        at: new Date().toISOString(),
        schemaDigest: host.env.FIBRE_WORLD_SCHEMA_DIGEST ?? null,
        gitSha: host.env.FIBRE_DEPLOYMENT_GIT_SHA ?? null,
      });
    }
    const number = (name, fallback) => (url.searchParams.has(name) ? Number(url.searchParams.get(name)) : fallback);
    try {
      return Response.json(readWorldSnapshotPage(host.worldStorage, {
        table,
        after: number("after", null),
        offset: number("offset", null),
        limit: number("limit", 500),
      }));
    } catch (error) {
      if (error instanceof TypeError) {
        return Response.json({ error: "INVALID_WORLD_SNAPSHOT_REQUEST", message: error.message }, { status: 400 });
      }
      throw error;
    }
  }

  if (url.pathname === "/internal/world-events/overview") {
    if (request.method !== "GET") return Response.json({ error: "METHOD_NOT_ALLOWED" }, { status: 405 });
    if (!privateOperatorAuthorized(request, host.env)) {
      return Response.json({ error: "PRIVATE_TOKEN_REQUIRED" }, { status: 403 });
    }
    const raw = url.searchParams.get("hours") ?? "24";
    if ([...url.searchParams.keys()].some((key) => key !== "hours")
      || !/^\d{1,3}$/u.test(raw) || Number(raw) < 1 || Number(raw) > 168) {
      return Response.json({ error: "INVALID_WORLD_EVENT_WINDOW" }, { status: 400 });
    }
    return Response.json(readWorldEventOverview(host.worldStorage, { hours: Number(raw) }));
  }

  if (url.pathname === "/internal/society/overview") {
    if (request.method !== "GET") return Response.json({ error: "METHOD_NOT_ALLOWED" }, { status: 405 });
    if (!privateOperatorAuthorized(request, host.env)) {
      return Response.json({ error: "PRIVATE_TOKEN_REQUIRED" }, { status: 403 });
    }
    const raw = url.searchParams.get("hours") ?? "24";
    if ([...url.searchParams.keys()].some((key) => key !== "hours")
      || !/^\d{1,3}$/u.test(raw) || Number(raw) < 1 || Number(raw) > 168) {
      return Response.json({ error: "INVALID_SOCIETY_OVERVIEW_WINDOW" }, { status: 400 });
    }
    return Response.json(readSocietyOverview(host.worldStorage, { hours: Number(raw) }));
  }

  if (url.pathname === "/internal/first-life/backlog") {
    if (request.method !== "GET") return Response.json({ error: "METHOD_NOT_ALLOWED" }, { status: 405 });
    if (!privateOperatorAuthorized(request, host.env)) {
      return Response.json({ error: "PRIVATE_TOKEN_REQUIRED" }, { status: 403 });
    }
    const firstLife = openGenesisFirstLifeStore(host.worldStorage);
    try {
      return Response.json({
        contract: "fibre-first-life-backlog-v1",
        threads: firstLife.unstarted(),
      });
    } finally {
      firstLife.close();
    }
  }

  if (url.pathname === "/internal/first-life/recover") {
    if (request.method !== "POST") return Response.json({ error: "METHOD_NOT_ALLOWED" }, { status: 405 });
    if (!privateOperatorAuthorized(request, host.env)) {
      return Response.json({ error: "PRIVATE_TOKEN_REQUIRED" }, { status: 403 });
    }
    const body = await request.json().catch(() => null);
    if (!body || Object.keys(body).length !== 1 || !Array.isArray(body.threadIds)) {
      return Response.json({ error: "EXPECTED_THREAD_IDS" }, { status: 400 });
    }
    const store = openGenesisFirstLifeStore(host.worldStorage);
    let result;
    try {
      result = store.enqueueMissing(body.threadIds, new Date().toISOString());
    } catch (error) {
      return Response.json({
        error: "FIRST_LIFE_RECOVERY_REJECTED",
        detail: String(error.message ?? error).slice(0, 180),
      }, { status: 409 });
    } finally {
      store.close();
    }
    // The existing World alarm processes one durable birth obligation at a
    // time. This endpoint never invokes individual cognition or LivedNow.
    const wake = await host.runtimeForRequest().reconciliationRuntime.requestWake();
    return Response.json({ ok: true, ...result, wake });
  }

  // 2. Explicit World schema installation (runs prior to normal schema readiness)
  if (url.pathname === "/internal/world-schema/migrate") {
    if (request.method !== "POST") return Response.json({ error: "METHOD_NOT_ALLOWED" }, { status: 405 });
    if (!privateOperatorAuthorized(request, host.env)) {
      return Response.json({ error: "PRIVATE_TOKEN_REQUIRED" }, { status: 403 });
    }
    const input = await request.json().catch(() => null);
    const deploymentGitSha = host.env.FIBRE_DEPLOYMENT_GIT_SHA ?? null;
    const result = installWorldSchemaForRevision({
      expectedGitSha: input?.expectedGitSha,
      deploymentGitSha,
      // Yield the 409 before aborting this obsolete in-memory instance.
      // Storage and its durable alarm are intentionally untouched.
      onSuperseded: (expected) => host.ctx.waitUntil(new Promise((resolve) =>
        setTimeout(resolve, 0)).then(() => host.ctx.abort(`superseded by ${expected.slice(0, 7)}`))),
      expectedSchemaDigest: host.env.FIBRE_WORLD_SCHEMA_DIGEST ?? deploymentGitSha,
      readInstalledSchemaDigest: () => host.worldSchemaStatus().installedSchemaDigest,
      install: () => installWorldSchemas(
        { infraDriver: host.infraDriver, stateScopeId: WORLD_SCOPE_ID },
        { deploymentGitSha, schemaDigest: host.env.FIBRE_WORLD_SCHEMA_DIGEST ?? deploymentGitSha },
      ),
    });
    if (result.body.installed) {
      host.schemaStatus = null;
      await resumeAlarmAfterSchemaInstall(host.ctx.storage);
      // A running World can now reopen its installed, schema-ready stores.
      await host.runtime?.close();
      host.runtime = null;
    }
    return Response.json(result.body, { status: result.status });
  }

  // 3. Appearance calibration coverage & Thread migration summaries
  if (url.pathname === APPEARANCE_COVERAGE_ROUTE) {
    if (url.search !== "") return Response.json({ error: { code: "QUERY_NOT_SUPPORTED" } }, { status: 400 });
    if (request.method !== "GET") return Response.json({ error: { code: "METHOD_NOT_ALLOWED" } }, { status: 405 });
    if (!privateOperatorAuthorized(request, host.env)) {
      return Response.json({ error: { code: "PRIVATE_TOKEN_REQUIRED" } }, { status: 403 });
    }
    await host.refreshCalibrationModel();
    return Response.json(host.appearanceCoverageForRequest().scan());
  }

  if (url.pathname === APPEARANCE_CALIBRATIONS_ROUTE) {
    if (url.search !== "") return Response.json({ error: { code: "QUERY_NOT_SUPPORTED" } }, { status: 400 });
    if (request.method !== "GET") return Response.json({ error: { code: "METHOD_NOT_ALLOWED" } }, { status: 405 });
    if (!privateOperatorAuthorized(request, host.env)) {
      return Response.json({ error: { code: "PRIVATE_TOKEN_REQUIRED" } }, { status: 403 });
    }
    const model = await host.refreshCalibrationModel();
    return Response.json({
      contract: "fibre-human-appearance-calibration-model-v0.1",
      model: model.calibrations(),
    });
  }

  if (url.pathname === THREAD_MIGRATIONS_ROUTE) {
    if (url.search !== "") return Response.json({ error: { code: "QUERY_NOT_SUPPORTED" } }, { status: 400 });
    if (request.method !== "GET") return Response.json({ error: { code: "METHOD_NOT_ALLOWED" } }, { status: 405 });
    if (!privateOperatorAuthorized(request, host.env)) {
      return Response.json({ error: { code: "PRIVATE_TOKEN_REQUIRED" } }, { status: 403 });
    }
    await host.refreshCalibrationModel();
    return Response.json(host.migrationSummaryForRequest().scan());
  }

  const migrationEntryMatch = THREAD_MIGRATION_ENTRY_ROUTE.exec(url.pathname);
  if (migrationEntryMatch !== null) {
    if (url.search !== "") return Response.json({ error: { code: "QUERY_NOT_SUPPORTED" } }, { status: 400 });
    if (request.method !== "GET") return Response.json({ error: { code: "METHOD_NOT_ALLOWED" } }, { status: 405 });
    if (!privateOperatorAuthorized(request, host.env)) {
      return Response.json({ error: { code: "PRIVATE_TOKEN_REQUIRED" } }, { status: 403 });
    }
    await host.refreshCalibrationModel();
    const migration = host.migrationSummaryForRequest().inspect(decodeURIComponent(migrationEntryMatch[1]));
    if (migration === null) return Response.json({ error: { code: "THREAD_NOT_FOUND" } }, { status: 404 });
    return Response.json({
      contract: "fibre-thread-migration-summary-entry-v0.1",
      migration,
    });
  }

  // 4. Thread directory search, entries, birth-city names & presence
  if (url.pathname === THREAD_DIRECTORY_NAMES_ROUTE) {
    if (request.method !== "GET") return Response.json({ error: { code: "METHOD_NOT_ALLOWED" } }, { status: 405 });
    if (!privateOperatorAuthorized(request, host.env)) {
      return Response.json({ error: { code: "PRIVATE_TOKEN_REQUIRED" } }, { status: 403 });
    }
    const birthCity = url.searchParams.get("birthCity");
    if (url.searchParams.size !== 1 || birthCity === null || !birthCity.trim() || birthCity.length > 240) {
      return Response.json({ error: { code: "INVALID_REQUEST", detail: "Exact birthCity is required" } }, { status: 400 });
    }
    return Response.json({
      contract: "fibre-world-birth-city-names-v0.1",
      birthCity,
      names: readThreadBirthCityNames(host.worldStorage, birthCity),
    });
  }

  if (url.pathname === THREAD_DIRECTORY_ROUTE) {
    if (request.method !== "GET") return Response.json({ error: { code: "METHOD_NOT_ALLOWED" } }, { status: 405 });
    if (!privateOperatorAuthorized(request, host.env)) {
      return Response.json({ error: { code: "PRIVATE_TOKEN_REQUIRED" } }, { status: 403 });
    }
    try {
      return Response.json({
        contract: "fibre-world-thread-registry-v0.2",
        ...host.directoryPopulationForRequest(directorySearch(url)),
      });
    } catch (error) {
      if (error instanceof TypeError) {
        return Response.json({ error: { code: "INVALID_REQUEST", detail: error.message } }, { status: 400 });
      }
      throw error;
    }
  }

  if (url.pathname === THREAD_DIRECTORY_ENTRIES_ROUTE) {
    if (url.search !== "") return Response.json({ error: { code: "QUERY_NOT_SUPPORTED" } }, { status: 400 });
    if (request.method !== "POST") return Response.json({ error: { code: "METHOD_NOT_ALLOWED" } }, { status: 405 });
    if (!privateOperatorAuthorized(request, host.env)) {
      return Response.json({ error: { code: "PRIVATE_TOKEN_REQUIRED" } }, { status: 403 });
    }
    try {
      const body = await request.json();
      if (!body || typeof body !== "object" || Array.isArray(body) || !Array.isArray(body.threadIds)) {
        throw new TypeError("Thread directory entries request requires threadIds");
      }
      return Response.json({
        contract: "fibre-world-thread-directory-entries-v0.1",
        ...host.directoryForRequest().entries(body.threadIds),
      });
    } catch (error) {
      if (error instanceof TypeError || error instanceof SyntaxError) {
        return Response.json({ error: { code: "INVALID_REQUEST", detail: error.message } }, { status: 400 });
      }
      throw error;
    }
  }

  if (url.pathname === THREAD_DIRECTORY_PRESENCE_ROUTE) {
    if (url.search !== "") return Response.json({ error: { code: "QUERY_NOT_SUPPORTED" } }, { status: 400 });
    if (request.method !== "POST") return Response.json({ error: { code: "METHOD_NOT_ALLOWED" } }, { status: 405 });
    if (!privateOperatorAuthorized(request, host.env)) {
      return Response.json({ error: { code: "PRIVATE_TOKEN_REQUIRED" } }, { status: 403 });
    }
    try {
      const body = await request.json();
      if (!body || typeof body !== "object" || Array.isArray(body) || !Array.isArray(body.threadIds)) {
        throw new TypeError("Thread presence request requires threadIds");
      }
      return Response.json({
        contract: "fibre-world-thread-presence-v0.1",
        ...host.directoryForRequest().presence(body.threadIds),
      });
    } catch (error) {
      if (error instanceof TypeError || error instanceof SyntaxError) {
        return Response.json({ error: { code: "INVALID_REQUEST", detail: error.message } }, { status: 400 });
      }
      throw error;
    }
  }

  const directoryEntryMatch = THREAD_DIRECTORY_ENTRY_ROUTE.exec(url.pathname);
  if (directoryEntryMatch !== null) {
    if (url.search !== "") return Response.json({ error: { code: "QUERY_NOT_SUPPORTED" } }, { status: 400 });
    if (request.method !== "GET") return Response.json({ error: { code: "METHOD_NOT_ALLOWED" } }, { status: 405 });
    if (!privateOperatorAuthorized(request, host.env)) {
      return Response.json({ error: { code: "PRIVATE_TOKEN_REQUIRED" } }, { status: 403 });
    }
    const thread = host.directoryEntryForRequest(decodeURIComponent(directoryEntryMatch[1]));
    if (thread === null) return Response.json({ error: { code: "THREAD_NOT_FOUND" } }, { status: 404 });
    return Response.json({
      contract: "fibre-world-thread-directory-entry-v0.1",
      thread,
    });
  }

  // 5. Thread identity, scoped Observatory views, and cached health/repair diagnosis
  const identityMatch = THREAD_IDENTITY_ROUTE.exec(url.pathname);
  if (identityMatch !== null) {
    if (url.search !== "") return Response.json({ error: { code: "QUERY_NOT_SUPPORTED" } }, { status: 400 });
    if (request.method !== "GET") return Response.json({ error: { code: "METHOD_NOT_ALLOWED" } }, { status: 405 });
    const identity = host.directoryForRequest().get(decodeURIComponent(identityMatch[1]));
    if (identity === null) return Response.json({ error: { code: "THREAD_NOT_FOUND" } }, { status: 404 });
    const embodiments = openEmbodimentInspectionStore(host.worldStorage);
    let canonicalPortraits;
    try {
      canonicalPortraits = embodiments.listCurrent(identity.threadId)
        .filter((item) => item.kind === "portrait" && item.visibility === "public"
          && item.status === "available" && item.asset?.referenceObjectRef)
        .map(({ embodimentId, revision, kind, status, visibility, asset }) => ({
          embodimentId,
          revision,
          kind,
          status,
          visibility,
          asset: {
            referenceObjectRef: asset.referenceObjectRef,
            sha256: asset.sha256,
            mediaType: asset.mediaType,
            width: asset.width,
            height: asset.height,
          },
        }));
    } finally {
      embodiments.close();
    }
    return Response.json({
      contract: "fibre-world-thread-identity-v0.3",
      identity: { ...identity, embodiments: canonicalPortraits },
    });
  }

  const observatoryMatch = THREAD_OBSERVATORY_ROUTE.exec(url.pathname);
  if (observatoryMatch !== null) {
    const view = url.searchParams.get("view") ?? "full";
    if (!["full", "current", "origins", "body"].includes(view)
      || [...url.searchParams.keys()].some((key) => key !== "view")) {
      return Response.json({ error: { code: "QUERY_NOT_SUPPORTED" } }, { status: 400 });
    }
    if (request.method !== "GET") return Response.json({ error: { code: "METHOD_NOT_ALLOWED" } }, { status: 405 });
    if (!privateOperatorAuthorized(request, host.env)) {
      return Response.json({ error: { code: "PRIVATE_TOKEN_REQUIRED" } }, { status: 403 });
    }
    const threadId = decodeURIComponent(observatoryMatch[1]);
    const observatory = view === "current"
      ? currentThreadObservatory(host.runtimeForRequest(), threadId)
      : view === "body"
        ? bodyThreadObservatory(host.runtimeForRequest(), threadId)
        : view === "origins"
          ? originsThreadObservatory(host.runtimeForRequest(), threadId)
          : threadObservatory(host.runtimeForRequest(), threadId);
    if (observatory === null) return Response.json({ error: { code: "THREAD_NOT_FOUND" } }, { status: 404 });
    return Response.json({
      contract: "fibre-world-thread-observatory-v0.10",
      deploymentGitSha: typeof host.env?.FIBRE_DEPLOYMENT_GIT_SHA === "string"
        ? host.env.FIBRE_DEPLOYMENT_GIT_SHA
        : null,
      observatory,
    });
  }

  const repairMatch = THREAD_REPAIR_ROUTE.exec(url.pathname);
  if (repairMatch !== null && request.method === "GET") {
    if (url.search !== "") return repairJson(400, { error: { code: "QUERY_NOT_SUPPORTED" } }, false);
    if (!privateOperatorAuthorized(request, host.env)) {
      return repairJson(403, { error: { code: "PRIVATE_TOKEN_REQUIRED" } }, false);
    }
    const threadId = decodeURIComponent(repairMatch[1]);
    try {
      await host.refreshCalibrationModel();
      const health = await host.healthProjectionForRequest().inspect(threadId);
      return repairJson(health.diagnosis.exists ? 200 : 404, {
        contract: THREAD_REPAIR_CONTRACT,
        diagnosis: health.diagnosis,
        reconciliation: health.reconciliation,
      }, health.cacheHit);
    } catch (error) {
      console.error(JSON.stringify({
        event: "thread-health-projection-fallback",
        threadId,
        errorName: error?.constructor?.name ?? "Error",
        message: String(error?.message ?? error).slice(0, 512),
      }));
      try {
        const response = await host.runtimeForRequest().repairApi.fetch(request);
        if (response !== null) return response;
        throw new Error("Thread repair fallback did not recognize the repair route");
      } catch (fallbackError) {
        console.error(JSON.stringify({
          event: "thread-repair-diagnosis-failed",
          threadId,
          errorName: fallbackError?.constructor?.name ?? "Error",
          message: String(fallbackError?.message ?? fallbackError).slice(0, 512),
        }));
        return repairJson(503, {
          error: {
            code: "THREAD_REPAIR_DIAGNOSIS_FAILED",
            detail: fallbackError instanceof Error ? fallbackError.message : String(fallbackError),
            retryable: true,
          },
        }, false);
      }
    }
  }
  if (THREAD_REPAIR_ROUTE.test(url.pathname)) await host.refreshCalibrationModel();

  // 6. Reconciliation operator controls (status, continuity audit, stop/pause, wake)
  if (url.pathname === "/internal/reconciliation/status") {
    if (url.search !== "") return Response.json({ error: { code: "QUERY_NOT_SUPPORTED" } }, { status: 400 });
    if (request.method !== "GET") return Response.json({ error: { code: "METHOD_NOT_ALLOWED" } }, { status: 405 });
    if (!privateOperatorAuthorized(request, host.env)) {
      return Response.json({ error: { code: "PRIVATE_TOKEN_REQUIRED" } }, { status: 403 });
    }
    const runtime = host.runtimeForRequest();
    const lived = openLivedNowInspectionStore(runtime.worldStorage);
    try {
      return Response.json({
        reconciliation: await reconciliationState(runtime),
        earliestLivedBoundaryAt: lived.nextLivedBoundaryAt(),
        continuityAuditDue: lived.continuityAuditDue(new Date().toISOString()),
      });
    } finally {
      lived.close();
    }
  }

  if (url.pathname === "/internal/reconciliation/continuity-audit") {
    if (url.search !== "") return Response.json({ error: { code: "QUERY_NOT_SUPPORTED" } }, { status: 400 });
    if (request.method !== "POST") return Response.json({ error: { code: "METHOD_NOT_ALLOWED" } }, { status: 405 });
    if (!privateOperatorAuthorized(request, host.env)) {
      return Response.json({ error: { code: "PRIVATE_TOKEN_REQUIRED" } }, { status: 403 });
    }
    const runtime = host.runtimeForRequest();
    const lived = openLivedNowStore(runtime.worldStorage);
    try {
      const at = new Date().toISOString();
      const result = await auditLivedContinuity({
        livedNowStore: lived,
        reconciliationRuntime: runtime.reconciliationRuntime,
        at,
      });
      return Response.json({ ok: true, ...result });
    } finally {
      lived.close();
    }
  }

  const runtime = host.runtimeForRequest();
  if (THREAD_RE_GENESIS_ROUTE.test(url.pathname)) {
    const privateToken = typeof host.env?.FIBRE_PRIVATE_TOKEN === "string" ? host.env.FIBRE_PRIVATE_TOKEN : "";
    if (!privateToken.trim()) {
      return Response.json({ error: { code: "PRIVATE_TOKEN_REQUIRED" } }, { status: 403 });
    }
    const presentationBinding = host.env?.THREAD_PRESENTATION;
    const reissueFidCard = presentationBinding && typeof presentationBinding.fetch === "function"
      ? async ({ threadId, idempotencyKey }) => {
        const upstream = await presentationBinding.fetch(new Request(
          "https://thread-presentation.internal/internal/fid/reconcile",
          {
            method: "POST",
            headers: {
              Accept: "application/json",
              "Content-Type": "application/json",
              "x-fibre-private-token": privateToken,
            },
            body: JSON.stringify({ threadId, idempotencyKey, mode: "reissue" }),
          },
        ));
        const payload = await upstream.json().catch(() => null);
        if (!upstream.ok || payload?.ok !== true || !payload.result) {
          throw new Error(`FID reissue failed with HTTP ${upstream.status}: ${JSON.stringify(payload)}`);
        }
        return payload.result;
      }
      : null;
    const reGenesisApi = createThreadReGenesisApi({
      storage: runtime.worldStorage,
      privateToken,
      reconcilePresentationIdentity: runtime.presentationDelivery
        ? (threadId) => runtime.presentationDelivery.reconcileThreadPresentationIdentity(threadId)
        : null,
      reissueFidCard,
    });
    const reGenesisResponse = await reGenesisApi.fetch(request);
    if (reGenesisResponse !== null) return reGenesisResponse;
  }
  if (url.pathname === "/internal/reconciliation/stop" || url.pathname === "/internal/reconciliation/wake") {
    if (url.search !== "") return Response.json({ error: { code: "QUERY_NOT_SUPPORTED" } }, { status: 400 });
    if (request.method !== "POST") return Response.json({ error: { code: "METHOD_NOT_ALLOWED" } }, { status: 405 });
    if (!privateOperatorAuthorized(request, host.env)) {
      return Response.json({ error: { code: "PRIVATE_TOKEN_REQUIRED" } }, { status: 403 });
    }
    if (url.pathname.endsWith("/stop")) {
      // Pause, not shut down: the World must still answer the wake that
      // follows (Nov 28, a snapshot's stop left staging without an alarm).
      const cancelled = await runtime.reconciliationRuntime.pause();
      return Response.json({ ok: true, action: "stop", cancelled, reconciliation: await reconciliationState(runtime) });
    }
    const wake = await runtime.reconciliationRuntime.requestWake();
    return Response.json({ ok: true, action: "wake", wake, reconciliation: await reconciliationState(runtime) });
  }

  // 7. Sub-API fallthrough (repair writes, visual recovery, private inspection, birth intake)
  const repairResponse = await runtime.repairApi.fetch(request);
  if (repairResponse !== null) return repairResponse;
  const recoveryResponse = await runtime.visualRecoveryApi.fetch(request);
  if (recoveryResponse !== null) return recoveryResponse;
  const inspectionResponse = await runtime.inspectionApi.fetch(request);
  if (inspectionResponse !== null) return inspectionResponse;
  const birthResponse = await runtime.birthApi.fetch(request);
  if (birthResponse !== null) return birthResponse;
  return Response.json({ error: "not_found" }, { status: 404 });
}
