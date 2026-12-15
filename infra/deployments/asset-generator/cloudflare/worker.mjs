// Role in Fibre: Deployment composition (asset-generator / cloudflare) for worker (AssetGenerationWorkflow).
// Wires provider-neutral Fibre services to concrete runtime bindings and secrets.
import { WorkflowEntrypoint } from "cloudflare:workers";
import { NonRetryableError } from "cloudflare:workflows";

import { createCloudflareInfraDriver } from "#infra/providers/cloudflare";
import { withCloudflareQueueBindings } from "#infra/providers/cloudflare/queue";
import { createService } from "#infra/service";
import {
  ASSET_GENERATION_COMPLETION_QUEUE,
  AssetGenerationError,
  assetGenerationProviderFallbackDecision,
  assetGenerationRetryDecision,
  createAssetGenerationCompletion,
  createAssetGenerationControlService,
  createAssetGenerationRuntime,
} from "#services/asset-generator/src/index.mjs";
import { createAssetGenerationControlApi } from "#services/asset-generator/src/http/asset-generation-control-api.mjs";
import { createCloudflareActivityRecorder } from "#infra/deployments/cloudflare-activity.mjs";
import { shouldPublishAssetGenerationCompletion } from "../completion-routing.mjs";
import cloudflareDeploymentYaml from "../../environments/cloudflare.yaml";
import localDeploymentYaml from "../../environments/local.yaml";
import {
  parseDeploymentManifest,
  resolveServiceDeployment,
} from "#infra/deployments/manifest.mjs";
import {
  selectImageIntegration,
  selectImageProviderRoute,
} from "#infra/deployments/integration-selection.mjs";
import {
  clearModelProviderFallback,
  recordModelProviderFallback,
} from "#infra/deployments/model-provider-fallback.mjs";

const FAILURE_OBSERVATION_VERSION = "asset-generation-failure-observation-v0.2";
const WORKFLOW_RETRY_LIMIT = 5;
const HTTP_SERVICE = createService({
  serviceName: "asset-generator",
  health: { role: "workflow-host" },
});

const DEPLOYMENTS = Object.freeze({
  local: parseDeploymentManifest(localDeploymentYaml),
  cloudflare: parseDeploymentManifest(cloudflareDeploymentYaml),
});

function serviceDeployment(env) {
  const environment = env?.FIBRE_DEPLOYMENT_ENV;
  const manifest = DEPLOYMENTS[environment];
  if (!manifest) throw new TypeError(`unsupported asset-generator deployment environment ${String(environment)}`);
  return resolveServiceDeployment(manifest, "asset-generator");
}

function safeFailureDetail(error) {
  const value = error?.safeDetail ?? (error instanceof Error ? error.message : String(error));
  return value.length <= 2000 ? value : `${value.slice(0, 1999)}…`;
}

function generationFailureObservation(error, { attempt, decision }) {
  return {
    failureVersion: FAILURE_OBSERVATION_VERSION,
    phase: error?.phase ?? "unknown",
    category: error?.category ?? "unknown",
    provider: error?.provider ?? "unknown",
    model: error?.model ?? "unknown",
    httpStatus: Number.isSafeInteger(error?.httpStatus) ? error.httpStatus : null,
    providerRequestId: typeof error?.providerRequestId === "string" ? error.providerRequestId : null,
    retryAfterMs: Number.isSafeInteger(error?.retryAfterMs) ? error.retryAfterMs : null,
    providerOperationDurable: error?.providerOperationDurable === true,
    providerOutputDurable: error?.providerOutputDurable === true,
    categoryRetryable: error?.retryable === true,
    retryable: decision.retry,
    retryDecision: decision.reason,
    attempt,
    maxAttempts: decision.maxAttempts,
    detail: safeFailureDetail(error),
  };
}

function workflowRetryDelay({ ctx, error }) {
  return assetGenerationRetryDecision(error, { attempt: ctx.attempt }).delayMs;
}

function imageSelection(deployment, profile) {
  const selected = deployment.integrations[profile];
  if (!selected || selected.kind !== "ai.image") {
    throw new AssetGenerationError(`unsupported asset image provider profile ${String(profile)}`, {
      phase: "validation",
      category: "unsupported_capability",
      safeDetail: `unsupported asset image provider profile ${String(profile)}`,
    });
  }
  return selected;
}

function completionActivityContext(job) {
  const context = job?.context ?? {};
  return Object.freeze({
    requestId: context.requestId ?? null,
    genesisId: context.genesisId ?? null,
    threadId: context.threadId ?? null,
    correlationId: context.correlationId ?? null,
    causationId: job?.jobId ?? null,
  });
}

function imageProviderMode(job) {
  const mode = job?.context?.imageProviderMode ?? "primary";
  if (!["primary", "secondary"].includes(mode)) {
    throw new AssetGenerationError("imageProviderMode must be primary or secondary", {
      phase:"validation",
      category:"invalid_request",
      retryable:false,
      safeDetail:"imageProviderMode must be primary or secondary",
    });
  }
  return mode;
}

function imageRoute(deployment, job) {
  return selectImageProviderRoute(deployment, {
    primaryProfile:job?.providerProfile,
    requiresReferenceObjects:Array.isArray(job?.referenceObjectRefs) && job.referenceObjectRefs.length > 0,
    mode:imageProviderMode(job),
  });
}

function createRuntime(env, deployment, profile) {
  if (!env || typeof env !== "object") throw new TypeError("Cloudflare asset generation env is required");
  if (!env.ASSET_OBJECTS) throw new TypeError("ASSET_OBJECTS binding is required");
  if (!env.ASSET_COMPLETIONS) throw new TypeError("ASSET_COMPLETIONS binding is required");

  const baseInfra = createCloudflareInfraDriver({ objectBucket: env.ASSET_OBJECTS });
  const infra = withCloudflareQueueBindings(baseInfra, {
    [ASSET_GENERATION_COMPLETION_QUEUE]: env.ASSET_COMPLETIONS,
  });
  const provider = selectImageIntegration(imageSelection(deployment, profile), {
    environment: env,
  });
  const activityRecorder = createCloudflareActivityRecorder({ env, service: "asset-generator" });

  return createAssetGenerationRuntime({ infra, provider, activityRecorder });
}

function workflowFailure(error, attempt) {
  const decision = assetGenerationRetryDecision(error, { attempt });
  const observation = generationFailureObservation(error, { attempt, decision });
  console.error(JSON.stringify({ event:"asset_generation_attempt_failed", ...observation }));
  if (!decision.retry) {
    throw new NonRetryableError(JSON.stringify(observation), "AssetGenerationError");
  }
  throw error;
}

async function executeImageRoute({ env, deployment, job, route, attempt }) {
  const selectedRuntime = createRuntime(env, deployment, route.selectedProfile);
  if (route.mode === "secondary") {
    console.log(JSON.stringify({
      event:"asset_generation_secondary_forced",
      jobId:job.jobId,
      providerProfile:route.selectedProfile,
      attempt,
    }));
    try {
      return await selectedRuntime.execute(job, {
        attemptNumber:attempt,
        allowProviderSwitch:true,
      });
    } catch (error) {
      return workflowFailure(error, attempt);
    }
  }

  try {
    const result = await selectedRuntime.execute(job, { attemptNumber:attempt });
    clearModelProviderFallback({ service:"asset-generator", port:"image" });
    return result;
  } catch (error) {
    const fallback = assetGenerationProviderFallbackDecision(error);
    if (fallback.fallback && route.secondaryProfile !== null) {
      const decision = assetGenerationRetryDecision(error, { attempt });
      recordModelProviderFallback({
        service:"asset-generator",
        port:"image",
        primary:route.primaryProfile,
        secondary:route.secondaryProfile,
        errorCode:fallback.reason,
        detail:error instanceof Error ? error.message : String(error),
      });
      console.error(JSON.stringify({
        event:"asset_generation_provider_fallback",
        jobId:job.jobId,
        primaryProfile:route.primaryProfile,
        secondaryProfile:route.secondaryProfile,
        fallbackReason:fallback.reason,
        ...generationFailureObservation(error, { attempt, decision }),
      }));
      try {
        return await createRuntime(env, deployment, route.secondaryProfile).execute(job, {
          attemptNumber:attempt,
          allowProviderSwitch:true,
        });
      } catch (secondaryError) {
        return workflowFailure(secondaryError, attempt);
      }
    }
    return workflowFailure(error, attempt);
  }
}

function createControlApi(env) {
  if (!env?.ASSET_OBJECTS) throw new TypeError("ASSET_OBJECTS binding is required");
  if (!env?.ASSET_GENERATION) throw new TypeError("ASSET_GENERATION binding is required");
  const deployment = serviceDeployment(env);
  const infra = createCloudflareInfraDriver({
    objectBucket: env.ASSET_OBJECTS,
    workflowBindings: { asset_generation_v1: env.ASSET_GENERATION },
  });
  const controlService = createAssetGenerationControlService({
    infra,
  });
  return createAssetGenerationControlApi({
    privateToken: env.FIBRE_PRIVATE_TOKEN,
    controlService,
  });
}

export class AssetGenerationWorkflow extends WorkflowEntrypoint {
  async run(event, step) {
    const job = event.payload;
    const deployment = serviceDeployment(this.env);
    const route = imageRoute(deployment, job);
    const runtime = createRuntime(this.env, deployment, route.selectedProfile);
    let generated;
    try {
      generated = await step.do(
        "generate provenanced asset",
        {
          timeout: "10 minutes",
          retries: {
            limit: WORKFLOW_RETRY_LIMIT,
            delay: workflowRetryDelay,
          },
        },
        async (ctx) => executeImageRoute({
          env:this.env,
          deployment,
          job,
          route,
          attempt:ctx.attempt,
        }),
      );
    } catch (error) {
      if (shouldPublishAssetGenerationCompletion(job)) {
        await step.do(
          "signal terminal asset generation",
          {
            retries: {
              limit: WORKFLOW_RETRY_LIMIT,
              delay: "2 seconds",
              backoff: "exponential",
            },
          },
          () => runtime.settleFailure(job, error),
        );
      }
      throw error;
    }

    if (shouldPublishAssetGenerationCompletion(job)) {
      const completion = createAssetGenerationCompletion({
        jobId: generated.receipt.jobId,
        receiptObjectRef: generated.receiptObjectRef,
        receiptDigest: generated.receiptDigest,
      });

      await step.do(
        "signal asset generation completion",
        {
          retries: {
            limit: WORKFLOW_RETRY_LIMIT,
            delay: workflowRetryDelay,
          },
        },
        async (ctx) => {
          try {
            await runtime.publishCompletion(completion, {
              activityContext: completionActivityContext(job),
            });
            return completion;
          } catch (error) {
            const decision = assetGenerationRetryDecision(error, {
              attempt: ctx.attempt,
              providerOutputDurable: true,
            });
            if (!decision.retry) {
              throw new NonRetryableError(
                JSON.stringify(generationFailureObservation(error, { attempt: ctx.attempt, decision })),
                "AssetGenerationError",
              );
            }
            throw error;
          }
        },
      );
    }

    return generated;
  }
}

export default {
  fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === "/internal/generation/reconcile") {
      return createControlApi(env).fetch(request);
    }
    if(request.method==="GET"&&url.pathname==="/healthz"){
      return Promise.resolve(HTTP_SERVICE.fetch(request)).then(async response=>Response.json({
        ...await response.json(),
        deploymentGitSha:env.FIBRE_DEPLOYMENT_GIT_SHA??null,
      },{status:response.status}));
    }
    return HTTP_SERVICE.fetch(request);
  },
};
