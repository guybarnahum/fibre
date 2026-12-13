// Role in Fibre: Cloudflare Durable Object host (`FibreWorldDurableObject`) and
// Worker entrypoint for World Kernel. Wires Cloudflare DO SQLite storage,
// reconciliation alarms, schema-install lifecycle, and state-cost telemetry to
// provider-neutral World Kernel services.
//
// Where this sits in Fibre:
//   Layer 7 (Infrastructure & Deployments — Cloudflare World Kernel).
//   Companion modules in this folder:
//     - `runtime.mjs`                 : constructs World stores, cognition, and bindings
//     - `observatory-projections.mjs` : read-only Thread Observatory views
//     - `internal-routes.mjs`         : HTTP dispatcher for `/internal/*` routes
//     - `schema-lifecycle.mjs`        : schema-stamp checks and install alarm deferral
//
// Key invariants (for humans & AI):
//   - No World runtime or reconciliation work may execute until
//     `worldSchemaStatus().ready === true`; unmigrated requests fail closed (503)
//     except `POST /internal/world-schema/migrate`.
//   - Stale alarm recovery (`reviveStaleWorldAlarm`) runs at most once per minute
//     independently of SQL availability so an expired DO alarm self-heals on traffic.
//   - Every request and alarm executes inside `withStateCost(...)`, emitting
//     `world-state-cost` structured logs and Observatory `x-fibre-state-*` headers
//     so K5 Durable Object row-read/write usage stays auditable in production.
import { DurableObject } from "cloudflare:workers";

import { createCloudflareInfraDriver } from "#infra/providers/cloudflare";
import { createHumanAppearanceCalibrationRegistry } from "#services/population-lab/src/calibration-registry.mjs";
import { createAppearanceCoverageService } from "#services/world-kernel/src/appearance-coverage-service.mjs";
import { createThreadMigrationSummaryService } from "#services/world-kernel/src/thread-migration-summary-service.mjs";
import {
  projectCurrentThreadLocation,
  projectOperatorCurrentPlace,
} from "#services/world-kernel/src/current-thread-location.mjs";
import { openLivedNowInspectionStore } from "#services/world-kernel/src/lived-now-store.mjs";
import { openSituatedLifeInspectionStore } from "#services/world-kernel/src/situated-life-store.mjs";
import { ThreadDirectoryStore } from "#services/world-kernel/src/thread-directory-store.mjs";
import { createThreadDirectoryService } from "#services/world-kernel/src/thread-directory-service.mjs";
import { ThreadHealthProjectionStore } from "#services/world-kernel/src/thread-health-projection-store.mjs";
import { createThreadHealthProjectionService } from "#services/world-kernel/src/thread-health-projection-service.mjs";
import { createCloudflareDurableObjectServiceRouter } from "#infra/deployments/cloudflare-do-service-router.mjs";
import { createWorldCloudflareRuntime } from "./runtime.mjs";
import cloudflareDeploymentYaml from "../../environments/cloudflare.yaml";
import { parseDeploymentManifest, resolveServiceDeployment } from "#infra/deployments/manifest.mjs";
import { modelProviderChecks, withModelProviders } from "#infra/deployments/model-provider-health.mjs";
import { openWorldStateDatabase } from "#services/world-kernel/src/world-state-storage.mjs";
import {
  reviveStaleWorldAlarm,
  WORLD_RECONCILIATION_SCOPE_ID,
} from "#services/world-kernel/src/world-reconciliation-process.mjs";
import {
  readWorldSchemaStatus,
  worldSchemaStatusError,
  deferAlarmForSchemaInstall,
} from "./schema-lifecycle.mjs";
import {
  optionalLivedRead,
  projectedCurrentLocation,
  projectedOperatorLocation,
} from "./observatory-projections.mjs";
import {
  THREAD_OBSERVATORY_ROUTE,
  WORLD_SCOPE_ID,
  handleWorldInternalRequest,
} from "./internal-routes.mjs";

const STATEMENTS_LOGGED = 8;

async function presentationSnapshotDigest(env, threadId) {
  const binding = env?.THREAD_PRESENTATION;
  if (!binding || typeof binding.fetch !== "function") return undefined;
  const response = await binding.fetch(new Request(
    `https://thread-presentation.internal/api/threads/${encodeURIComponent(threadId)}/snapshot`,
    { method: "HEAD", headers: { Accept: "application/json" } },
  ));
  if (response.status === 404) return null;
  if (response.status === 405) return undefined;
  if (!response.ok) throw new Error(`Thread Presentation witness failed with HTTP ${response.status}`);
  const digest = response.headers.get("x-fibre-snapshot-digest");
  return typeof digest === "string" && digest !== "" ? digest : undefined;
}

function stateCostDelta(before, after) {
  const labels = {};
  for (const label of new Set([...Object.keys(before.labels), ...Object.keys(after.labels)])) {
    const left = before.labels[label] ?? { rowsRead: 0, rowsWritten: 0, queries: 0 };
    const right = after.labels[label] ?? { rowsRead: 0, rowsWritten: 0, queries: 0 };
    const delta = {
      rowsRead: right.rowsRead - left.rowsRead,
      rowsWritten: right.rowsWritten - left.rowsWritten,
      queries: right.queries - left.queries,
    };
    if (delta.rowsRead !== 0 || delta.rowsWritten !== 0 || delta.queries !== 0) labels[label] = delta;
  }
  // The statements that read most in this operation, by text (K5): a few,
  // so a log line stays small; their sum over a day says where reads go.
  const statements = Object.entries(after.statements ?? {}).map(([statement, right]) => {
    const left = before.statements?.[statement] ?? { rowsRead: 0, queries: 0 };
    return { statement, rowsRead: right.rowsRead - left.rowsRead, queries: right.queries - left.queries };
  }).filter((item) => item.queries > 0).sort((a, b) => b.rowsRead - a.rowsRead).slice(0, STATEMENTS_LOGGED);
  return Object.freeze({
    rowsRead: after.rowsRead - before.rowsRead,
    rowsWritten: after.rowsWritten - before.rowsWritten,
    queries: after.queries - before.queries,
    labels: Object.freeze(labels),
    statements: Object.freeze(statements),
  });
}

function reconciliationOutcome(result) {
  const names = [
    "presentation", "visualPublication", "experienceConsolidation",
    "contactOutreach", "contactReception", "firstLife", "livedBoundary",
    "environmentEvolution", "socialOpportunity",
  ];
  return Object.fromEntries(names.flatMap((name) => {
    const entry = result[name];
    if (entry?.enabled !== true) return [];
    const work = entry.result ?? {};
    const counts = Object.fromEntries(
      ["attempted", "failed", "hasPending", "hasDue", "noticed", "nextDueAt"]
        .filter((key) => work[key] !== undefined)
        .map((key) => [key, work[key]]),
    );
    if (name === "firstLife" && Array.isArray(work.results)) {
      counts.lives = work.results.slice(0, 1).map((item) => ({
        threadId: item.threadId,
        outcome: item.outcome,
        ...(item.message ? { message: item.message } : {}),
      }));
    }
    if (name === "livedBoundary" && Array.isArray(work.results)) {
      counts.lives = work.results.slice(0, 1).map((item) => ({
        threadId: item.threadId,
        outcome: item.outcome,
        ...(item.message ? { message: String(item.message).slice(0, 180) } : {}),
      }));
    }
    if (name === "environmentEvolution" && Array.isArray(work.results)) {
      // The outcome is already durable; summarize it without inspecting
      // another World record or confusing no-change with absent attention.
      counts.decisions = Object.fromEntries(
        ["not_observable", "no_change", "changed", "failed"].map((outcome) => [
          outcome,
          work.results.filter((item) => item.outcome === outcome).length,
        ]),
      );
    }
    return [[name, {
      ok: entry.ok,
      ...(entry.error ? { error: String(entry.error.message).slice(0, 180) } : {}),
      ...counts,
    }]];
  }));
}

export class FibreWorldDurableObject extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.runtime = null;
    this.infraDriver = createCloudflareInfraDriver({
      stateScopes: { [WORLD_SCOPE_ID]: ctx.storage },
      schedulerScopes: { [WORLD_RECONCILIATION_SCOPE_ID]: ctx.storage },
      runtimeSchemaGuard: env.FIBRE_RUNTIME_SCHEMA_GUARD ?? null,
    });
    this.worldStorage = Object.freeze({
      infraDriver: this.infraDriver,
      stateScopeId: WORLD_SCOPE_ID,
      schemaReady: true,
    });
    this.health = this.infraDriver.health;
    this.threadDirectoryStore = null;
    this.threadDirectory = null;
    this.calibrationRegistry = null;
    this.calibrationModel = null;
    this.appearanceCoverage = null;
    this.threadMigrationSummary = null;
    this.schemaStatus = null;
    this.lastStaleAlarmCheckAt = null;
    this.threadHealthProjectionStore = null;
    this.threadHealthProjection = null;
  }

  // -------------------------------------------------------------------------
  // Lazy per-DO service accessors & schema-stamp verification
  // -------------------------------------------------------------------------

  calibrationRegistryForRequest() {
    if (this.calibrationRegistry === null) {
      const infra = createCloudflareInfraDriver({ catalogDatabase: this.env?.PRESENTATION_CATALOG });
      this.calibrationRegistry = createHumanAppearanceCalibrationRegistry(infra);
    }
    return this.calibrationRegistry;
  }

  async refreshCalibrationModel() {
    this.calibrationModel = await this.calibrationRegistryForRequest().model();
    return this.calibrationModel;
  }

  worldSchemaStatus() {
    if (this.schemaStatus !== null) return this.schemaStatus;
    const status = readWorldSchemaStatus(() => {
      const database = openWorldStateDatabase(this.worldStorage, {
        readOnly: true,
        storeName: "WorldSchemaStampRead",
      });
      try {
        try {
          const row = database.prepare(
            "SELECT installed_git_sha,installed_schema_digest FROM world_schema_installation WHERE id=1",
          ).get();
          return {
            installedGitSha: row?.installed_git_sha ?? null,
            installedSchemaDigest: row?.installed_schema_digest ?? null,
          };
        } catch (error) {
          if (!/no such column: installed_schema_digest/iu.test(String(error?.message ?? error))) {
            throw error;
          }
          // Previous World stamp schema, before this optimization.
          return {
            installedGitSha: database.prepare(
              "SELECT installed_git_sha FROM world_schema_installation WHERE id=1",
            ).get()?.installed_git_sha ?? null,
            installedSchemaDigest: null,
          };
        }
      } finally {
        database.close();
      }
    }, this.env.FIBRE_WORLD_SCHEMA_DIGEST ?? this.env.FIBRE_DEPLOYMENT_GIT_SHA ?? "local");
    // A transient storage outage must not be cached as schema absence.
    if (!status.unavailable) this.schemaStatus = status;
    return status;
  }

  runtimeForRequest() {
    if (!this.worldSchemaStatus().ready) {
      throw new Error("WORLD_SCHEMA_NOT_INSTALLED");
    }
    if (this.runtime === null) {
      this.runtime = createWorldCloudflareRuntime({
        storage: this.ctx.storage,
        env: this.env,
        calibrationModelProvider: () => this.calibrationModel,
        schemaManaged: true,
      });
    }
    return this.runtime;
  }

  directoryForRequest() {
    if (this.threadDirectory === null) {
      this.threadDirectoryStore = new ThreadDirectoryStore(this.worldStorage);
      this.threadDirectory = createThreadDirectoryService({ directoryStore: this.threadDirectoryStore });
    }
    return this.threadDirectory;
  }

  appearanceCoverageForRequest() {
    if (this.appearanceCoverage === null) {
      this.directoryForRequest();
      this.appearanceCoverage = createAppearanceCoverageService({
        directoryStore: this.threadDirectoryStore,
        physicalGenomeMigrationStore: this.runtimeForRequest().threadPhysicalGenomeMigrationStore,
        calibrationModelProvider: () => this.calibrationModel,
      });
    }
    return this.appearanceCoverage;
  }

  directoryPopulationForRequest(search) {
    const result = this.directoryForRequest().search(search);
    const livedNow = openLivedNowInspectionStore(this.worldStorage);
    let evidence;
    try {
      evidence = optionalLivedRead(
        () => livedNow.listCurrentLocationEvidence({ at: new Date().toISOString() }),
        [],
      );
    } finally {
      livedNow.close();
    }
    const byThread = new Map(evidence.map((entry) => [entry.threadId, entry]));
    return Object.freeze({
      ...result,
      threads: Object.freeze(result.threads.map((entry) => {
        const current = byThread.get(entry.threadId) ?? null;
        const situation = current?.currentSituation ?? null;
        const operatorCurrentPlace = projectOperatorCurrentPlace({
          ...current,
          worldPlaces: current?.worldPlaces ?? [],
          privateContextLocations: current?.privateContextLocations ?? [],
        });
        const currentLocation = projectCurrentThreadLocation({
          entry,
          currentSituation: situation,
          worldPlaces: current?.worldPlaces ?? [],
          placeEpisodes: current?.placeEpisodes ?? [],
          privatePlace: current?.privatePlace ?? null,
          contextLocations: current?.contextLocations ?? [],
        });
        const ref = situation?.location?.kind === "place"
          ? situation.location.placeRef : null;
        const world = (current?.worldPlaces ?? []).find((place) => place.ref === ref);
        const episode = (current?.placeEpisodes ?? []).find((place) =>
          `per:${place.episodeId}:${place.revision}` === ref);
        return Object.freeze({
          ...entry,
          lifeContinuity: current?.lifeContinuity ?? null,
          operatorCurrentPlace,
          currentLocation,
          unlocatedPlace: ref !== null && operatorCurrentPlace === null && currentLocation === null
            ? { placeRef: ref, name: world?.displayName ?? episode?.place?.displayName ?? null }
            : null,
        });
      })),
    });
  }

  directoryEntryForRequest(threadId) {
    const entry = this.directoryForRequest().get(threadId);
    if (entry === null) return null;
    const livedNow = openLivedNowInspectionStore(this.worldStorage);
    const situatedLife = openSituatedLifeInspectionStore(this.worldStorage);
    try {
      const currentSituation = optionalLivedRead(() => livedNow.getCurrentSituation(threadId), null);
      const placeEpisodes = optionalLivedRead(() => situatedLife.listCurrentPlaceEpisodes(threadId), []);
      const worldPlaces = optionalLivedRead(() => livedNow.listWorldPlaces(threadId), []);
      const privatePlace = currentSituation?.location?.kind === "place"
        ? optionalLivedRead(() => livedNow.getPrivatePlace(threadId, currentSituation.location.placeRef), null) : null;
      const currentLocation = projectedCurrentLocation(livedNow, threadId, {
        currentSituation, worldPlaces, placeEpisodes, privatePlace,
      });
      const plan = currentSituation?.sourcePlanRefs
        ?.map((ref) => livedNow.getPlan(threadId, ref)).find((value) => value?.kind === "personal") ?? null;
      return Object.freeze({
        ...entry,
        lifeContinuity: currentSituation === null ? null : {
          currentAt: currentSituation.establishedAt,
          planHorizonEnd: plan?.horizonEnd ?? null,
          nextAutonomousBoundary: livedNow.inspectLivedBoundary(threadId),
        },
        operatorCurrentPlace: projectedOperatorLocation(livedNow, threadId, {
          currentSituation, privatePlace, placeEpisodes, worldPlaces, currentLocation,
        }),
        currentLocation,
      });
    } finally {
      situatedLife.close();
      livedNow.close();
    }
  }

  migrationSummaryForRequest() {
    if (this.threadMigrationSummary === null) {
      const runtime = this.runtimeForRequest();
      this.threadMigrationSummary = createThreadMigrationSummaryService({
        appearanceCoverage: this.appearanceCoverageForRequest(),
        directoryStore: this.threadDirectoryStore,
        symbolicGenomeStore: runtime.symbolicGenomeStore,
        genesisBirthSexEvidence: runtime.genesisBirthSexEvidence,
      });
    }
    return this.threadMigrationSummary;
  }

  healthProjectionForRequest() {
    if (this.threadHealthProjection === null) {
      this.threadHealthProjectionStore = new ThreadHealthProjectionStore(this.worldStorage);
      this.threadHealthProjection = createThreadHealthProjectionService({
        projectionStore: this.threadHealthProjectionStore,
        presentationWitnessReader: {
          getSnapshotDigest: (threadId) => presentationSnapshotDigest(this.env, threadId),
        },
        diagnose: (threadId) => this.runtimeForRequest().repairService.diagnose(threadId),
        authorityWitness: () => Object.freeze((this.calibrationModel?.admissions ?? []).map((entry) => Object.freeze({
          id: entry.id,
          version: entry.version,
          approvalExperimentId: entry.evidence?.approvalExperimentId ?? null,
          admissionDigest: entry.evidence?.admissionDigest ?? null,
        }))),
      });
    }
    return this.threadHealthProjection;
  }

  // -------------------------------------------------------------------------
  // State-cost accounting, HTTP request lifecycle, and DO alarm loop
  // -------------------------------------------------------------------------

  async withStateCost(operation, run) {
    const state = this.infraDriver.state;
    if (typeof state.costSnapshot !== "function") return run();
    const before = state.costSnapshot(WORLD_SCOPE_ID);
    let response;
    try {
      response = await run();
      return response;
    } finally {
      const cost = stateCostDelta(before, state.costSnapshot(WORLD_SCOPE_ID));
      // A private Observatory inspection can measure its own SQL cost
      // without relying on sampled console tails or an extra DB query.
      if (response && (THREAD_OBSERVATORY_ROUTE.test(operation.path ?? "")
        || operation.path === "/internal/integrity/audit"
        || operation.path === "/internal/world-schema/migrate")) {
        response.headers.set("x-fibre-state-rows-read", String(cost.rowsRead));
        response.headers.set("x-fibre-state-rows-written", String(cost.rowsWritten));
        response.headers.set("x-fibre-state-queries", String(cost.queries));
        response.headers.set("x-fibre-state-top-stores", JSON.stringify(
          Object.entries(cost.labels)
            .sort(([, a], [, b]) => b.rowsRead - a.rowsRead || b.queries - a.queries)
            .slice(0, 8)
            .map(([store, usage]) => ({ store, ...usage })),
        ));
      }
      if (cost.queries !== 0 || cost.rowsRead !== 0 || cost.rowsWritten !== 0) {
        console.log(JSON.stringify({ event: "world-state-cost", ...operation, ...cost }));
      }
    }
  }

  async fetchWorldRequest(request, url) {
    return handleWorldInternalRequest(this, request, url);
  }

  async fetch(request) {
    const url = new URL(request.url);
    // Schema revision refusal must precede all World storage/scheduling work.
    if (url.pathname === "/internal/world-schema/migrate" && request.method === "POST") {
      return this.withStateCost({ kind: "request", method: "POST", path: url.pathname },
        () => this.fetchWorldRequest(request, url));
    }
    // Revive a stale alarm independently of World SQL availability.
    const at = Date.now();
    if (this.lastStaleAlarmCheckAt === null || at - this.lastStaleAlarmCheckAt >= 60_000) {
      const previous = this.lastStaleAlarmCheckAt;
      this.lastStaleAlarmCheckAt = at;
      try {
        const recovery = await reviveStaleWorldAlarm({
          scheduler: this.infraDriver.scheduler,
          scopeId: WORLD_RECONCILIATION_SCOPE_ID,
          at,
          lastCheckedAt: previous,
          running: this.runtime?.reconciliationProcess?.running === true,
        });
        if (recovery.revived) {
          console.warn(JSON.stringify({
            event: "world-stale-alarm-rearmed",
            staleAt: recovery.staleAt,
          }));
        }
      } catch (error) {
        console.warn(JSON.stringify({
          event: "world-stale-alarm-check-failed",
          message: String(error?.message ?? error).slice(0, 240),
        }));
      }
    }
    const schema = this.worldSchemaStatus();
    if (schema !== null && !schema.ready) {
      const response = { error: worldSchemaStatusError(schema) };
      if (url.pathname.startsWith("/internal/health/")) {
        return Response.json({
          ...response,
          ok: false,
          service: "world-kernel",
          deploymentGitSha: this.env.FIBRE_DEPLOYMENT_GIT_SHA ?? null,
          schema,
        }, { status: 503 });
      }
      return Response.json(response, { status: 503 });
    }
    if (request.method === "GET"
      && (url.pathname === "/internal/health/state" || url.pathname === "/internal/health/infra")) {
      const storage = await this.health.check();
      // Infrastructure health includes the model providers the World thinks
      // with, as its deployment configures them; the state route does not.
      const health = url.pathname === "/internal/health/infra"
        ? withModelProviders(storage, await modelProviderChecks({
          service: "world-kernel",
          environment: this.env,
          integrations: resolveServiceDeployment(
            parseDeploymentManifest(cloudflareDeploymentYaml), "world-kernel",
          ).integrations,
        }))
        : storage;
      return Response.json({
        ok: storage.level === "normal",
        service: "world-kernel",
        provider: health.provider,
        stateScopeId: WORLD_SCOPE_ID,
        stateChecked: true,
        deploymentGitSha: this.env.FIBRE_DEPLOYMENT_GIT_SHA ?? null,
        capabilities: ["state"],
        health,
      }, { status: storage.level === "normal" ? 200 : 503 });
    }
    return this.withStateCost(
      { kind: "request", method: request.method, path: url.pathname },
      () => this.fetchWorldRequest(request, url),
    );
  }

  async alarm(alarmInfo) {
    const schema = this.worldSchemaStatus();
    if (!schema.ready) {
      console.warn(JSON.stringify({
        event: "world-reconciliation-schema-not-installed",
        expectedGitSha: schema.expectedGitSha,
      }));
      await deferAlarmForSchemaInstall(this.ctx.storage);
      return;
    }
    return this.withStateCost({ kind: "alarm", path: "world-reconciliation" }, async () => {
      const runtime = this.runtimeForRequest();
      console.log(JSON.stringify({
        event: "world-reconciliation-alarm-started",
        retryCount: alarmInfo?.retryCount ?? 0,
        isRetry: alarmInfo?.isRetry === true,
      }));
      try {
        const result = await runtime.reconciliationRuntime.handleWake();
        console.log(JSON.stringify({
          event: "world-reconciliation-alarm-completed",
          reconciliationPending: result.reconciliationPending,
          retryDelayMs: result.retryDelayMs,
          nextWakeAt: result.nextWakeAt ?? null,
          nextWakeStage: result.nextWakeAt == null ? null
            : ["environmentEvolution", "socialOpportunity",
              "livedBoundary", "firstLife", "contactReception"].find((stage) =>
              result[stage]?.result?.nextDueAt === result.nextWakeAt) ?? null,
          stages: reconciliationOutcome(result),
        }));
        return result;
      } catch (error) {
        console.error(JSON.stringify({
          event: "world-reconciliation-alarm-failed",
          errorName: error?.constructor?.name ?? "Error",
          message: String(error?.message ?? error).slice(0, 512),
        }));
        throw error;
      }
    });
  }
}

export default createCloudflareDurableObjectServiceRouter({
  service: "world-kernel",
  bindingName: "WORLD_STATE",
  stateScopeId: WORLD_SCOPE_ID,
});
