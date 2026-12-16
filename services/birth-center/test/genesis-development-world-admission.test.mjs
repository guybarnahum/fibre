import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import { createActivityRecorder } from "#infra/telemetry";
import { resolveBirthPhysicalInheritance } from "#core/src/human-phenotype/birth-inheritance.mjs";
import { createLocalInfraDriver } from "#infra/providers/local";
import { createLocalActivityTelemetryPort } from "#infra/providers/local/telemetry";
import { GenesisStore } from "#services/world-kernel/src/genesis-store.mjs";
import { SymbolicGenomeStore } from "#services/world-kernel/src/symbolic-genome-store.mjs";
import { openWorldStore } from "#services/world-kernel/src/persistence.mjs";
import { createGenesisBirthPublicationService } from "#services/world-kernel/src/genesis-birth-publication-service.mjs";

import { migrateBirthState } from "../src/birth-state-migrations.mjs";
import { GENESIS_DEVELOPMENT_REQUEST_VERSION } from "../src/genesis-development-plan.mjs";
import { createGenesisDevelopmentService } from "../src/genesis-development-service.mjs";
import { createBirthCenterRuntime } from "../src/runtime.mjs";
import {compactBirthActivity} from "../src/birth-activity.mjs";

function readJson(path) {
  return JSON.parse(readFileSync(new URL(`../../../${path}`, import.meta.url), "utf8"));
}

function developmentRequest() {
  const cohort = readJson("fixtures/genesis/pr39/development-cohort-v1.json");
  const identities = readJson("fixtures/genesis/pr39/subject-identities-v1.json");
  const slot = cohort.slots[0];
  const worldSpec = readJson(slot.worldSpecPath);
  const genome = readJson(slot.genomePath);
  const baseIdentity = identities.slots.find(({ slot: ordinal }) => ordinal === slot.slot);
  const ancestry=[{population:"South Caucasus family",share:1,referencePopulation:"west_asia"}];
  const subjectIdentity={...baseIdentity,physicalGenome:resolveBirthPhysicalInheritance({maternalAncestry:ancestry,paternalAncestry:ancestry,seed:"world-admission-fixture"}).genome};
  return {
    requestVersion: GENESIS_DEVELOPMENT_REQUEST_VERSION,
    requestId: "birth-development-world-admission-001",
    requestedAt: "2026-08-31T23:30:00Z",
    worldSpec,
    subjectIdentity,
    genomeValues: genome.loci.map((locus) => locus.value),
    participants: slot.participants.filter((participant) => !participant.factualRoles.includes("subject")),
    placeAffordances: slot.placeAffordances,
    bornAt: cohort.entry.bornAt,
    chronologyEndsAt: cohort.entry.chronologyEndsAt,
    timeZone: slot.timeZone,
  };
}

function deterministicCognition(counter) {
  return Object.freeze({
    provider: "fixture",
    modelId: "deterministic-genesis-cognition-v1",
    configuration: Object.freeze({ transport: "fixture", temperature: 0 }),
    async invoke(request) {
      counter.calls += 1;
      if (request.clientRequestId.includes("form-repair")) {
        counter.repairs += 1;
        return {
          output: {
            observableAction: "The subject picked up a dropped notebook, compared its label with the items on the table, returned it to the stack, and moved the loose papers into a folder.",
          },
          provenance: {
            provider: "fixture",
            modelId: "deterministic-genesis-cognition-v1",
            providerRequestId: `fixture-repair-${counter.repairs}`,
          },
        };
      }
      if (request.clientRequestId.includes(":pass-a:")) {
        counter.passA += 1;
        return {
          output: {
            observableAction: counter.passA === 1
              ? "The subject learned that a dropped notebook belonged with the other materials on the table."
              : "The subject picked up a dropped notebook, compared its label with the items on the table, returned it to the stack, and moved the loose papers into a folder.",
            additionalParticipantRefs: [],
            additionalIntroductions: [],
            intellectualEncounter: null,
          },
          provenance: {
            provider: "fixture",
            modelId: "deterministic-genesis-cognition-v1",
            providerRequestId: `fixture-pass-a-${counter.passA}`,
          },
        };
      }
      if (request.clientRequestId.includes(":pass-b:")) {
        counter.passB += 1;
        return {
          output: {
            outcome: "not_remembered",
            episodeRefs: [],
            rememberedContent: null,
            uncertainty: [],
          },
          provenance: {
            provider: "fixture",
            modelId: "deterministic-genesis-cognition-v1",
            providerRequestId: `fixture-pass-b-${counter.passB}`,
          },
        };
      }
      throw new Error(`unexpected deterministic Genesis cognition call ${request.clientRequestId}`);
    },
  });
}

function localStorage(databasePath, scopeId) {
  const infraDriver = createLocalInfraDriver({
    stateScopes: { [scopeId]: databasePath },
    schedulerScopes: { [scopeId]: { onWake: () => {} } },
  });
  return Object.freeze({ infraDriver, stateScopeId: scopeId });
}

function activityRecorders() {
  const telemetry = createLocalActivityTelemetryPort();
  let sequence = 0;
  function recorder(service) {
    return createActivityRecorder({
      telemetry,
      environment: "test",
      service,
      now: () => `2026-09-01T00:00:00.${String(++sequence).padStart(3, "0")}Z`,
      activityIdFactory: () => `act_local_genesis_${String(++sequence).padStart(4, "0")}`,
    });
  }
  return Object.freeze({
    telemetry,
    birth: recorder("birth-center"),
    world: recorder("world-kernel"),
  });
}

function successfulStages(records) {
  return new Set(records
    .filter((record) => record.status === "succeeded")
    .map((record) => `${record.service}:${record.stage}`));
}

function successful(records, stage, service = "birth-center") {
  return records.find((record) => record.service === service && record.stage === stage && record.status === "succeeded");
}

test("Birth Center develops a narrow request and World atomically admits the resulting canonical Thread", async (t) => {
  const root = mkdtempSync(join(tmpdir(), "fibre-genesis-development-world-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const birthStorage = localStorage(join(root, "birth.sqlite"), "birth");
  migrateBirthState(birthStorage);
  const worldStorage = localStorage(join(root, "world.sqlite"), "world");
  const activity = activityRecorders();
  const costRecords=[];
  const compact=compactBirthActivity({record:async entry=>{costRecords.push(entry);return entry;}});
  // Observe the compact production writer during the actual locally admitted
  // Genesis birth, without disturbing the detailed history assertions below.
  const birthActivity={
    record:async entry=>{
      await activity.birth.record(entry);
      await compact.record(entry);
    },
    runStage:(meta,fn)=>activity.birth.runStage(meta,context=>
      compact.runStage(meta,()=>fn(context))),
  };

  const genesisStore = new GenesisStore(worldStorage);
  const genomeStore = new SymbolicGenomeStore(worldStorage);
  const worldPublisher = createGenesisBirthPublicationService({
    authority: genesisStore,
    worldSpecAuthority: genesisStore,
    genomeAuthority: genomeStore,
    activityRecorder: activity.world,
  });
  const runtime = createBirthCenterRuntime({
    storage: birthStorage,
    worldPublisher,
    activityRecorder: birthActivity,
    now: () => "2026-08-31T23:31:00Z",
    nowMs: () => 1_788_218_260_000,
  });
  t.after(() => runtime.close());
  t.after(() => genomeStore.close());
  t.after(() => genesisStore.close());

  const counter = { calls: 0, passA: 0, passB: 0, repairs: 0 };
  const adapter = deterministicCognition(counter);
  const service = createGenesisDevelopmentService({
    runtime,
    creativeAdapter: adapter,
    repairAdapter: adapter,
    activityRecorder: birthActivity,
    now: () => "2026-08-31T23:32:00Z",
    randomIntFn: () => 0,
  });

  const first = await service.develop(developmentRequest());
  assert.equal(first.status, "pending");
  assert.equal(first.generated, true);
  assert.equal(counter.passA, 14);
  assert.equal(counter.passB, 6);
  assert.equal(counter.repairs, 1);
  assert.equal(counter.calls, 21);
  assert.equal(runtime.provisionalBirthStore.countPending(), 1);
  assert.equal(runtime.developmentRequestStore.get(developmentRequest().requestId).status, "submitted");

  const reconciliation = await runtime.handleWake();
  assert.deepEqual(reconciliation, { attempted: 1, published: 1 });
  assert.equal(runtime.provisionalBirthStore.countPending(), 0);

  const world = openWorldStore(worldStorage);
  t.after(() => world.close());
  const thread = world.getThread(first.threadId);
  assert.equal(thread.threadId, first.threadId);
  assert.equal(thread.status, "frozen");
  assert.notEqual(thread.identity.name, "Fibre Thread");
  assert.ok(["female", "male"].includes(thread.identity.sex));
  assert.equal(thread.identity.birthCity, "Tbilisi, Georgia");
  const worldEvents = world.listEvents(first.threadId);
  assert.equal(worldEvents.length, 15);
  assert.deepEqual(world.replayThread(first.threadId), thread);

  const inspection = genesisStore.inspectGenesis(first.genesisId);
  assert.equal(inspection.threadPublished, true);
  assert.equal(inspection.manifest.manifest.threadId, first.threadId);
  assert.equal(inspection.worldSpec.record.worldSpecId, developmentRequest().worldSpec.worldSpecId);
  assert.equal(inspection.historicalEnvelopePlan.plan.envelopes.length, 14);
  assert.equal(genomeStore.listThreadGenomes(first.threadId).length, 1);

  const requestActivity = await activity.telemetry.query({ requestId: first.requestId });
  const stages = successfulStages(requestActivity);
  for (const expected of [
    "birth-center:birth.request.plan",
    "birth-center:birth.request.persist",
    "birth-center:birth.genesis.start",
    "birth-center:birth.genesis.history",
    "birth-center:birth.genesis.memory_formation",
    "birth-center:birth.genesis.meaning_reinterpretation",
    "birth-center:birth.genesis.compile",
    "birth-center:birth.publish.prepare",
    "birth-center:birth.publish.queued",
    "birth-center:birth.publish.world",
    "birth-center:birth.publish.world_submit",
    "world-kernel:world.worldspec.admission",
    "world-kernel:world.genome.admission",
    "world-kernel:world.thread.publication",
    "birth-center:birth.publish.world_ack",
    "birth-center:birth.publish.complete",
  ]) {
    assert.equal(stages.has(expected), true, `missing successful activity stage ${expected}`);
  }

  const genesisStart = successful(requestActivity, "birth.genesis.start");
  assert.ok(genesisStart?.operationId, "Genesis life development lacks an operation identity");
  const historyPhase = successful(requestActivity, "birth.genesis.history");
  const memoryPhase = successful(requestActivity, "birth.genesis.memory_formation");
  const reinterpretationPhase = successful(requestActivity, "birth.genesis.meaning_reinterpretation");
  for (const phase of [historyPhase, memoryPhase, reinterpretationPhase]) {
    assert.ok(phase?.operationId, "Genesis development phase lacks an operation identity");
    assert.equal(phase.parentOperationId, genesisStart.operationId, "Genesis phase escaped life development");
  }

  const cognitionCalls = requestActivity.filter((record) => (
    record.service === "birth-center"
    && record.status === "succeeded"
    && record.stage.endsWith(".cognition_call")
  ));
  const historyCalls = cognitionCalls.filter((record) => record.stage === "birth.genesis.history.cognition_call");
  const memoryCalls = cognitionCalls.filter((record) => record.stage === "birth.genesis.memory_selection.cognition_call");
  assert.equal(cognitionCalls.length, 20);
  assert.equal(historyCalls.length, 14);
  assert.equal(memoryCalls.length, 6);
  assert.equal(historyCalls.every((record) => record.parentOperationId === historyPhase.operationId), true, "Genesis history cognition escaped its phase");
  assert.equal(memoryCalls.every((record) => record.parentOperationId === memoryPhase.operationId), true, "Genesis memory cognition escaped its phase");

  const repair = successful(requestActivity, "birth.genesis.history.repair_call");
  assert.ok(repair, "the deliberately invalid first realization must surface its repair operation");
  assert.equal(repair.parentOperationId, historyPhase.operationId, "Genesis history repair escaped its phase");
  assert.deepEqual(repair.evidence, {
    failedGate: "pass_a_interiority_form",
    repairOrdinal: "1",
  });

  const worldPublication = successful(requestActivity, "birth.publish.world");
  const worldSubmit = successful(requestActivity, "birth.publish.world_submit");
  const publishComplete = successful(requestActivity, "birth.publish.complete");
  assert.ok(worldPublication?.operationId, "World publication lacks an operation identity");
  assert.ok(worldSubmit?.operationId, "World submission lacks an operation identity");
  assert.ok(publishComplete?.operationId, "completed publication lacks an operation identity");
  assert.equal(worldSubmit.parentOperationId, worldPublication.operationId, "World submission escaped World publication");
  assert.equal(publishComplete.parentOperationId, worldPublication.operationId, "publication completion escaped World publication");

  const worldAdmissions = requestActivity.filter((record) => (
    record.service === "world-kernel"
    && record.status === "succeeded"
    && ["world.worldspec.admission", "world.genome.admission", "world.thread.publication"].includes(record.stage)
  ));
  assert.equal(worldAdmissions.length, 3);
  assert.equal(
    worldAdmissions.every((record) => record.parentOperationId === worldSubmit.operationId),
    true,
    "World admission escaped its Birth submission",
  );
  const threadPublication = worldAdmissions.find((record) => record.stage === "world.thread.publication");
  assert.equal(threadPublication?.evidence?.fibreIdentityNumber, first.fibreIdentityNumber);

  const worldAck = successful(requestActivity, "birth.publish.world_ack");
  assert.equal(worldAck?.parentOperationId, worldSubmit.operationId, "World acknowledgement escaped its Birth submission");
  assert.equal(worldAck?.evidence?.eventId, thread.provenance.lastEventId);
  assert.equal(worldEvents.some((event) => event.eventId === worldAck.evidence.eventId), true);
  assert.equal(publishComplete?.evidence?.eventId, thread.provenance.lastEventId);

  const providerCommits = requestActivity.filter((record) => record.stage.endsWith(".provider_commit"));
  assert.equal(providerCommits.length, 21);
  assert.equal(providerCommits.every((record) => typeof record.evidence.providerRequestId === "string"), true);

  // Stage-level D1 writes: the deployed Cloudflare wrapper uses exactly this
  // compaction contract. Eight rows/record is the observed staging multiplier.
  const birthStageRecords=costRecords.filter(entry=>entry.requestId===first.requestId);
  assert.ok(birthStageRecords.length*8<=100,
    "One full locally admitted birth exceeded 100 estimated D1 Activity rows");
  assert.ok(!birthStageRecords.some(entry=>entry.status==="started"
    ||entry.stage?.endsWith(".provider_commit")),
    "Activity still duplicates started/completed model invocations");
  assert.equal(requestActivity.every((record) => record.genesisId === first.genesisId), true);
  assert.equal(requestActivity.every((record) => record.threadId === first.threadId), true);
  assert.deepEqual(
    (await activity.telemetry.query({ threadId: first.threadId })).map((record) => record.activityId),
    requestActivity.map((record) => record.activityId),
  );

  runtime.close();
  const replayCounter = { calls: 0, passA: 0, passB: 0, repairs: 0 };
  const restarted = createBirthCenterRuntime({
    storage: birthStorage,
    worldPublisher,
    activityRecorder: birthActivity,
    now: () => "2026-08-31T23:33:00Z",
    nowMs: () => 1_788_218_380_000,
  });
  const replayService = createGenesisDevelopmentService({
    runtime: restarted,
    creativeAdapter: deterministicCognition(replayCounter),
    activityRecorder: birthActivity,
    now: () => "2026-08-31T23:34:00Z",
    randomIntFn: () => 1,
  });
  const replay = await replayService.develop(developmentRequest());
  assert.equal(replay.status, "published");
  assert.equal(replay.idempotent, true);
  assert.equal(replay.generated, false);
  assert.equal(replay.genesisId, first.genesisId);
  assert.equal(replay.threadId, first.threadId);
  assert.equal(replay.fibreIdentityNumber, first.fibreIdentityNumber);
  assert.equal(replayCounter.calls, 0);
  assert.equal(
    (await activity.telemetry.query({ requestId: first.requestId }))
      .some((record) => record.stage === "birth.request.resume" && record.status === "succeeded"),
    true,
  );
  restarted.close();
});