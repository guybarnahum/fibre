// Role in Fibre: Deployment composition (birth-center / cloudflare) for worker (FibreBirthCenterDurableObject).
// Wires provider-neutral Fibre services to concrete runtime bindings and secrets.
import { DurableObject } from "cloudflare:workers";

import { createCloudflareInfraDriver } from "#infra/providers/cloudflare";
import { privateTokenAuthorized } from "#infra/service";
import { migrateBirthState } from "#services/birth-center/src/birth-state-migrations.mjs";
import {rehearseStoredBirth,snapshotStoredBirthMaterial} from "#services/birth-center/src/birth-preflight.mjs";
import {probeBirthModelSchemas} from "./birth-schema-probe.mjs";
import {BIRTH_RESPONSE_SCHEMAS} from "#services/birth-center/src/model-response-schemas.mjs";
import { modelProviderChecks, withModelProviders } from "#infra/deployments/routing/model-provider-health.mjs";
import { createCloudflareDurableObjectServiceRouter } from "#infra/deployments/cloudflare/do-service-router.mjs";
import {
  createLiveOverrideCache,
  effectiveServiceIntegrations,
  liveOverrideReaderFromEnv,
  liveRoutedReasoningIntegration,
} from "#infra/deployments/routing/live-overrides.mjs";
import { CLOUDFLARE_DEPLOYMENT_MANIFEST } from "#infra/deployments/environments/bundled.mjs";
import { setDefaultEnvironmentHosts } from "#infra/deployments/routing/environment-hosts.mjs";
import { createBirthCenterCloudflareRuntime, publishQueuedBirths } from "./runtime.mjs";

setDefaultEnvironmentHosts(CLOUDFLARE_DEPLOYMENT_MANIFEST.hosts);

const BIRTH_SCOPE_ID = "birth";

function authoringTransform(maxOutputTokens) {
  return (entry) => Object.freeze({
    ...entry,
    config: Object.freeze({
      ...entry.config,
      maxOutputTokens,
      timeoutMs: 180_000,
      retryLimit: 0,
      ...(entry.provider === "openai"
        ? { reasoningEffort: "low", temperature: null, topP: null }
        : {}),
    }),
  });
}

function withDeferredLatency(adapter) {
  return Object.freeze({
    ...adapter,
    invoke(request) {
      return adapter.invoke({ ...request, latency: request?.latency ?? "minutes" });
    },
  });
}

function createReasoningAdapters(env, liveOverrides) {
  const routed = (port, transformIntegration = null) => withDeferredLatency(liveRoutedReasoningIntegration({
    manifest: CLOUDFLARE_DEPLOYMENT_MANIFEST,
    serviceId: "birth-center",
    port,
    cache: liveOverrides,
    lazy: true,
    environment: env,
    transformIntegration,
  }));
  return Object.freeze({
    creativeAdapter: routed("creative"),
    repairAdapter: routed("repair"),
    worldAuthoringAdapter: routed("creative", authoringTransform(16_000)),
    populationAuthoringAdapter: routed("creative", authoringTransform(32_000)),
  });
}


export class FibreBirthCenterDurableObject extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.runtime = null;
    this.schedulerBootstrapped = false;
    this.liveOverrides = createLiveOverrideCache({ readOverrides: liveOverrideReaderFromEnv(env) });
    this.health = createCloudflareInfraDriver({ stateScopes:{ [BIRTH_SCOPE_ID]:ctx.storage } }).health;
  }

  async effectiveIntegrations() {
    const overrides = await this.liveOverrides.get();
    return effectiveServiceIntegrations({
      manifest: CLOUDFLARE_DEPLOYMENT_MANIFEST,
      serviceId: "birth-center",
      overrideState: overrides,
    }).integrations;
  }

  runtimeForRequest() {
    if (this.runtime === null) {
      this.runtime = createBirthCenterCloudflareRuntime({
        storage: this.ctx.storage,
        env: this.env,
        reasoningAdapters: createReasoningAdapters(this.env, this.liveOverrides),
      });
    }
    return this.runtime;
  }

  ensureSchedulerForStatefulRequest(cloud) {
    if (this.schedulerBootstrapped) return;
    this.schedulerBootstrapped = true;
    this.ctx.waitUntil((async () => {
      try {
        await cloud.runtime.ensureScheduled();
        await cloud.lifecycle?.ensureScheduled();
      } catch (error) {
        console.error(JSON.stringify({
          event:"birth-center-scheduler-bootstrap-failed",
          message:error instanceof Error ? error.message : String(error),
        }));
        this.schedulerBootstrapped = false;
      }
    })());
  }

  async fetch(request) {
    const url = new URL(request.url);
    if (url.pathname === "/internal/migrate") {
      if (request.method !== "POST") {
        return Response.json({ error:{ code:"METHOD_NOT_ALLOWED" } }, { status:405 });
      }
      if (!privateTokenAuthorized(request, this.env.FIBRE_PRIVATE_TOKEN)) {
        return Response.json({ error:{ code:"PRIVATE_TOKEN_REQUIRED" } }, { status:403 });
      }
      const infraDriver = createCloudflareInfraDriver({ stateScopes:{ [BIRTH_SCOPE_ID]:this.ctx.storage } });
      const result = migrateBirthState({ infraDriver, stateScopeId:BIRTH_SCOPE_ID });
      return Response.json({ ok:true, service:"birth-center", migration:result,
        deploymentGitSha:this.env.FIBRE_DEPLOYMENT_GIT_SHA??null });
    }
    if (request.method === "GET"
      && (url.pathname === "/internal/health/state" || url.pathname === "/internal/health/infra")) {
      const storage = await this.health.check();
      // Infrastructure health includes the model providers births think
      // with, as the deployment configures them; the state route does not.
      const health = url.pathname === "/internal/health/infra"
        ? withModelProviders(storage, await modelProviderChecks({ service:"birth-center", environment:this.env,
          integrations:await this.effectiveIntegrations() }))
        : storage;
      return Response.json({
        ok: storage.level === "normal",
        service: "birth-center",
        provider: health.provider,
        stateScopeId: BIRTH_SCOPE_ID,
        stateChecked: true,
        deploymentGitSha:this.env.FIBRE_DEPLOYMENT_GIT_SHA??null,
        capabilities:["state"],
        health,
      }, { status:storage.level === "normal" ? 200 : 503 });
    }
    if(url.pathname==="/internal/births/preflight"){
      if(request.method!=="POST")return Response.json({error:"method_not_allowed"},{status:405});
      if(!privateTokenAuthorized(request,this.env.FIBRE_PRIVATE_TOKEN))
        return Response.json({error:"private_token_required"},{status:403});
      try{
        const body=await request.json();
        if(!body||typeof body!=="object"||Array.isArray(body)||
          Object.keys(body).some(key=>!["place","probeSchemas"].includes(key))||
          typeof body.place!=="string"||body.place.trim()===""||
          (body.probeSchemas!==undefined&&typeof body.probeSchemas!=="boolean"))
          return Response.json({error:"invalid_preflight_input"},{status:400});
        const cloud=this.runtimeForRequest();
        // The provider probe is skipped when the operator's preflight found
        // the schemas unchanged since the provider last accepted them.
        const probed=body.probeSchemas!==false;
        const integrations=probed?await this.effectiveIntegrations():null;
        const schemas=probed?await probeBirthModelSchemas(this.env,{
          creative:integrations.creative,repair:integrations.repair,
        }):BIRTH_RESPONSE_SCHEMAS.length;
        const dryRun=rehearseStoredBirth({store:cloud.lifecycleStore,
          place:body.place});
        return Response.json({ok:true,schemas,probed,place:dryRun.place,
          deploymentGitSha:this.env.FIBRE_DEPLOYMENT_GIT_SHA??null});
      }catch(error){
        return Response.json({ok:false,error:"birth_preflight_failed",
          detail:String(error?.message??error)}, {status:422});
      }
    }
    if(url.pathname==="/internal/births/preflight/material"){
      if(request.method!=="GET")return Response.json({error:"method_not_allowed"},{status:405});
      if(!privateTokenAuthorized(request,this.env.FIBRE_PRIVATE_TOKEN))
        return Response.json({error:"private_token_required"},{status:403});
      try{
        const keys=[...url.searchParams.keys()];
        const requestedPlace=url.searchParams.get("place");
        if(keys.some(key=>key!=="place")||keys.length!==1||!requestedPlace||requestedPlace.trim()==="")
          return Response.json({error:"invalid_preflight_input"},{status:400});
        const cloud=this.runtimeForRequest();
        const material=snapshotStoredBirthMaterial({
          store:cloud.lifecycleStore,place:requestedPlace,
        });
        return Response.json({ok:true,material},
          {headers:{"cache-control":"no-store"}});
      }catch(error){
        return Response.json({error:"preflight_material_unavailable",
          detail:String(error?.message??error)},{status:422});
      }
    }
    const cloud = this.runtimeForRequest();
    // A lifecycle status read is one indexed local row; a cold read must not
    // bootstrap the legacy stale-birth scanner or touch World.
    if(request.method==="GET" && (url.pathname==="/births" ||
      /^\/births\/[A-Za-z0-9][A-Za-z0-9._:-]{0,127}(?:\/place)?$/u.test(url.pathname))){
      const response=await cloud.lifecycleApi?.fetch(request);
      if(response!==null&&response!==undefined)return response;
    }
    if(request.method==="GET" &&
      ["/internal/births/places","/internal/births/stillborn"].includes(url.pathname)){
      const response=await cloud.birthApi?.fetch(request);
      if(response!==null&&response!==undefined)return response;
    }
    this.ensureSchedulerForStatefulRequest(cloud);
    if (cloud.lifecycleApi !== null) {
      const lifecycleResponse=await cloud.lifecycleApi.fetch(request);
      if(lifecycleResponse!==null){
        if(request.method==="POST"&&lifecycleResponse.ok)
          this.ctx.waitUntil(cloud.lifecycle.ensureScheduled());
        return lifecycleResponse;
      }
    }
    if (cloud.birthApi !== null) {
      const birthResponse = await cloud.birthApi.fetch(request);
      if (birthResponse !== null) {
        return birthResponse;
      }
    }
    if (cloud.developmentApi !== null) {
      const developmentResponse = await cloud.developmentApi.fetch(request);
      if (developmentResponse !== null) {
        if (request.method === "POST" && developmentResponse.status === 202) {
          this.ctx.waitUntil(publishQueuedBirths(cloud).catch((error) => {
            console.error(JSON.stringify({
              event:"birth-center-publication-kick-failed",
              message:error instanceof Error ? error.message : String(error),
            }));
          }));
        }
        return developmentResponse;
      }
    }
    const publicationResponse = await cloud.publicationApi.fetch(request);
    if (publicationResponse !== null) return publicationResponse;
    return Response.json({ error: "not_found" }, { status: 404 });
  }

  async alarm(){
    const cloud=this.runtimeForRequest();
    try{
      await cloud.runtime.handleWake();
      await cloud.lifecycle?.handleWake();
    }finally{
      await cloud.lifecycle?.ensureScheduled();
    }
  }
}

export default createCloudflareDurableObjectServiceRouter({
  service: "birth-center",
  bindingName: "BIRTH_STATE",
  stateScopeId: BIRTH_SCOPE_ID,
});