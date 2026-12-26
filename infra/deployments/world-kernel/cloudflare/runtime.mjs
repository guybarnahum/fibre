// Role in Fibre: Deployment composition (world-kernel / cloudflare) for runtime (repairReconciliationDisposition, createWorldCloudflareRuntime).
// Wires provider-neutral Fibre services to concrete runtime bindings and secrets.
//
// Where this sits in Fibre:
//   Cloudflare Durable Object runtime assembly for `world-kernel`. Composes
//   World/Identity/Embodiment/Genesis/Genome/CivilRegistry stores over the
//   single DO SQLite scope, wires service-binding HTTP boundaries (Presentation,
//   Asset Generator, optional Work Market & Banking), and schedules durable
//   reconciliation & visual publication wakes.
//
// Key invariants:
//   - When `schemaManaged: true` (production/staging DO with pre-installed
//     schema digest), runtime startup skips DDL bootstrap and avoids redundant
//     store opens; schema installation stays strictly in the operator deploy step.
//   - Any startup failure closes every already-opened store handle cleanly.
import {configureWorldOrganismPolicy} from "#services/world-kernel/src/lived-now-regulation.mjs";
import {configureJourneys} from "#services/world-kernel/src/journeys.mjs";
import {openJourneyStore} from "#services/world-kernel/src/journey-store.mjs";
import {journeyBetween} from "#integrations/geography/google-routes.mjs";
import {DEFAULT_ORGANISM_POLICY} from "#core/src/organism-policy.mjs";
import { createCloudflareInfraDriver } from "#infra/providers/cloudflare";
import { createWorkMarketClient } from "#services/work-market/src/index.mjs";
import { createBankingClient } from "#services/banking/src/index.mjs";
import { createGenesisPresentationDeliveryService } from "#services/thread-presentation/src/index.mjs";
import { CivilRegistryStore } from "#services/world-kernel/src/civil-registry-store.mjs";
import { openEmbodimentStore } from "#services/world-kernel/src/embodiment-store.mjs";
import { GenesisBirthSexEvidence } from "#services/world-kernel/src/genesis-birth-sex-evidence.mjs";
import { createGenesisBirthPublicationService } from "#services/world-kernel/src/genesis-birth-publication-service.mjs";
import { createGenesisBirthWriteApi } from "#services/world-kernel/src/genesis-birth-write-api.mjs";
import { createCanonicalVisualIdentityRepairService } from "#services/world-kernel/src/canonical-visual-identity-repair.mjs";
import { createGenesisCanonicalEmbodimentMaterializer } from "#services/world-kernel/src/genesis-canonical-visual-identity.mjs";
import { GenesisPresentationOutboxStore } from "#services/world-kernel/src/genesis-presentation-outbox-store.mjs";
import { GenesisSexMigrationStore } from "#services/world-kernel/src/genesis-sex-migration-store.mjs";
import { GenesisStore } from "#services/world-kernel/src/genesis-store.mjs";
import { createGenesisThreadInspectionApi } from "#services/world-kernel/src/genesis-thread-inspection-api.mjs";
import { openIdentityStore } from "#services/world-kernel/src/identity-store.mjs";
import { openWorldStore } from "#services/world-kernel/src/persistence.mjs";
import { openLivedNowStore } from "#services/world-kernel/src/lived-now-store.mjs";
import { openLivedExperienceStore } from "#services/world-kernel/src/lived-experience-store.mjs";
import { SymbolicGenomeStore } from "#services/world-kernel/src/symbolic-genome-store.mjs";
import { createThreadGenesisRepairApi } from "#services/world-kernel/src/thread-genesis-repair-api.mjs";
import { createThreadGenesisRepairService } from "#services/world-kernel/src/thread-genesis-repair-service.mjs";
import { createThreadIdentityCommandService } from "#services/world-kernel/src/thread-identity-command-service.mjs";
import { ThreadIdentityUpdateStore } from "#services/world-kernel/src/thread-identity-update-store.mjs";
import { ThreadPhysicalGenomeMigrationStore } from "#services/world-kernel/src/thread-physical-genome-migration-store.mjs";
import { createThreadVisualPublicationProcess } from "#services/world-kernel/src/thread-visual-publication-process.mjs";
import { createThreadVisualPublicationReconciler } from "#services/world-kernel/src/thread-visual-publication-reconciler.mjs";
import { createThreadVisualPublicationRecoveryApi } from "#services/world-kernel/src/thread-visual-publication-recovery-api.mjs";
import { ThreadVisualPublicationWorksetStore } from "#services/world-kernel/src/thread-visual-publication-workset-store.mjs";
import {
  createWorldReconciliationProcess,
  createWorldReconciliationRuntime,
} from "#services/world-kernel/src/world-reconciliation-process.mjs";
import { createCloudflareActivityRecorder } from "#infra/deployments/cloudflare/activity.mjs";
import {
  createCanonicalVisualRootBoundary,
  createThreadPresentationPublisher,
  createThreadPresentationVisualBoundary,
} from "../service-boundaries.mjs";

const WORLD_SCOPE_ID = "world";
const DEFAULT_RECONCILIATION_MS = 5_000;

// ---------------------------------------------------------------------------
// Service Binding Helpers, Telemetry & Repair Disposition
// ---------------------------------------------------------------------------

function nonEmpty(name, value) {
  if (typeof value !== "string" || value.trim() === "") throw new TypeError(`${name} is required`);
  return value;
}

function serviceBinding(env, name) {
  const binding = env?.[name];
  if (!binding || typeof binding.fetch !== "function") {
    throw new TypeError(`world-kernel Cloudflare binding ${name} must provide fetch()`);
  }
  return binding;
}

function bindingFetch(binding) {
  return (input, init) => binding.fetch(input instanceof Request ? input : new Request(input, init));
}

function createPresentationReader(presentationFetch) {
  return Object.freeze({
    async getSnapshot(threadId) {
      const response = await presentationFetch(
        `https://thread-presentation.internal/api/threads/${encodeURIComponent(threadId)}/snapshot`,
        { headers:{ Accept:"application/json" } },
      );
      if (response.status === 404) return null;
      if (!response.ok) throw new Error(`Thread Presentation inspection failed with HTTP ${response.status}`);
      let payload;
      try {
        payload = await response.json();
      } catch (error) {
        throw new Error(`Thread Presentation inspection returned invalid JSON: ${error.message}`);
      }
      return payload?.snapshot ?? null;
    },
  });
}

function reconciliationIntervalMs(env) {
  const value = Number(env?.FIBRE_WORLD_RECONCILIATION_MS ?? DEFAULT_RECONCILIATION_MS);
  if (!Number.isSafeInteger(value) || value < 100 || value > 3_600_000) {
    throw new TypeError("FIBRE_WORLD_RECONCILIATION_MS must be an integer from 100 through 3600000");
  }
  return value;
}

function closeAll(stores) {
  for (const store of stores) {
    try { store?.close?.(); } catch { /* Best-effort store cleanup during runtime teardown. */ }
  }
}

async function publishAdminReconciliationHint(infraDriver, threadId) {
  if (!infraDriver?.realtime || typeof infraDriver.realtime.publish !== "function") return;
  try {
    await infraDriver.realtime.publish("admin", {
      entity:"thread",
      id:threadId,
      aspect:"reconciliation",
    });
  } catch (error) {
    console.warn(JSON.stringify({
      event:"admin-reconciliation-invalidation-failed",
      threadId,
      message:error instanceof Error ? error.message : String(error),
    }));
  }
}

async function recordIdentityProjectionFailure(activityRecorder, { threadId, operationId, error }) {
  if (activityRecorder === null) return;
  try {
    await activityRecorder.record({
      threadId,
      operationId,
      stage:"presentation.identity.project",
      status:"failed",
      attempt:1,
      message:error instanceof Error ? error.message : String(error),
      error:{
        category:"reconciliation",
        code:typeof error?.code === "string" ? error.code : "PRESENTATION_IDENTITY_PROJECTION_FAILED",
        retryable:error?.retryable !== false,
      },
    });
  } catch { /* Best-effort telemetry; projection failure already surfaced. */ }
}

export function repairReconciliationDisposition(result) {
  if (result?.after?.health === "healthy") return "retire";
  const visualAction = Array.isArray(result?.actions)
    ? result.actions.find((entry) => entry?.action === "reconcile_visual_publication") ?? null
    : null;
  if (visualAction !== null && visualAction.result?.complete !== true) return "retry_visual";
  return "none";
}

// ---------------------------------------------------------------------------
// World Durable Object Runtime Composition
// ---------------------------------------------------------------------------

export function createWorldCloudflareRuntime({
  storage,
  env,
  now = () => new Date().toISOString(),
  nowMs = Date.now,
  calibrationModelProvider = null,
  schemaManaged = false,
} = {}) {
  if (!storage || typeof storage !== "object") throw new TypeError("Cloudflare World runtime requires Durable Object storage");
  if (typeof now !== "function") throw new TypeError("Cloudflare World runtime now must be a function");
  if (typeof nowMs !== "function") throw new TypeError("Cloudflare World runtime nowMs must be a function");
  if(calibrationModelProvider!==null&&typeof calibrationModelProvider!=="function"){
    throw new TypeError("calibrationModelProvider must be a function or null");
  }

  configureWorldOrganismPolicy(env?.FIBRE_ORGANISM_POLICY??DEFAULT_ORGANISM_POLICY);
  const privateToken = nonEmpty("FIBRE_PRIVATE_TOKEN", env?.FIBRE_PRIVATE_TOKEN);
  const presentationBinding = serviceBinding(env, "THREAD_PRESENTATION");
  const assetGeneratorBinding = serviceBinding(env, "ASSET_GENERATOR");
  const presentationFetch = bindingFetch(presentationBinding);
  const assetGeneratorFetch = bindingFetch(assetGeneratorBinding);
  const authedServiceFetch = (binding) => (request) => {
    const headers = new Headers(request.headers);
    headers.set("x-fibre-private-token", privateToken);
    return binding.fetch(new Request(request, { headers }));
  };
  const workMarketClient = env?.WORK_MARKET && typeof env.WORK_MARKET.fetch === "function"
    ? createWorkMarketClient({ fetch: authedServiceFetch(env.WORK_MARKET) })
    : null;
  const bankingClient = env?.BANKING && typeof env.BANKING.fetch === "function"
    ? createBankingClient({ fetch: authedServiceFetch(env.BANKING) })
    : null;
  const activityRecorder = createCloudflareActivityRecorder({ env, service: "world-kernel" });

  const infraDriver = createCloudflareInfraDriver({
    stateScopes: { [WORLD_SCOPE_ID]: storage },
    schedulerScopes: { [WORLD_SCOPE_ID]: storage },
    realtimeChannels: env?.ADMIN_LIVE ?? null,
    runtimeSchemaGuard:env?.FIBRE_RUNTIME_SCHEMA_GUARD??null,
  });
  const worldStorage = Object.freeze({
    infraDriver,stateScopeId:WORLD_SCOPE_ID,
    schemaReady:schemaManaged,
  });
  const worldStore = openWorldStore(worldStorage);
  // Journeys (open-world plan, O6): timed by Google Maps Routes once per pair,
  // kept as World facts; without the key World times none, as before.
  const routesKey=typeof env?.GOOGLE_MAPS_ROUTES_API_KEY==="string"&&env.GOOGLE_MAPS_ROUTES_API_KEY.trim()?env.GOOGLE_MAPS_ROUTES_API_KEY.trim():null;
  configureJourneys(routesKey===null?{}:{facts:openJourneyStore(worldStorage),route:(ask)=>journeyBetween({...ask,apiKey:routesKey})});
  // Ensure lived-now & lived-experience frontiers exist before any read-only
  // Observatory or directory opens in unmanaged/test runtimes. When the DO
  // schema is already installed (`schemaManaged === true`), both constructors
  // are pure no-ops and we skip the redundant cold-start open/close pair.
  if (!schemaManaged) {
    try {
      openLivedNowStore(worldStorage).close();
      openLivedExperienceStore(worldStorage).close();
    } catch (error) {
      worldStore.close();
      throw error;
    }
  }
  let identityStore;
  let embodimentStore;
  let genesisStore;
  let symbolicGenomeStore;
  let civilRegistryStore;
  let presentationOutboxStore;
  let visualPublicationWorkset;
  let genesisBirthSexEvidence;
  let genesisSexMigrationStore;
  let threadIdentityUpdateStore;
  let threadPhysicalGenomeMigrationStore;

  try {
    identityStore = openIdentityStore(worldStorage);
    embodimentStore = openEmbodimentStore(worldStorage);
    genesisStore = new GenesisStore(worldStorage);
    symbolicGenomeStore = new SymbolicGenomeStore(worldStorage);
    civilRegistryStore = new CivilRegistryStore(worldStorage);
    presentationOutboxStore = new GenesisPresentationOutboxStore(worldStorage);
    visualPublicationWorkset = new ThreadVisualPublicationWorksetStore(worldStorage);
    genesisBirthSexEvidence = new GenesisBirthSexEvidence(worldStorage);
    genesisSexMigrationStore = new GenesisSexMigrationStore(worldStorage);
    threadIdentityUpdateStore = new ThreadIdentityUpdateStore(worldStorage);
    threadPhysicalGenomeMigrationStore = new ThreadPhysicalGenomeMigrationStore(worldStorage,{calibrationModelProvider});
  } catch (error) {
    closeAll([threadPhysicalGenomeMigrationStore, threadIdentityUpdateStore, genesisSexMigrationStore, genesisBirthSexEvidence, visualPublicationWorkset, presentationOutboxStore, civilRegistryStore, symbolicGenomeStore, genesisStore, embodimentStore, identityStore, worldStore]);
    throw error;
  }

  const presentationPublisher = createThreadPresentationPublisher({
    baseUrl: "https://thread-presentation.internal",
    privateToken,
    fetchImpl: presentationFetch,
  });
  const presentationDelivery = createGenesisPresentationDeliveryService({
    worldReader: worldStore,
    civilRegistry: civilRegistryStore,
    outbox: presentationOutboxStore,
    presentationPublisher,
    activityRecorder,
    now,
  });
  const canonicalRootBoundary = createCanonicalVisualRootBoundary({
    baseUrl: "https://asset-generator.internal",
    privateToken,
    fetchImpl: assetGeneratorFetch,
  });
  const presentationBoundary = createThreadPresentationVisualBoundary({
    baseUrl: "https://thread-presentation.internal",
    privateToken,
    fetchImpl: presentationFetch,
  });
  const canonicalEmbodimentMaterializer = createGenesisCanonicalEmbodimentMaterializer({
    worldStore,
    embodimentStore,
  });
  const visualReconciler = createThreadVisualPublicationReconciler({
    embodimentStore,
    canonicalEmbodimentMaterializer,
    canonicalRootBoundary,
    presentationBoundary,
    activityRecorder,
    now,
  });
  const visualRecoveryApi = createThreadVisualPublicationRecoveryApi({
    reconciler: visualReconciler,
    privateToken,
  });
  const presentationReader = createPresentationReader(presentationFetch);
  const visualIdentityRepairService = createCanonicalVisualIdentityRepairService({
    embodimentStore,
    now,
  });
  const repairService = createThreadGenesisRepairService({
    worldReader:worldStore,
    civilRegistry:civilRegistryStore,
    embodimentReader:embodimentStore,
    presentationReader,
    presentationDelivery,
    visualReconciler,
    genesisSexEvidence:genesisBirthSexEvidence,
    genesisSexMigrator:genesisSexMigrationStore,
    symbolicGenomeMigrator:symbolicGenomeStore,
    physicalGenomeMigrator:threadPhysicalGenomeMigrationStore,
    visualIdentityRepairService,
    genesisAuthority:genesisStore,
    identityUpdater:threadIdentityUpdateStore,
    activityRecorder,
    calibrationModelProvider,
  });
  const identityService = createThreadIdentityCommandService({
    worldReader:worldStore,
    genesisSexEvidence:genesisBirthSexEvidence,
    identityUpdater:threadIdentityUpdateStore,
    activityRecorder,
  });
  const visualPublicationProcess = createThreadVisualPublicationProcess({
    workset: visualPublicationWorkset,
    reconciler: visualReconciler,
    activityRecorder,
    async onResult(entry) {
      if (entry.disposition === "complete") {
        await publishAdminReconciliationHint(infraDriver, entry.threadId);
      }
    },
    async onError(entry, error) {
      console.error(JSON.stringify({
        event: "thread-visual-publication-failed",
        threadId: entry.threadId,
        code: entry.code,
        retryable: entry.retryable,
        errorName: entry.errorName,
        message: entry.message,
        stack: error instanceof Error ? error.stack : null,
      }));
      if (entry.disposition === "dead_letter") {
        await publishAdminReconciliationHint(infraDriver, entry.threadId);
      }
    },
  });
  const reconciliationProcess = createWorldReconciliationProcess({
    presentationDelivery,
    visualPublicationProcess,
    activityRecorder,
    onError(entry, error) {
      console.error(JSON.stringify({ event: "world-reconciliation-failed", ...entry, stack: error instanceof Error ? error.stack ?? null : null }));
    },
  });
  const reconciliationRuntime = createWorldReconciliationRuntime({
    infraDriver,
    storage:worldStorage,
    process: reconciliationProcess,
    intervalMs: reconciliationIntervalMs(env),
    now: nowMs,
  });
  const repairApi = createThreadGenesisRepairApi({
    repairService,
    identityService,
    visualIdentityRepairService,
    privateToken,
    reconciliationWorkset:visualPublicationWorkset,
    activityRecorder,
    async onRepair({ threadId, result }) {
      const disposition = repairReconciliationDisposition(result);
      if (disposition === "retire") {
        if (visualPublicationWorkset.get(threadId)?.state === "pending") {
          visualPublicationWorkset.complete(threadId, { updatedAt:now() });
        }
        return;
      }
      if (disposition === "retry_visual") {
        visualPublicationWorkset.requeue(threadId, { updatedAt:now() });
        if (visualPublicationWorkset.get(threadId)?.state === "pending") {
          await publishAdminReconciliationHint(infraDriver, threadId);
          await reconciliationRuntime.requestWake();
        }
      }
    },
    async onRecover({ threadId }) {
      await publishAdminReconciliationHint(infraDriver, threadId);
      await reconciliationRuntime.requestWake();
    },
    async onVisualIdentityCorrection({ threadId }) {
      await publishAdminReconciliationHint(infraDriver, threadId);
      await reconciliationRuntime.requestWake();
    },
    async onIdentityUpdate({ threadId, result }) {
      try {
        const projected = await presentationDelivery.reconcileThreadPresentationIdentity(threadId);
        return Object.freeze({
          state:"current",
          changed:projected.reconciled === true,
          presentation:projected.presentation ?? null,
        });
      } catch (error) {
        await recordIdentityProjectionFailure(activityRecorder, {
          threadId,
          operationId:result.operationKey,
          error,
        });
        return Object.freeze({
          state:"pending",
          changed:false,
          error:Object.freeze({
            code:typeof error?.code === "string" ? error.code : "PRESENTATION_IDENTITY_PROJECTION_FAILED",
            detail:error instanceof Error ? error.message : String(error),
          }),
        });
      }
    },
  });

  const authoritativeBirthPublisher = createGenesisBirthPublicationService({
    authority: genesisStore,
    worldSpecAuthority: genesisStore,
    genomeAuthority: symbolicGenomeStore,
    activityRecorder,
  });
  const birthPublisher = Object.freeze({
    async publishBirth(bundle, options = {}) {
      const result = await authoritativeBirthPublisher.publishBirth(bundle, options);
      const threadId = result?.thread?.threadId ?? bundle?.manifest?.threadId ?? null;
      if (threadId !== null) visualPublicationWorkset.enqueue(threadId, { updatedAt:now() });
      const wake = await reconciliationRuntime.requestWake();
      console.log(JSON.stringify({
        event: "world-reconciliation-wake-requested",
        threadId,
        scheduledTimeMs: wake.scheduledTimeMs,
        reusedExistingAlarm: wake.existing === true,
      }));
      return result;
    },
  });
  const birthApi = createGenesisBirthWriteApi({ birthPublisher, privateToken });
  const inspectionApi = createGenesisThreadInspectionApi({
    worldReader: worldStore,
    genesisReader: genesisStore,
    genomeReader: symbolicGenomeStore,
    civilRegistry: civilRegistryStore,
    embodimentReader: embodimentStore,
    privateToken,
  });

  let closed = false;
  return Object.freeze({
    infraDriver,
    worldStorage,
    activityRecorder,
    worldStore,
    identityStore,
    embodimentStore,
    genesisStore,
    symbolicGenomeStore,
    civilRegistryStore,
    presentationOutboxStore,
    visualPublicationWorkset,
    genesisBirthSexEvidence,
    genesisSexMigrationStore,
    threadIdentityUpdateStore,
    threadPhysicalGenomeMigrationStore,
    presentationDelivery,
    visualPublicationProcess,
    visualReconciler,
    visualRecoveryApi,
    repairService,
    identityService,
    visualIdentityRepairService,
    repairApi,
    reconciliationProcess,
    reconciliationRuntime,
    birthPublisher,
    birthApi,
    inspectionApi,
    workMarketClient,
    bankingClient,
    async close({ cancelSchedule = false } = {}) {
      if (closed) return;
      closed = true;
      if (cancelSchedule) await reconciliationRuntime.stop();
      closeAll([threadPhysicalGenomeMigrationStore, threadIdentityUpdateStore, genesisSexMigrationStore, genesisBirthSexEvidence, visualPublicationWorkset, presentationOutboxStore, civilRegistryStore, genesisStore, symbolicGenomeStore, embodimentStore, identityStore, worldStore]);
    },
  });
}
