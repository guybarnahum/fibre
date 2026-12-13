// Role in Fibre: Birth Center authority module for genesis development service (createGenesisDevelopmentService).
// Runs provider-facing Thread birth, parentage, and Genesis childhood generation.
import {
  GENESIS_HISTORICAL_REALIZATION_RESPONSE_SCHEMA,
  GENESIS_LIFE_PASS_A_FORM_REPAIR_PROMPT,
  GENESIS_LIFE_PASS_A_PROMPT,
  GENESIS_LIFE_PASS_B_COGNITION_PROMPT,
  GENESIS_PASS_B_RESPONSE_SCHEMA,
  GENESIS_PASS_C_INITIAL_PROMPT,
  GENESIS_PASS_C_INITIAL_RESPONSE_SCHEMA,
  GENESIS_PASS_C_REINTERPRETATION_RUNTIME_PROMPT,
  GENESIS_PASS_C_REINTERPRETATION_RESPONSE_SCHEMA,
  GENESIS_RICH_PASS_A_REPAIR_RESPONSE_SCHEMA,
  canonicalJson,
  sha256,
} from "./genesis-development-contracts.mjs";

import { generateGenesisLifeCandidate } from "./genesis-life-development.mjs";
import {
  buildGenesisDevelopmentPlan,
  hydrateGenesisDevelopmentPlan,
  serializeGenesisDevelopmentPlan,
} from "./genesis-development-plan.mjs";
import {
  buildGenesisAdmissionPackage,
  buildGenesisPublicationCognition,
} from "./genesis-publication.mjs";

export const GENESIS_DEVELOPMENT_SERVICE_VERSION = "fibre-genesis-development-service-v3";

function digest(value) {
  return `sha256:${sha256(canonicalJson(value))}`;
}

function terminalCompileValidationError(error) {
  const message = error instanceof Error ? error.message : String(error);
  const classified = new Error(message, error instanceof Error ? { cause:error } : undefined);
  classified.code = "GENESIS_COMPILE_VALIDATION_ERROR";
  classified.retryable = false;
  classified.activityCategory = "validation";
  return classified;
}

function assertRuntime(runtime) {
  if (!runtime || typeof runtime !== "object" || typeof runtime.durableAdapter !== "function" || typeof runtime.submitBirth !== "function") {
    throw new TypeError("Genesis development service requires a Birth Center runtime");
  }
  if (!runtime.provisionalBirthStore || typeof runtime.provisionalBirthStore.get !== "function") {
    throw new TypeError("Genesis development service requires Birth Center provisional birth lookup");
  }
  if (
    !runtime.developmentRequestStore ||
    typeof runtime.developmentRequestStore.reserve !== "function" ||
    typeof runtime.developmentRequestStore.saveAdmission !== "function" ||
    typeof runtime.developmentRequestStore.markSubmitted !== "function" ||
    typeof runtime.developmentRequestStore.recordFailure !== "function"
  ) {
    throw new TypeError("Genesis development service requires durable development request reservation");
  }
  return runtime;
}

function assertAdapter(name, adapter) {
  if (!adapter || typeof adapter !== "object" || typeof adapter.invoke !== "function") {
    throw new TypeError(`${name} must expose invoke()`);
  }
  return adapter;
}

function optionalActivityRecorder(value) {
  if (value === null) return null;
  if (!value || typeof value.record !== "function" || typeof value.runStage !== "function") {
    throw new TypeError("Genesis development activityRecorder must expose record() and runStage()");
  }
  return value;
}

async function bestEffortRecord(activity, record) {
  if (activity === null) return;
  try { await activity.record(record); } catch { /* Best-effort telemetry; never block Genesis development. */ }
}

async function runActivityStage(activity, metadata, operation) {
  if (activity === null) return operation(Object.freeze({ operationId:null }));
  return activity.runStage(metadata, operation);
}

function activityContext(plan) {
  return Object.freeze({
    requestId: plan.requestId,
    genesisId: plan.genesisId,
    threadId: plan.threadId,
  });
}

function cognitionStage(clientRequestId) {
  if (typeof clientRequestId !== "string") return "birth.genesis.cognition_call";
  if (clientRequestId.includes(":pass-a:")) {
    return clientRequestId.includes("repair")
      ? "birth.genesis.history.repair_call"
      : "birth.genesis.history.cognition_call";
  }
  if (clientRequestId.includes(":pass-b:")) return "birth.genesis.memory_selection.cognition_call";
  if (clientRequestId.includes(":pass-c:initial-")) return "birth.genesis.meaning_formation.cognition_call";
  if (clientRequestId.includes(":pass-c:reinterpret:")) return "birth.genesis.meaning_reinterpretation.cognition_call";
  return "birth.genesis.cognition_call";
}

function cognitionEvidence(stage, args) {
  if (stage !== "birth.genesis.history.repair_call") return Object.freeze({});
  const evidence = {};
  const failedGate = args?.input?.failedGate;
  if (typeof failedGate === "string" && failedGate.trim() !== "") evidence.failedGate = failedGate.trim();
  const repairOrdinal = args?.input?.repairOrdinal;
  if (Number.isSafeInteger(repairOrdinal) && repairOrdinal > 0) evidence.repairOrdinal = String(repairOrdinal);
  return Object.freeze(evidence);
}

function providerRequestId(result) {
  const value = result?.provenance?.providerRequestId;
  return typeof value === "string" && value.trim() !== "" ? value : null;
}

function resolvedContext(context) {
  return typeof context === "function" ? context() : context;
}

function instrumentDurableCognitionAdapter({
  baseAdapter,
  birthRuntime,
  activity,
  context,
  generationOrdinal=0,
}) {
  const observations = new Map();
  const durable = birthRuntime.durableAdapter(baseAdapter, {
    observer(event) {
      if (typeof event?.clientRequestId === "string") observations.set(event.clientRequestId, event.type);
    },
  });
  return Object.freeze({
    provider: durable.provider,
    modelId: durable.modelId,
    configuration: structuredClone(durable.configuration),
    async invoke(args) {
      const invocationContext = resolvedContext(context);
      const stage = cognitionStage(args?.clientRequestId);
      const request= generationOrdinal===0?args:{
        ...args,clientRequestId:args.clientRequestId+":generation-"+generationOrdinal,
      };
      const result = await runActivityStage(activity, {
        ...invocationContext,
        stage,
        attempt: generationOrdinal+1,
        evidence: cognitionEvidence(stage, args),
      }, async () => durable.invoke(request));
      const observation = observations.get(request.clientRequestId);
      const replay = observation === "durable_model_replay";
      const requestId = providerRequestId(result);
      await bestEffortRecord(activity, {
        ...invocationContext,
        stage: replay ? `${stage}.durable_replay` : `${stage}.provider_commit`,
        status: "succeeded",
        attempt: 1,
        message: replay ? "Reused durable model result" : "Committed durable provider result",
        evidence: requestId === null ? {} : { providerRequestId: requestId },
      });
      return result;
    },
  });
}

function currentCognition({ creativeAdapter, repairAdapter }) {
  return buildGenesisPublicationCognition({
    creativeAdapter,
    repairAdapter,
    passAPromptMaterial: GENESIS_LIFE_PASS_A_PROMPT,
    passASchemaMaterial: GENESIS_HISTORICAL_REALIZATION_RESPONSE_SCHEMA,
    passBPromptMaterial: GENESIS_LIFE_PASS_B_COGNITION_PROMPT,
    passBSchemaMaterial: GENESIS_PASS_B_RESPONSE_SCHEMA,
    passCPromptMaterial: {
      initial: GENESIS_PASS_C_INITIAL_PROMPT,
      reinterpretation: GENESIS_PASS_C_REINTERPRETATION_RUNTIME_PROMPT,
    },
    passCSchemaMaterial: {
      initial: GENESIS_PASS_C_INITIAL_RESPONSE_SCHEMA,
      reinterpretation: GENESIS_PASS_C_REINTERPRETATION_RESPONSE_SCHEMA,
    },
    repairPromptMaterial: GENESIS_LIFE_PASS_A_FORM_REPAIR_PROMPT,
    repairSchemaMaterial: GENESIS_RICH_PASS_A_REPAIR_RESPONSE_SCHEMA,
  });
}

function replayResult(reservation, provisional) {
  if (reservation.status !== "submitted" || reservation.submissionResult === null) return null;
  if (provisional === null) {
    throw new Error(`submitted Genesis development ${reservation.requestId} has no provisional Birth record`);
  }
  return Object.freeze({
    ...structuredClone(reservation.submissionResult),
    status: provisional.status,
    idempotent: true,
    generated: false,
  });
}

export function createGenesisDevelopmentService({
  runtime,
  creativeAdapter,
  repairAdapter = creativeAdapter,
  activityRecorder = null,
  now = () => new Date().toISOString(),
  randomIntFn,
} = {}) {
  const birthRuntime = assertRuntime(runtime);
  const creativeBase = assertAdapter("Genesis creative adapter", creativeAdapter);
  const repairBase = assertAdapter("Genesis repair adapter", repairAdapter);
  const activity = optionalActivityRecorder(activityRecorder);
  if (typeof now !== "function") throw new TypeError("Genesis development service now must be a function");

  return Object.freeze({
    serviceVersion: GENESIS_DEVELOPMENT_SERVICE_VERSION,

    async develop(developmentRequest,{generationOrdinal=0}={}) {
      if(!Number.isSafeInteger(generationOrdinal)||generationOrdinal<0||generationOrdinal>1)
        throw new TypeError("Development generation ordinal must be 0 or 1");
      const builtPlan = buildGenesisDevelopmentPlan(developmentRequest);
      const context = activityContext(builtPlan);
      await bestEffortRecord(activity, {
        ...context,
        stage: "birth.request.plan",
        status: "succeeded",
        attempt: 1,
      });

      const serializedPlan = serializeGenesisDevelopmentPlan(builtPlan);
      const planDigest = digest(serializedPlan);
      const reservation = await runActivityStage(activity, {
        ...context,
        stage: "birth.request.persist",
        attempt: 1,
        evidence: { digest: planDigest },
      }, async () => birthRuntime.developmentRequestStore.reserve({
        requestId: builtPlan.requestId,
        requestDigest: builtPlan.requestDigest,
        plan: serializedPlan,
      }));
      if (reservation.planDigest !== planDigest) {
        throw new Error(`durable Genesis development plan digest drift for ${builtPlan.requestId}`);
      }
      const plan = hydrateGenesisDevelopmentPlan(reservation.plan);
      const existingProvisional = birthRuntime.provisionalBirthStore.get(plan.genesisId);
      const replay = replayResult(reservation, existingProvisional);
      if (replay !== null) {
        await bestEffortRecord(activity, {
          ...context,
          stage: "birth.request.resume",
          status: "succeeded",
          attempt: 1,
          message: "Reused submitted Genesis development",
        });
        return replay;
      }

      let admission = reservation.admission;
      if (admission === null) {
        try {
          const candidate = await runActivityStage(activity, {
            ...context,
            stage: "birth.genesis.start",
            attempt: 1,
          }, async ({ operationId: genesisOperationId }) => {
            let cognitionParentOperationId = genesisOperationId;
            const cognitionContext = () => cognitionParentOperationId === null
              ? context
              : Object.freeze({ ...context, parentOperationId:cognitionParentOperationId });
            const creative = instrumentDurableCognitionAdapter({
              baseAdapter: creativeBase,
              birthRuntime,
              activity,
              context: cognitionContext,
              generationOrdinal,
            });
            const repair = instrumentDurableCognitionAdapter({
              baseAdapter: repairBase,
              birthRuntime,
              activity,
              context: cognitionContext,
              generationOrdinal,
            });
            const phaseContext = genesisOperationId === null
              ? context
              : Object.freeze({ ...context, parentOperationId:genesisOperationId });
            const runPhase = (stage, operation) => runActivityStage(activity, {
              ...phaseContext,
              stage,
              attempt: 1,
            }, async ({ operationId: phaseOperationId }) => {
              const priorParent = cognitionParentOperationId;
              cognitionParentOperationId = phaseOperationId ?? genesisOperationId;
              try { return await operation(); }
              finally { cognitionParentOperationId = priorParent; }
            });
            return generateGenesisLifeCandidate({
              slotPlan: plan,
              adapter: creative,
              repairAdapter: repair,
              attemptStartedAt: reservation.createdAt,
              runPhase,
            });
          });
          admission = await runActivityStage(activity, {
            ...context,
            stage: "birth.genesis.compile",
            attempt: 1,
            evidence: { digest: planDigest },
          }, async () => {
            const publicationAt = now();
            let compiled;
            try {
              compiled = {
                ...buildGenesisAdmissionPackage({
                  candidate,
                  slotPlan: plan,
                  cognition: currentCognition({ creativeAdapter: creativeBase, repairAdapter: repairBase }),
                  publicationAt,
                  randomIntFn,
                }),
                developmentPlanDigest: planDigest,
              };
            } catch (error) {
              if (!(error instanceof TypeError)) throw error;
              throw terminalCompileValidationError(error);
            }
            compiled = birthRuntime.developmentRequestStore.saveAdmission(plan.requestId, compiled).admission;
            return compiled;
          });
        } catch (error) {
          birthRuntime.developmentRequestStore.recordFailure(plan.requestId, error);
          throw error;
        }
      } else {
        await bestEffortRecord(activity, {
          ...context,
          stage: "birth.genesis.compile",
          status: "succeeded",
          attempt: 1,
          message: "Reused durable Genesis admission package",
          evidence: { digest: planDigest },
        });
      }

      const accepted = await runActivityStage(activity, {
        ...context,
        stage: "birth.publish.prepare",
        attempt: 1,
        evidence: { fibreIdentityNumber: admission.civilRegistration.fibreIdentityNumber },
      }, async () => birthRuntime.submitBirth(admission, { activityContext: context }));
      const result = Object.freeze({
        serviceVersion: GENESIS_DEVELOPMENT_SERVICE_VERSION,
        requestId: plan.requestId,
        requestDigest: plan.requestDigest,
        developmentPlanDigest: planDigest,
        genesisId: plan.genesisId,
        threadId: plan.threadId,
        fibreIdentityNumber: admission.civilRegistration.fibreIdentityNumber,
        status: accepted.status,
        idempotent: accepted.idempotent === true,
        generated: reservation.admission === null,
      });
      await runActivityStage(activity, {
        ...context,
        stage: "birth.publish.queued",
        attempt: 1,
        evidence: { fibreIdentityNumber: result.fibreIdentityNumber },
      }, async () => birthRuntime.developmentRequestStore.markSubmitted(plan.requestId, result));
      return result;
    },
  });
}
