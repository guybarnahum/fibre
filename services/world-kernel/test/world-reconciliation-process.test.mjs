import assert from "node:assert/strict";
import test from "node:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { createLocalInfraDriver } from "#infra/providers/local";
import { createCloudflareInfraDriver } from "#infra/providers/cloudflare";
import { openWorldReconciliationRetryStore } from "../src/world-reconciliation-retry-store.mjs";
import {
  WORLD_RECONCILIATION_SCOPE_ID,
  createWorldReconciliationProcess,
  createWorldReconciliationRuntime,
  worldReconciliationNeedsRetry,
  worldAlarmNeedsRevival,reviveStaleWorldAlarm,
} from "../src/world-reconciliation-process.mjs";

function createRuntimeFixture({
  process,
  now = () => 1_000,
  intervalMs = 100,
  maxRetryMs = 800,
  retryState = memoryRetryState(),
  infraDriver = null,
} = {}) {
  let wake = async () => {};
  const infra = infraDriver ?? createLocalInfraDriver({
    stateScopes: { world: ":memory:" },
    schedulerScopes: {
      world: {
        onWake: () => wake(),
      },
    },
  });
  const runtime = createWorldReconciliationRuntime({
    infraDriver: infra,
    process,
    intervalMs,
    maxRetryMs,
    now,
    retryState,
  });
  wake = () => runtime.handleWake();
  return { infraDriver: infra, runtime };
}

function memoryRetryState(initial = 0) {
  let value = initial;
  return {
    async get() { return value; },
    async set(next) { value = next; },
  };
}

test("World continuity watchdog revives missing or stale alarms without polling healthy life",()=>{
  const at=Date.parse("2026-10-22T04:00:00Z");
  const life="2026-10-22T04:30:00Z";
  assert.equal(worldAlarmNeedsRevival({
    scheduledTimeMs:at+15*60_000,earliestLivedBoundaryAt:life,
  },at),false,"healthy life triggered needless reconciliation");
  assert.equal(worldAlarmNeedsRevival({
    scheduledTimeMs:null,earliestLivedBoundaryAt:life,
  },at),true,"missing World alarm left a Thread stranded");
  assert.equal(worldAlarmNeedsRevival({
    scheduledTimeMs:at-10*60_000,earliestLivedBoundaryAt:life,
  },at),true,"stale World alarm was never revived");
  assert.equal(worldAlarmNeedsRevival({
    scheduledTimeMs:at+90*60_000,earliestLivedBoundaryAt:life,
  },at),true,"World alarm could sleep through an earlier life deadline");
});

test("World reconciliation isolates Genesis delivery from visual publication", async () => {
  const calls = [];
  const errors = [];
  const process = createWorldReconciliationProcess({
    presentationDelivery: {
      async deliverPending() {
        calls.push("presentation");
        throw new Error("presentation unavailable");
      },
    },
    visualPublicationProcess: {
      async runOnce() {
        calls.push("visual");
        return { skipped: false, reason: null, results: [] };
      },
    },
    onError(entry) { errors.push(entry); },
  });
  const result = await process.runOnce();
  assert.deepEqual(calls, ["presentation", "visual"]);
  assert.equal(result.presentation.ok, false);
  assert.equal(result.visualPublication.ok, true);
  assert.equal(errors[0].kind, "genesis_presentation_delivery");
  assert.equal(worldReconciliationNeedsRetry(result), true);
});

test("unrelated due life and Genesis do not suspend World perception",async()=>{
  let social=0,environment=0;
  const process=createWorldReconciliationProcess({
    livedBoundaryProcess:{async runOnce(){
      return {attempted:4,failed:0,hasDue:true,
        nextDueAt:"2026-10-22T18:10:00.000Z"};
    }},
    firstLifeProcess:{async runOnce(){
      return {attempted:1,failed:0,hasDue:true,
        nextDueAt:"2026-10-22T18:20:00.000Z"};
    }},
    socialOpportunityProcess:{async runOnce(){
      social++;return {attempted:0,failed:0};
    }},
    environmentEvolutionProcess:{async runOnce(){
      environment++;return {attempted:0,failed:0};
    }},
  });
  const result=await process.runOnce();
  assert.equal(result.livedBoundary.result.hasDue,true);
  assert.equal(result.firstLife.result.hasDue,true);
  assert.equal(social,1,"unrelated life paused social decisions");
  assert.equal(environment,1,"first-life backlog paused shared World perception");
});

test("World reconciliation scheduler emits no Activity for an idle sweep", async () => {
  const activityCalls = [];
  const process = createWorldReconciliationProcess({
    presentationDelivery: {
      async deliverPending() {
        return { attempted: 0, delivered: 0, failed: 0, results: [] };
      },
    },
    visualPublicationProcess: {
      async runOnce() {
        return { skipped: false, reason: null, results: [] };
      },
    },
    activityRecorder: {
      async record(record) { activityCalls.push(["record", record]); },
      async runStage(metadata, operation) {
        activityCalls.push(["runStage", metadata]);
        return operation();
      },
    },
  });

  const result = await process.runOnce();
  assert.equal(result.presentation.ok, true);
  assert.equal(result.visualPublication.ok, true);
  assert.equal(worldReconciliationNeedsRetry(result), false);
  assert.deepEqual(activityCalls, []);
});

test("World reconciliation classifier keeps incomplete visual work active", () => {
  assert.equal(worldReconciliationNeedsRetry({
    skipped: false,
    presentation: { enabled: true, ok: true, result: { attempted: 0, delivered: 0, failed: 0 } },
    visualPublication: {
      enabled: true,
      ok: true,
      result: {
        skipped: false,
        results: [{ threadId: "thr_1", ok: true, reconciliation: { complete: false, stage: "official_photo_pending" } }],
      },
    },
  }), true);
});

test("World reconciliation retries retryable visual failures", () => {
  assert.equal(worldReconciliationNeedsRetry({
    skipped: false,
    presentation: { enabled: false, ok: true, result: null },
    visualPublication: {
      enabled: true,
      ok: true,
      result: {
        skipped: false,
        results: [{ threadId: "thr_retry", ok: false, retryable: true, code: "TEMPORARY_VISUAL_FAILURE" }],
      },
    },
  }), true);
});

test("World reconciliation does not reschedule a terminal visual failure", () => {
  assert.equal(worldReconciliationNeedsRetry({
    skipped: false,
    presentation: { enabled: false, ok: true, result: null },
    visualPublication: {
      enabled: true,
      ok: true,
      result: {
        skipped: false,
        results: [{ threadId: "thr_terminal", ok: false, retryable: false, code: "INVALID_BIRTH_MISSING_CANONICAL_VISUAL_IDENTITY" }],
      },
    },
  }), false);
});

test("World reconciliation requestWake schedules immediate work without periodic bootstrap", async () => {
  const process = createWorldReconciliationProcess();
  const { infraDriver, runtime } = createRuntimeFixture({ process });
  try {
    assert.equal(runtime.scopeId, WORLD_RECONCILIATION_SCOPE_ID);

    assert.deepEqual(await runtime.ensureScheduled(), {
      scopeId: "world",
      scheduledTimeMs: null,
      existing: false,
      quiescent: true,
    });
    await runtime.requestWake();
    assert.equal(await infraDriver.scheduler.get("world"), 1_000);
  } finally {
    await runtime.stop();
  }
});

test("delayed World wake keeps the earliest consolidation deadline", async () => {
  let clock=10_000;
  const process=createWorldReconciliationProcess();
  const {infraDriver,runtime}=createRuntimeFixture({
    process,
    now:()=>clock,
  });
  try{
    const first=await runtime.requestWakeAfter(30_000);
    assert.equal(first.scheduledTimeMs,40_000,
      "first delayed consolidation wake was not scheduled");

    clock=12_000;
    const later=await runtime.requestWakeAfter(30_000);
    assert.equal(later.scheduledTimeMs,40_000,
      "later experience pushed the consolidation frontier back");
    assert.equal(later.existing,true,
      "later experience should reuse the earlier alarm");

    clock=13_000;
    const urgent=await runtime.requestWakeAfter(5_000);
    assert.equal(urgent.scheduledTimeMs,18_000,
      "earlier authoritative work did not pull reconciliation forward");
    assert.equal(await infraDriver.scheduler.get("world"),18_000);
  }finally{
    await runtime.stop();
  }
});

test("delayed World wake never postpones overdue work", async () => {
  let clock=10_000;
  const process=createWorldReconciliationProcess();
  const {infraDriver,runtime}=createRuntimeFixture({
    process,
    now:()=>clock,
  });
  try{
    await infraDriver.scheduler.schedule("world",9_000);
    const wake=await runtime.requestWakeAfter(30_000);
    assert.equal(wake.scheduledTimeMs,10_000,
      "new consolidation work postponed an already-due World alarm");
    assert.equal(await infraDriver.scheduler.get("world"),10_000);
  }finally{
    await runtime.stop();
  }
});

test("experience consolidation participates in World retry and quiescence", async () => {
  let pending=true;
  let runs=0;
  const process=createWorldReconciliationProcess({
    experienceConsolidationProcess:{
      async runOnce(){
        runs+=1;
        return {
          attempted:pending?1:0,
          completed:pending?1:0,
          failed:0,
          hasPending:pending,
          results:[],
        };
      },
    },
  });
  const {infraDriver,runtime}=createRuntimeFixture({
    process,
    intervalMs:100,
    maxRetryMs:800,
  });
  try{
    await runtime.requestWake();
    const first=await runtime.handleWake();
    assert.equal(runs,1);
    assert.equal(first.experienceConsolidation.enabled,true);
    assert.equal(first.reconciliationPending,true,
      "pending consolidation did not keep World reconciliation alive");
    assert.equal(first.retryDelayMs,100);
    assert.equal(await infraDriver.scheduler.get("world"),1_100);

    pending=false;
    const second=await runtime.handleWake();
    assert.equal(runs,2);
    assert.equal(second.reconciliationPending,false,
      "completed consolidation did not return World to quiescence");
    assert.equal(await infraDriver.scheduler.get("world"),null);
  }finally{
    await runtime.stop();
  }
});

test("failed experience consolidation uses World backoff", async () => {
  const process=createWorldReconciliationProcess({
    experienceConsolidationProcess:{
      async runOnce(){
        return {
          attempted:1,
          completed:0,
          failed:1,
          hasPending:true,
          results:[],
        };
      },
    },
  });
  const {runtime}=createRuntimeFixture({
    process,
    intervalMs:100,
    maxRetryMs:800,
  });
  try{
    await runtime.requestWake();
    const result=await runtime.handleWake();
    assert.equal(result.reconciliationPending,true);
    assert.equal(result.retryDelayMs,100,
      "failed consolidation bypassed World retry backoff");
  }finally{
    await runtime.stop();
  }
});

test("World reconciliation requestWake replaces an overdue alarm", async () => {
  let clock = 5_000;
  const process = createWorldReconciliationProcess();
  const { infraDriver, runtime } = createRuntimeFixture({ process, now: () => clock });
  try {
    await infraDriver.scheduler.schedule("world", 1_000);
    assert.equal(await infraDriver.scheduler.get("world"), 1_000);

    const wake = await runtime.requestWake();
    assert.deepEqual(wake, { scopeId: "world", scheduledTimeMs: 5_000 });
    assert.equal(await infraDriver.scheduler.get("world"), 5_000);
  } finally {
    await runtime.stop();
  }
});

test("World reconciliation converged sweep cancels alarm and becomes quiescent", async () => {
  let runs = 0;
  const process = createWorldReconciliationProcess({
    presentationDelivery: {
      async deliverPending() { runs += 1; return { attempted: 0, delivered: 0, failed: 0, results: [] }; },
    },
    visualPublicationProcess: {
      async runOnce() { return { skipped: false, reason: null, results: [] }; },
    },
  });
  const { infraDriver, runtime } = createRuntimeFixture({ process });
  await runtime.requestWake();
  const result = await runtime.handleWake();
  assert.equal(runs, 1);
  assert.equal(result.reconciliationPending, false);
  assert.equal(result.retryDelayMs, null);
  assert.equal(await infraDriver.scheduler.get("world"), null);
});

test("World reconciliation pending work backs off exponentially and caps retry delay", async () => {
  let clock = 2_000;
  const process = createWorldReconciliationProcess({
    visualPublicationProcess: {
      async runOnce() {
        return {
          skipped: false,
          reason: null,
          results: [{ threadId: "thr_pending", ok: true, reconciliation: { complete: false } }],
        };
      },
    },
  });
  const { infraDriver, runtime } = createRuntimeFixture({
    process,
    now: () => clock,
    intervalMs: 100,
    maxRetryMs: 400,
  });

  try {
    await runtime.requestWake();
    let result = await runtime.handleWake();
    assert.equal(result.retryDelayMs, 100);
    assert.equal(await infraDriver.scheduler.get("world"), 2_100);

    clock = 3_000;
    result = await runtime.handleWake();
    assert.equal(result.retryDelayMs, 200);
    assert.equal(await infraDriver.scheduler.get("world"), 3_200);

    clock = 4_000;
    result = await runtime.handleWake();
    assert.equal(result.retryDelayMs, 400);
    assert.equal(await infraDriver.scheduler.get("world"), 4_400);

    clock = 5_000;
    result = await runtime.handleWake();
    assert.equal(result.retryDelayMs, 400);
    assert.equal(await infraDriver.scheduler.get("world"), 5_400);
  } finally {
    await runtime.stop();
  }
});

test("World reconciliation state retains retry backoff across restart without provider-specific storage", async () => {
  const directory=mkdtempSync(join(tmpdir(),"fibre-world-retry-"));
  const infraDriver=createLocalInfraDriver({
    stateScopes:{world:join(directory,"world.sqlite")},
    schedulerScopes:{world:{onWake:async()=>{}}},
  });
  let clock=2_000;
  const process=createWorldReconciliationProcess({
    visualPublicationProcess:{
      async runOnce(){
        return {skipped:false,reason:null,results:[
          {threadId:"thr_pending",ok:true,reconciliation:{complete:false}},
        ]};
      },
    },
  });
  try {
    const first=createWorldReconciliationRuntime({
      infraDriver,process,now:()=>clock,intervalMs:100,maxRetryMs:800,
    });
    await first.requestWake();
    assert.equal((await first.handleWake()).retryDelayMs,100);

    // Simulate a process reconstruction using the same provider-neutral
    // durable World state, without resetting the operational retry fact.
    clock=3_000;
    const second=createWorldReconciliationRuntime({
      infraDriver,process,now:()=>clock,intervalMs:100,maxRetryMs:800,
    });
    assert.equal((await second.handleWake()).retryDelayMs,200,
      "restart lost durable World retry backoff");
    await second.stop();
    await first.stop();
  } finally {
    rmSync(directory,{recursive:true,force:true});
  }
});

test("new authoritative wake resets World reconciliation backoff", async () => {
  let clock = 10_000;
  const process = createWorldReconciliationProcess({
    visualPublicationProcess: {
      async runOnce() {
        return {
          skipped: false,
          reason: null,
          results: [{ threadId: "thr_pending", ok: true, reconciliation: { complete: false } }],
        };
      },
    },
  });
  const { runtime } = createRuntimeFixture({ process, now: () => clock, intervalMs: 100, maxRetryMs: 800 });
  try {
    await runtime.requestWake();
    await runtime.handleWake();
    clock = 11_000;
    const second = await runtime.handleWake();
    assert.equal(second.retryDelayMs, 200);

    clock = 12_000;
    await runtime.requestWake();
    const afterNewWork = await runtime.handleWake();
    assert.equal(afterNewWork.retryDelayMs, 100);
  } finally {
    await runtime.stop();
  }
});

test("later contact participates in World retry and quiescence", async () => {
  let pending=true;
  let runs=0;
  const process=createWorldReconciliationProcess({
    contactOutreachProcess:{
      async runOnce(){
        runs+=1;
        return {
          attempted:pending?1:0,
          completed:pending?0:0,
          failed:0,
          hasPending:pending,
          results:[],
        };
      },
    },
  });
  const {infraDriver,runtime}=createRuntimeFixture({
    process,
    intervalMs:100,
    maxRetryMs:800,
  });
  try{
    await runtime.requestWake();
    const first=await runtime.handleWake();
    assert.equal(runs,1);
    assert.equal(first.contactOutreach.enabled,true);
    assert.equal(first.reconciliationPending,true,
      "pending later contact did not keep World reconciliation alive");
    assert.equal(await infraDriver.scheduler.get("world"),1_100);

    pending=false;
    const second=await runtime.handleWake();
    assert.equal(runs,2);
    assert.equal(second.reconciliationPending,false,
      "settled later contact did not return World to quiescence");
    assert.equal(await infraDriver.scheduler.get("world"),null);
  }finally{
    await runtime.stop();
  }
});


test("environmental due time survives unrelated World work and settles without polling",async()=>{
  let clock=10_000;
  const dueAt=new Date(40_000).toISOString();
  let pending=true;
  const process=createWorldReconciliationProcess({
    presentationDelivery:{
      async deliverPending(){return {attempted:0,delivered:0,failed:0,results:[]};},
    },
    environmentEvolutionProcess:{
      async runOnce(){
        return {
          attempted:pending?0:1,
          completed:pending?0:1,
          failed:0,
          hasDue:false,
          nextDueAt:pending?dueAt:null,
          results:[],
        };
      },
    },
  });
  const {infraDriver,runtime}=createRuntimeFixture({process,now:()=>clock});
  try{
    await runtime.requestWake();
    const before=await runtime.handleWake();
    assert.equal(before.environmentEvolution.enabled,true,
      "World environmental continuation was not executed");
    assert.equal(await infraDriver.scheduler.get("world"),40_000,
      "unrelated World reconciliation canceled the earned environmental due time");

    clock=40_000;
    pending=false;
    const after=await runtime.handleWake();
    assert.equal(after.reconciliationPending,false,
      "completed environmental continuation left a persistent wake");
    assert.equal(await infraDriver.scheduler.get("world"),null,
      "World did not return to quiescence after one environmental follow-up");
  }finally{
    await runtime.stop();
  }
});

test("environmental noticing reaches delayed consolidation before World becomes quiet",async()=>{
  let queued=false;
  let consolidated=0;
  let environmentRuns=0;
  const process=createWorldReconciliationProcess({
    experienceConsolidationProcess:{
      async runOnce(){
        if(queued){consolidated++;queued=false;}
        return {attempted:consolidated,completed:consolidated,failed:0,hasPending:false};
      },
    },
    environmentEvolutionProcess:{
      async runOnce(){
        environmentRuns++;
        if(environmentRuns===1){
          queued=true;
          return {attempted:1,completed:1,failed:0,noticed:1,hasDue:false,nextDueAt:null};
        }
        return {attempted:0,completed:0,failed:0,noticed:0,hasDue:false,nextDueAt:null};
      },
    },
  });
  const {runtime,infraDriver}=createRuntimeFixture({process});
  try{
    await runtime.requestWake();
    const first=await runtime.handleWake();
    assert.equal(first.reconciliationPending,true,
      "World dropped newly noticed Experience before consolidation");
    const second=await runtime.handleWake();
    assert.equal(consolidated,1,"environmental Experience never reached consolidation");
    assert.equal(second.reconciliationPending,false,
      "World continued polling after subjective consequence settled");
    assert.equal(await infraDriver.scheduler.get("world"),null,
      "settled environmental Experience left an unnecessary alarm");
  }finally{await runtime.stop();}
});

test("an in-flight World sweep preserves new ambient work through both InfraDrivers",async()=>{
  for(const provider of ["local","cloudflare"]){
    let beginSweep;
    let finishSweep;
    const started=new Promise((resolve)=>{beginSweep=resolve;});
    const finish=new Promise((resolve)=>{finishSweep=resolve;});
    let alarm=null;
    const infraDriver=provider==="local"
      ?createLocalInfraDriver({
        schedulerScopes:{world:{onWake(){}}},
      })
      :createCloudflareInfraDriver({
        schedulerScopes:{world:{
          async getAlarm(){return alarm;},
          async setAlarm(value){alarm=value;},
          async deleteAlarm(){alarm=null;},
        }},
      });
    const process=createWorldReconciliationProcess({
      presentationDelivery:{
        async deliverPending(){
          beginSweep();
          await finish;
          return {attempted:0,delivered:0,failed:0,results:[]};
        },
      },
    });
    const runtime=createWorldReconciliationRuntime({
      infraDriver,process,now:()=>1_000,intervalMs:100,maxRetryMs:800,
      // This test isolates scheduler alarm races; state durability has its own proof.
      retryState:memoryRetryState(),
    });
    try{
      await runtime.requestWake();
      // An InfraDriver consumes the due alarm before invoking its wake handler.
      await infraDriver.scheduler.cancel("world");
      const inFlight=runtime.handleWake();
      await started;
      await runtime.requestWakeAfter(60_000);
      finishSweep();
      const settled=await inFlight;
      assert.equal(settled.reconciliationPending,true,
        `${provider}: a prior World sweep erased new ambient work`);
      assert.equal(await infraDriver.scheduler.get("world"),61_000,
        `${provider}: the new wake was cancelled`);
    }finally{
      finishSweep();
      await runtime.stop();
    }
  }
});

test("partial ambient failure reports through World reconciliation's shared error boundary",async()=>{
  const failures=[];
  const process=createWorldReconciliationProcess({
    environmentEvolutionProcess:{
      async runOnce(){
        return {
          attempted:1,failed:1,noticed:0,hasDue:true,nextDueAt:null,
          results:[{situationId:"sit_failure",outcome:"failed",
            message:"environmental decision not admitted"}],
        };
      },
    },
    onError:(entry)=>failures.push(entry),
  });
  const result=await process.runOnce();
  assert.deepEqual(failures.map((failure)=>({
    kind:failure.kind,message:failure.message,
  })),[{
    kind:"world_environment_opportunity",
    message:"environmental decision not admitted",
  }],"an ambient error bypassed the existing reconciliation diagnostics");
  assert.equal(worldReconciliationNeedsRetry(result),true,
    "unsettled ambient work must remain retryable");
});

test("E7.5 World alarm follows the earliest lived boundary and then returns to quiescence",async()=>{
  let clock=10_000;
  let pending=true;
  const dueAt=new Date(30_000).toISOString();
  const process=createWorldReconciliationProcess({
    livedBoundaryProcess:{
      async runOnce(){
        if(pending)return {attempted:0,failed:0,nextDueAt:dueAt,hasDue:false};
        return {attempted:1,failed:0,nextDueAt:null,hasDue:false};
      },
    },
    environmentEvolutionProcess:{
      async runOnce(){
        return {
          attempted:0,failed:0,noticed:0,
          nextDueAt:new Date(60_000).toISOString(),hasDue:false,
        };
      },
    },
  });
  const {runtime,infraDriver}=createRuntimeFixture({process,now:()=>clock});
  try{
    await runtime.requestWake();
    const first=await runtime.handleWake();
    assert.equal(first.livedBoundary.enabled,true);
    assert.equal(await infraDriver.scheduler.get("world"),30_000,
      "World missed the earliest Flight Plan boundary");
    clock=30_000;
    pending=false;
    await runtime.handleWake();
    assert.equal(await infraDriver.scheduler.get("world"),60_000,
      "environmental work was lost when lived advancement completed");
  }finally{
    await runtime.stop();
  }
});

test("a new birth earns first life without a population tick",async()=>{
  let now=1_000;
  const birthDueAt=new Date(2_000).toISOString();
  let created=false;
  const process=createWorldReconciliationProcess({
    firstLifeProcess:{
      async runOnce(){
        if(now<2_000)return {attempted:0,failed:0,nextDueAt:birthDueAt};
        if(!created){
          created=true;
          return {attempted:1,failed:0,nextDueAt:null,
            results:[{threadId:"thr_new_life",outcome:"established"}]};
        }
        return {attempted:0,failed:0,nextDueAt:null};
      },
    },
  });
  const {runtime,infraDriver}=createRuntimeFixture({process,now:()=>now});
  try{
    await runtime.requestWake();
    await runtime.handleWake();
    assert.equal(await infraDriver.scheduler.get("world"),2_000,
      "World lost an earned first-life deadline");
    now=2_000;
    const result=await runtime.handleWake();
    assert.equal(result.firstLife.result.results[0].outcome,"established",
      "World alarm skipped earned first life");
    assert.equal(await infraDriver.scheduler.get("world"),null,
      "completed first life left behind a population tick");
  }finally{await runtime.stop();}
});

test("an absolute Flight Plan wake cannot postpone overdue World work",async()=>{
  const process=createWorldReconciliationProcess();
  const {runtime,infraDriver}=createRuntimeFixture({
    process,now:()=>20_000,
  });
  try{
    await infraDriver.scheduler.schedule("world",19_000);
    const result=await runtime.requestWakeAt(60_000);
    assert.equal(result.scheduledTimeMs,20_000,
      "later Flight Plan boundary postponed earlier World work");
    assert.equal(await infraDriver.scheduler.get("world"),20_000);
  }finally{await runtime.stop();}
});

test("multiple due Flight Plan boundaries progress without exponential error backoff",async()=>{
  let remaining=2;
  const process=createWorldReconciliationProcess({
    livedBoundaryProcess:{
      async runOnce(){
        remaining--;
        return {
          attempted:1,failed:0,hasDue:remaining>0,
          nextDueAt:remaining>0?new Date(1_000).toISOString():null,
        };
      },
    },
  });
  const {infraDriver,runtime}=createRuntimeFixture({process,now:()=>1_000});
  try{
    await runtime.requestWake();
    const first=await runtime.handleWake();
    assert.equal(first.retryDelayMs,null,
      "ordinary Flight Plan backlog triggered exponential failure backoff");
    assert.equal(await infraDriver.scheduler.get("world"),1_000,
      "a second already-due Thread was postponed");
    const second=await runtime.handleWake();
    assert.equal(second.reconciliationPending,false);
    assert.equal(await infraDriver.scheduler.get("world"),null,
      "settled lives kept the World alarm alive");
  }finally{await runtime.stop();}
});

test("schema-ready World reconciliation does not repeat schema work on a cold runtime",async()=>{
  const directory=mkdtempSync(join(tmpdir(),"fibre-world-retry-"));
  try{
    const underlying=createLocalInfraDriver({
      stateScopes:{world:join(directory,"world.sqlite")},
      schedulerScopes:{world:{onWake(){}}},
    });

    const installer=openWorldReconciliationRetryStore({infraDriver:underlying,stateScopeId:"world"});
    await installer.set("world",2);
    installer.close();

    const statements=[];
    const observed={
      ...underlying,
      state:{
        ...underlying.state,
        open(scopeId,options){
          const session=underlying.state.open(scopeId,options);
          return {
            ...session,
            prepare(sql){statements.push(sql);return session.prepare(sql);},
            exec(sql){statements.push(sql);return session.exec(sql);},
          };
        },
      },
    };
    const runtime=createWorldReconciliationRuntime({
      infraDriver:observed,
      storage:{infraDriver:observed,stateScopeId:"world",schemaReady:true},
      process:{async runOnce(){return {skipped:false};}},
      now:()=>1_000,intervalMs:100,maxRetryMs:800,
    });
    try{
      await runtime.requestWake();
      assert.equal(statements.some(sql=>/sqlite_master|CREATE TABLE/iu.test(sql)),false,
        "cold World reconciliation repeated schema inspection or installation");
      assert.equal(statements.some(sql=>/world_reconciliation_retry/iu.test(sql)),true,
        "World reconciliation lost durable retry state");
    }finally{await runtime.stop();}
  }finally{rmSync(directory,{recursive:true,force:true});}
});


test("first request revives stale World alarm without SQL, next minute-bound request does not",async()=>{
  const at=Date.parse("2026-10-26T14:00:00Z");
  const scheduler=createLocalInfraDriver({
    schedulerScopes:{world:{onWake:async()=>{}}},
  }).scheduler;
  try{
    await scheduler.schedule("world",at-10*60_000);
    const first=await reviveStaleWorldAlarm({scheduler,scopeId:"world",at});
    assert.equal(first.revived,true,"expired World alarm was left stranded");
    assert.equal(await scheduler.get("world"),at,"stale wake was not rearmed");
    const second=await reviveStaleWorldAlarm({
      scheduler,scopeId:"world",at:at+20_000,lastCheckedAt:at,
    });
    assert.equal(second.checked,false,"second request repeated stale-alarm probe");
    assert.equal(await scheduler.get("world"),at,"second request changed the wake");
    assert.equal((await reviveStaleWorldAlarm({
      scheduler,scopeId:"world",at:at+30_000,running:true,
    })).checked,false,"running reconciliation repeated the check");
  }finally{await scheduler.cancel("world");}
});

test("unchanged World retry streak writes no SQL rows",async()=>{
  const directory=mkdtempSync(join(tmpdir(),"fibre-retry-noop-"));
  const storage={
    infraDriver:createLocalInfraDriver({stateScopes:{world:join(directory,"world.sqlite")}}),
    stateScopeId:"world",
  };
  const retry=openWorldReconciliationRetryStore(storage);
  try{
    assert.equal(await retry.set("world",0),0,"Initial zero wrote a retry row");
    assert.equal(await retry.set("world",2),1,"Changed retry streak was not persisted");
    assert.equal(await retry.set("world",2),0,"Unchanged retry streak rewrote state");
    assert.equal(await retry.set("world",0),1,"Retry recovery was not persisted");
    assert.equal(await retry.set("world",0),0,"Unchanged zero rewrote state");
    assert.equal(await retry.get("world"),0);
  }finally{retry.close();rmSync(directory,{recursive:true,force:true});}
});

test("World waits for the consolidation deadline instead of retrying early",async()=>{
  const at=Date.parse("2026-10-31T10:00:00.000Z");
  const dueAt="2026-10-31T10:15:00.000Z";
  const process=createWorldReconciliationProcess({
    experienceConsolidationProcess:{
      async runOnce(){
        return {attempted:0,completed:0,failed:0,
          hasPending:false,nextDueAt:dueAt,results:[]};
      },
    },
  });
  const {runtime,infraDriver}=createRuntimeFixture({process,now:()=>at});
  try{
    const result=await runtime.runNow();
    assert.equal(result.reconciliationPending,true);
    assert.equal(result.retryDelayMs,null,"Future reflection was treated as failure");
    assert.equal(await infraDriver.scheduler.get("world"),Date.parse(dueAt),
      "World did not preserve the Thread's due reflection deadline");
  }finally{await runtime.stop();}
});

test("a World whose minds are unavailable backs off to half an hour, yet wakes on time for a life due sooner",async()=>{
  let clock=0;
  let livedNext=null;
  const process=createWorldReconciliationProcess({
    experienceConsolidationProcess:{async runOnce(){return {attempted:1,completed:0,failed:1,hasPending:true,results:[]};}},
    livedBoundaryProcess:{async runOnce(){return {due:0,completed:0,failed:0,nextDueAt:livedNext,results:[]};}},
  });
  const {infraDriver,runtime}=createRuntimeFixture({process,now:()=>clock,intervalMs:5_000,maxRetryMs:30*60_000});
  try{
    await runtime.requestWake();
    let delay=0;
    for(let pass=0;pass<12;pass+=1){clock+=delay;delay=(await runtime.handleWake()).retryDelayMs;}
    assert.equal(delay,30*60_000,"a failing World kept polling every few minutes");
    livedNext=new Date(clock+10*60_000).toISOString();
    await runtime.handleWake();
    assert.equal(await infraDriver.scheduler.get("world"),clock+10*60_000,
      "a Thread's next boundary waited for the failure backoff");
  }finally{await runtime.stop();}
});

// Nov 28: an operator's copy stopped the World, and the wake after it failed
// because stopping had closed the runtime's own retry store. A pause cancels
// only the alarm, so the World wakes again; a stop is the runtime's end.
test("a World paused for an operator wakes again, and only a shutdown stops it for good", async (t) => {
  const directory = mkdtempSync(join(tmpdir(), "fibre-world-pause-"));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const { runtime, infraDriver } = createRuntimeFixture({ process: { runOnce: async () => ({}) }, retryState: null,
    infraDriver: createLocalInfraDriver({ stateScopes: { world: join(directory, "world.sqlite") },
      schedulerScopes: { world: { onWake: async () => {} } } }) });
  await runtime.requestWake();
  assert.equal(await runtime.pause(), true, "a pause left the alarm set");
  assert.equal(await infraDriver.scheduler.get("world"), null);
  await runtime.requestWake();
  assert.notEqual(await infraDriver.scheduler.get("world"), null, "a paused World could not be woken");
  await runtime.stop();
  await assert.rejects(() => runtime.requestWake(), undefined, "a stopped runtime woke as if nothing had ended");
});
