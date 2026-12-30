import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";

import { openWorldStore } from "../src/persistence.mjs";
import { openThreadLifeRestStore } from "../src/thread-life-rest-store.mjs";
import { openLivedNowStore } from "../src/lived-now-store.mjs";
import { openLivedExperienceStore } from "../src/lived-experience-store.mjs";
import { openAutobiographicalMemoryStore } from "../src/autobiographical-memory-store.mjs";
import { openIdentityStore } from "../src/identity-store.mjs";
import { viewsOf } from "../src/decision-voices.mjs";
import { SymbolicGenomeStore } from "../src/symbolic-genome-store.mjs";
import { buildDeNovoSymbolicGenome } from "../src/symbolic-genome-domain.mjs";
import {
  AUTOBIOGRAPHICAL_MEMORY_FORMAT_V2,
  AUTOBIOGRAPHICAL_MEMORY_POLICY,
  autobiographicalMeaningPartId,
  autobiographicalMemoryId,
} from "../src/autobiographical-memory-domain.mjs";
import {
  createThreadReGenesisApi,
  executeThreadReGenesis,
} from "../src/thread-re-genesis.mjs";
import { retractThreadForPilotReGenesis } from "../src/thread-re-genesis-retraction.mjs";
import { installedWorldStateStorage } from "./support/world-state-storage-fixture.mjs";
import { SYNTHETIC_THREAD_ROSTER } from "../../../tools/test-infra/synthetic-threads.mjs";
import { startWorldKernelFromEnvironment } from "../../../infra/deployments/world-kernel/local/server.mjs";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
const MINA = JSON.parse(readFileSync(path.join(REPO_ROOT, "fixtures/threads/mina.thread.json"), "utf8"));

function seedLivedThread(storage, { threadId, name, birthDate = "2001-01-10", seedAt = "2026-11-01T00:00:00.000Z" }) {
  const worldStore = openWorldStore(storage);
  const genomes = new SymbolicGenomeStore(storage);
  const memories = openAutobiographicalMemoryStore(storage);
  const experience = openLivedExperienceStore(storage);
  const livedNow = openLivedNowStore(storage);
  const restStore = openThreadLifeRestStore(storage);
  try {
    const thread = structuredClone(MINA);
    thread.threadId = threadId;
    thread.provenance = { ...thread.provenance, createdAt: seedAt };
    thread.identity = {
      ...thread.identity,
      name,
      sex: "female",
      birthDate,
      birthCity: "Addis Ababa, Ethiopia",
      birthPlace: { city: "Addis Ababa", country: "Ethiopia", displayName: "Addis Ababa, Ethiopia", lat: 9.02497, long: 38.74689 },
    };
    worldStore.seedThread(thread);
    const seedEvent = worldStore.listEvents(threadId)[0];
    const genomeBundle = buildDeNovoSymbolicGenome({
      threadId,
      genesisId: `genesis_${threadId}`,
      values: ["steady attention to craft", "quietly testing claims"],
      createdAt: seedAt,
    });
    genomes.recordGenome(genomeBundle);

    livedNow.admitPublicPlace({
      venueIdentity: "fixture:addis-abrehot",
      displayName: "Abrehot Library",
      streetAddress: "1 King George VI St",
      locality: "Addis Ababa",
      country: "Ethiopia",
      countryCode: "ET",
      lat: 9.03,
      long: 38.76,
      timeZone: "Africa/Addis_Ababa",
      evidenceRef: "https://example.org/abrehot",
      affordances: ["Reading"],
    });

    // Seed one pre-epoch v3 memory + one pre-epoch interest + one pre-epoch Body reading.
    const oldMemId = autobiographicalMemoryId({ threadId, originReference: seedEvent.eventId, slot: "v3_old_1" });
    memories.recordMemory({
      recordFormat: AUTOBIOGRAPHICAL_MEMORY_FORMAT_V2,
      memoryId: oldMemId,
      revision: 1,
      threadId,
      subject: { originEventRef: seedEvent.eventId, slot: "v3_old_1" },
      subjectPeriod: { startAt: seedAt, endAt: seedAt },
      eventRefs: [seedEvent.eventId],
      rememberedContent: "Old v3 caption-checking debate at the library.",
      meaningOutcome: "durable_meaning",
      rememberedMeaning: "Question captions.",
      meaningParts: [{ meaningPartId: autobiographicalMeaningPartId({ memoryId: oldMemId, ordinal: 1 }), meaning: "Question captions." }],
      gist: "Old v3 debate.",
      asOf: "2026-12-10T10:00:00.000Z",
      confidence: 0.7,
      uncertainty: [],
      salience: 0.7,
      accessibility: "accessible",
      retentionState: "retained",
      authorship: { kind: "fibre_genesis_authored", entityId: "fibre.birth-center", policy: AUTOBIOGRAPHICAL_MEMORY_POLICY },
      supportingEvidenceRefs: [seedEvent.eventId],
      contradictingEvidenceRefs: [],
      visibility: "private",
      status: "current",
      recordedAt: "2026-12-10T10:00:00.000Z",
    });
    experience.recordInterest({
      threadId,
      interestId: `int_v3_${threadId}`,
      status: "current",
      interest: { subject: "museum labels", draw: "testing captions", openQuestions: [], selfImage: "skeptic" },
      evidenceRefs: [oldMemId],
      formedBy: "formative_reflection",
      sourceRef: "v3_int_1",
      asOf: "2026-12-10T10:00:00.000Z",
    });
    experience.recordEngagementReading({
      threadId,
      reading: "weary",
      sourceKind: "turn",
      sourceRef: "enc_v3_old_1",
      at: "2026-12-20T12:00:00.000Z",
    });
    experience.recordToldOfLife({
      threadId,
      personRef: "thr_other_v3_peer",
      what: "Grew up helping at their aunt's bookshop in Bole.",
      at: "2026-12-20T11:30:00.000Z",
      sourceRef: "exp_v3_old_1#2",
      recordedAt: "2026-12-20T11:45:00.000Z",
    });
    const enc = experience.recordEncounter({
      threadId,
      situationId: `sit_v3_${threadId}`,
      occurredAt: "2026-12-20T11:40:00.000Z",
      visitorUtterance: "What did you notice in the gallery?",
      responseText: "The caption skipped a date.",
    });
    experience.recordJournalEntry({
      threadId,
      aboutEventRef: enc.eventId,
      writtenAt: "2026-12-20T11:50:00.000Z",
      entryText: "Old v3 journal reflection about museum captions.",
    });
    experience.recordMomentHappening({
      happeningId: `moment_old_${threadId}`,
      threadId,
      party: "world",
      channel: "witnessed",
      at: "2026-12-20T11:55:00.000Z",
      happened: "delighted",
      account: "Old v3 moment before re-genesis.",
      sourceRef: "enc_old_moment",
      evidenceRefs: [enc.eventId],
    });
    return {
      threadId,
      name,
      genomeDigest: genomeBundle.genomeDigest,
      seedEventId: seedEvent.eventId,
      restThread: (at = "2026-12-21T00:00:00.000Z") => {
        const rs = openThreadLifeRestStore(storage);
        try {
          return rs.rest({
            threadId,
            reason: "re-genesis preparation",
            actor: "operator",
            at,
          });
        } finally {
          rs.close();
        }
      },
    };
  } finally {
    restStore.close();
    livedNow.close();
    experience.close?.();
    memories.close?.();
    genomes.close();
    worldStore.close();
  }
}

function sampleV4Candidate({ threadId, name, birthDate = "1991-06-14", entryAge = 35, reGenesisAt = "2026-12-22T00:00:00.000Z" }) {
  return {
    threadId,
    reGenesisAt,
    entryAge,
    civil: {
      name,
      sex: "female",
      birthDate,
      birthPlace: "Addis Ababa, Ethiopia",
    },
    household: {
      home: { neighbourhood: "Piassa", dwelling: "Stone courtyard house behind the tailors lane" },
      economy: "modest family tailoring and repair",
      members: [
        { name: "Almaz Tadesse", role: "mother", birthYear: 1966, occupation: "tailor", aliveAtEntry: true },
        { name: "Dawit Bekele", role: "brother", birthYear: 1994, occupation: "carpenter", aliveAtEntry: true },
      ],
    },
    episodes: [
      { place: "Uncle's tailoring bench" },
      { place: "Uncle's tailoring bench" },
    ],
    memories: [
      {
        memoryRef: "mem_core_1",
        episodeRef: "ep_1",
        core: true,
        salience: 0.88,
        rememberedContent: "Spent a wet afternoon helping Almaz hem school uniforms before the term opened.",
        rememberedMeaning: "Steady work with cloth calms the whole house.",
      },
      {
        memoryRef: "mem_2",
        episodeRef: "ep_2",
        core: false,
        salience: 0.55,
        rememberedContent: "Walked past the Merkato tin stalls watching hinges hammered straight.",
        rememberedMeaning: "Repair beats throwing away.",
      },
    ],
    formation: {
      selfModel: "Grew up in Piassa mending cloth and keeping promises to neighbours.",
      interests: [
        { subject: "tailoring and pattern repair", draw: "hands-on craft", evidence: ["mem_core_1"] },
      ],
      skills: [
        { skill: "hand-stitching heavy cotton", standing: "practised" },
      ],
      tastes: ["spiced tea", "quiet workshops"],
      lifeRelations: [
        { name: "Almaz Tadesse", relation: "mother", alive: true, where: "Piassa", standing: "steady" },
      ],
      identifications: [
        {
          claim: "I work patiently like Almaz Tadesse and finish what I promise.",
          figure: "Almaz Tadesse",
          stance: "like",
          provenanceKind: "relational",
          concerns: ["work_and_craft", "promises_and_loyalty"],
          sourceMemoryRefs: ["mem_core_1"],
        },
      ],
      views: [
        {
          claim: "Work with your hands is the only work nobody can take from you.",
          from: "Almaz Tadesse",
          stance: "shares",
          provenanceKind: "relational",
          concerns: ["work_and_craft", "money_and_property"],
          sourceMemoryRefs: ["mem_core_1"],
        },
        {
          claim: "Borrowing from neighbours binds a house more than doing without.",
          from: "Dawit Bekele",
          stance: "turns_from",
          provenanceKind: "relational",
          concerns: ["money_and_property"],
          sourceMemoryRefs: ["mem_core_1"],
        },
        {
          claim: "Repairing what already exists beats throwing it away.",
          from: null,
          stance: null,
          provenanceKind: "historical_experienced",
          concerns: ["work_and_craft"],
          sourceMemoryRefs: ["mem_2"],
        },
      ],
    },
    feltLedger: [
      {
        at: "2003-06-14T10:00:00.000Z",
        family: "mastery_itch",
        triggerKind: "craft",
        targetKind: "activity",
        valence: "satisfied",
        strength: 0.72,
        channel: "lived",
        sourceRef: "ep_1",
      },
    ],
  };
}

function tableCounts(dbPath) {
  const db = new DatabaseSync(dbPath, { readOnly: true });
  try {
    const tables = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all();
    const counts = {};
    for (const { name } of tables) {
      counts[name] = db.prepare(`SELECT COUNT(*) AS n FROM "${name}"`).get().n;
    }
    return counts;
  } finally {
    db.close();
  }
}

test("re-genesis apply path enforces resting, identity/genome, chronology guards, zero-write dryRun, idempotency, and step resumption", async () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "fibre-re-genesis-route-"));
  const dbPath = path.join(dir, "world.sqlite");
  const storage = installedWorldStateStorage(dbPath);
  const reGenesisAt = "2026-12-22T00:00:00.000Z";
  const threadId = "thr_regen_guard_01";
  const name = SYNTHETIC_THREAD_ROSTER[0].name;

  try {
    const seeded = seedLivedThread(storage, { threadId, name });
    const candidate = sampleV4Candidate({ threadId, name, reGenesisAt });
    const api = createThreadReGenesisApi({
      storage,
      privateToken: "secret-operator-token",
      reconcilePresentationIdentity: async (id) => ({ reconciled: true, threadId: id }),
      reissueFidCard: async ({ threadId: id, idempotencyKey }) => ({
        complete: true,
        state: "issued",
        credential: { threadId: id, revision: 2, idempotencyKey },
      }),
    });
    const post = (body, { token = "secret-operator-token", method = "POST" } = {}) => api.fetch(new Request(
      `https://world.internal/internal/threads/${threadId}/re-genesis`,
      {
        method,
        headers: {
          "content-type": "application/json",
          ...(token ? { "x-fibre-private-token": token } : {}),
        },
        ...(method === "POST" ? { body: JSON.stringify(body) } : {}),
      },
    ));

    // Auth & verb checks
    assert.equal((await post({}, { token: null })).status, 403);
    assert.equal((await post({}, { token: "wrong" })).status, 403);
    assert.equal((await post({}, { method: "GET" })).status, 405);

    // 1. Refuse awake Thread
    const awakeRes = await post({ candidate, reGenesisAt, expectedGenomeDigest: seeded.genomeDigest, dryRun: true });
    assert.equal(awakeRes.status, 409);
    assert.equal((await awakeRes.json()).error.code, "THREAD_NOT_RESTING");

    // Rest the Thread before proceeding
    seeded.restThread();

    // 2. Refuse name mismatch & genome mismatch
    const badNameRes = await post({
      candidate: { ...candidate, civil: { ...candidate.civil, name: "Wrong Person" } },
      reGenesisAt,
      expectedGenomeDigest: seeded.genomeDigest,
      dryRun: true,
    });
    assert.equal(badNameRes.status, 409);
    assert.equal((await badNameRes.json()).error.code, "CANDIDATE_IDENTITY_MISMATCH");

    const badGenomeRes = await post({
      candidate,
      reGenesisAt,
      expectedGenomeDigest: `sha256:${"0".repeat(64)}`,
      dryRun: true,
    });
    assert.equal(badGenomeRes.status, 409);
    assert.equal((await badGenomeRes.json()).error.code, "CANDIDATE_IDENTITY_MISMATCH");

    // 3. Refuse T mismatch against candidate.reGenesisAt and T at or before last lived record
    const mismatchTRes = await post({
      candidate,
      reGenesisAt: "2026-12-23T06:00:00.000Z",
      expectedGenomeDigest: seeded.genomeDigest,
      dryRun: true,
    });
    assert.equal(mismatchTRes.status, 409);
    assert.equal((await mismatchTRes.json()).error.code, "REGENESIS_AT_MISMATCH");

    const earlyRes = await post({
      candidate: { ...candidate, reGenesisAt: "2026-12-20T12:00:00.000Z" },
      reGenesisAt: "2026-12-20T12:00:00.000Z",
      expectedGenomeDigest: seeded.genomeDigest,
      dryRun: true,
    });
    assert.equal(earlyRes.status, 409);
    assert.equal((await earlyRes.json()).error.code, "REGENESIS_BEFORE_LAST_LIVED_RECORD");

    // 4. Dry run reports planned counts and writes ZERO rows across all tables
    const countsBeforeDryRun = tableCounts(dbPath);
    const dryRes = await post({ candidate, reGenesisAt, expectedGenomeDigest: seeded.genomeDigest, dryRun: true });
    assert.equal(dryRes.status, 200);
    const dryBody = await dryRes.json();
    assert.equal(dryBody.mode, "dry_run");
    assert.equal(dryBody.wrote, false);
    assert.equal(dryBody.planned.retract.memories, 1);
    assert.equal(dryBody.planned.retract.interests, 1);
    assert.equal(dryBody.planned.retract.engagementReadings, 1);
    assert.equal(dryBody.planned.retract.moments, 1);
    assert.equal(dryBody.planned.retract.toldOfLife, 1);
    assert.equal(dryBody.planned.retract.journalEntries, 1);
    assert.equal(dryBody.planned.retract.lifeEpoch, 1);
    assert.equal(dryBody.planned.admit.birthDateUpdated, true);
    assert.equal(dryBody.planned.admit.memoriesAdmitted, 2);
    assert.equal(dryBody.planned.admit.coreMemoriesAdmitted, 1);
    assert.equal(dryBody.planned.admit.identificationsAdmitted, 1);
    assert.equal(dryBody.planned.admit.viewsAdmitted, 3);
    assert.equal(dryBody.planned.admit.livelihoodAdmitted, false, "admission leaves livelihood for Day-1 formLivelihood");
    assert.equal(dryBody.planned.admit.feltLedgerRowsAdmitted, 1);
    assert.equal(dryBody.planned.admit.startingSituationWillCreate, true);
    assert.equal(dryBody.ageAnchor.required, true, "entryAge 35 flags required age anchor");
    assert.equal(dryBody.ageAnchor.targetAgeYears, 35);
    assert.deepEqual(tableCounts(dbPath), countsBeforeDryRun, "dryRun must write zero rows to any table");

    // 5. Apply executes retraction, admission, presentation projection, FID reissue, and verification
    const applyRes = await post({
      candidate,
      reGenesisAt,
      expectedGenomeDigest: seeded.genomeDigest,
      dryRun: false,
      reissueFid: true,
    });
    assert.equal(applyRes.status, 200);
    const applyBody = await applyRes.json();
    assert.equal(applyBody.mode, "apply");
    assert.equal(applyBody.wrote, true);
    assert.equal(applyBody.idempotentReplay, false);
    assert.equal(applyBody.retracted.retracted.memories, 1);
    assert.equal(applyBody.retracted.retracted.engagementReadings, 1);
    assert.equal(applyBody.retracted.retracted.moments, 1);
    assert.equal(applyBody.retracted.retracted.toldOfLife, 1);
    assert.equal(applyBody.retracted.retracted.journalEntries, 1);
    assert.equal(applyBody.retracted.remainingCurrent.moments, 0);
    assert.equal(applyBody.retracted.remainingCurrent.toldOfLife, 0);
    assert.equal(applyBody.verification.preEpochBodyCounts.moments, 0);
    assert.equal(applyBody.retracted.remainingCurrent.journalEntries, 0);
    assert.equal(applyBody.admitted.birthDate, "1991-06-14");
    assert.equal(applyBody.admitted.memoriesAdmitted, 2);
    assert.equal(applyBody.admitted.memoriesCreated, 2);
    assert.equal(applyBody.admitted.identificationsAdmitted, 1);
    assert.equal(applyBody.admitted.viewsAdmitted, 3);
    assert.equal(applyBody.admitted.livelihoodAdmitted, false);
    assert.equal(applyBody.admitted.feltLedgerRowsAdmitted, 1);
    assert.match(applyBody.admitted.startingPlaceRef, /^wpl_/u);
    assert.equal(applyBody.presentation.reconciled, true);
    assert.equal(applyBody.fidReissue.complete, true);
    assert.equal(applyBody.verification.ok, true);
    assert.equal(applyBody.verification.activeCounts.identifications, 1);
    assert.equal(applyBody.verification.activeCounts.views, 3);
    assert.equal(applyBody.verification.activeCounts.hasLivelihood, false);
    assert.equal(applyBody.verification.civil.genomeDigest, seeded.genomeDigest);
    assert.equal(applyBody.verification.preEpochBodyCounts.engagementReadings, 0);
    assert.equal(applyBody.verification.preEpochBodyCounts.toldOfLife, 0);
    assert.equal(applyBody.verification.preEpochBodyCounts.journalEntries, 0);
    const postIds = openIdentityStore(storage);
    try {
      const idView = postIds.getCurrentIdentityView(threadId);
      const admittedViews = viewsOf(idView);
      assert.equal(admittedViews.length, 3, "viewsOf reads admitted childhood views");
      const rawViewAssertions = idView.assertions.filter((a) => a.domain === "self_authored_identity" && a.kind === "view");
      assert.equal(rawViewAssertions.length, 3);
      for (const a of rawViewAssertions) {
        assert.equal(a.visibility, "private");
        assert.equal(a.behavioralStatus, "candidate_causal");
        assert.ok(a.sourceReferences.every((ref) => ref.startsWith("mem_")), "view sources map to admitted memory IDs");
      }
      const shared = rawViewAssertions.find((a) => a.claimPredicate?.predicate === "shares_view_with");
      assert.equal(shared?.claimPredicate?.object, "Almaz Tadesse");
      assert.equal(shared?.provenanceClass, "relational");
      const turned = rawViewAssertions.find((a) => a.claimPredicate?.predicate === "turns_from_view_of");
      assert.equal(turned?.claimPredicate?.object, "Dawit Bekele");
      assert.equal(turned?.provenanceClass, "relational");
      const own = rawViewAssertions.find((a) => a.claimPredicate?.predicate === "holds_view");
      assert.equal(own?.claimPredicate?.object, "lived_world");
      assert.equal(own?.provenanceClass, "historical_experienced");
      assert.deepEqual(
        admittedViews.find((v) => v.claim.includes("hands"))?.concerns,
        ["work_and_craft", "money_and_property"],
      );
    } finally {
      postIds.close?.();
    }
    const postExp = openLivedExperienceStore(storage);
    try {
      assert.equal(postExp.countToldOfLife(threadId, "thr_other_v3_peer"), 0);
      assert.deepEqual(postExp.listToldOfLife(threadId, "thr_other_v3_peer"), []);
      assert.deepEqual(postExp.listThreadJournalEntries(threadId), [], "pre-epoch journal entries are clamped out of active journal");
      assert.equal(postExp.getCurrentLivelihood(threadId), null, "livelihood stays unset at entry for endogenous Day-1 formLivelihood");
    } finally {
      postExp.close?.();
    }
    assert.equal(tableCounts(dbPath).thread_told_of_life, 1, "pre-epoch told_of_life row stays preserved append-only");
    assert.equal(tableCounts(dbPath).thread_journal_entries, 1, "pre-epoch journal row stays preserved append-only");

    // 6. Idempotent repeat at the same reGenesisAt writes nothing and keeps v4 records intact
    const countsAfterApply = tableCounts(dbPath);
    const replayRes = await post({
      candidate,
      reGenesisAt,
      expectedGenomeDigest: seeded.genomeDigest,
      dryRun: false,
    });
    assert.equal(replayRes.status, 200);
    const replayBody = await replayRes.json();
    assert.equal(replayBody.idempotentReplay, true);
    assert.equal(replayBody.wrote, false);
    assert.equal(replayBody.retracted.retracted.memories, 0, "replay must never retract newly admitted v4 memories");
    assert.equal(replayBody.admitted.memoriesCreated, 0, "replay writes zero new memories");
    assert.equal(replayBody.admitted.identificationsAdmitted, 0);
    assert.equal(replayBody.admitted.viewsAdmitted, 0);
    assert.equal(replayBody.admitted.feltLedgerRowsAdmitted, 0);
    assert.equal(replayBody.verification.ok, true);
    assert.deepEqual(tableCounts(dbPath), countsAfterApply, "idempotent replay must not add duplicate rows");

    // 7. Resumable after interruption between retraction and admission
    const threadId2 = "thr_regen_resume_02";
    const name2 = SYNTHETIC_THREAD_ROSTER[1].name;
    const seeded2 = seedLivedThread(storage, { threadId: threadId2, name: name2 });
    seeded2.restThread();
    retractThreadForPilotReGenesis({ storage, threadId: threadId2, retractedAt: reGenesisAt });
    const resumed = await executeThreadReGenesis({
      storage,
      threadId: threadId2,
      candidate: sampleV4Candidate({ threadId: threadId2, name: name2, entryAge: 24, birthDate: "2002-05-06", reGenesisAt }),
      reGenesisAt,
      expectedGenomeDigest: seeded2.genomeDigest,
      dryRun: false,
    });
    assert.equal(resumed.ok, true);
    assert.equal(resumed.admitted.memoriesAdmitted, 2);
    assert.equal(resumed.admitted.identificationsAdmitted, 1);
    assert.equal(resumed.admitted.viewsAdmitted, 3);
    assert.equal(resumed.ageAnchor.required, false, "entryAge 24 stays within canonical 25 window");
    assert.equal(resumed.verification.ok, true);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("local World Kernel HTTP server exposes private POST /internal/threads/:threadId/re-genesis end to end", async () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "fibre-local-world-regen-"));
  const dbPath = path.join(dir, "world.sqlite");
  const token = "local-regen-token";
  const threadId = "thr_local_regen_01";
  const name = SYNTHETIC_THREAD_ROSTER[2].name;
  const reGenesisAt = "2026-12-22T00:00:00.000Z";

  // Pre-seed Thread before starting the local World HTTP server.
  const preStorage = installedWorldStateStorage(dbPath);
  const seeded = seedLivedThread(preStorage, { threadId, name });
  seeded.restThread();

  const runtime = await startWorldKernelFromEnvironment({
    FIBRE_WORLD_DATABASE: dbPath,
    FIBRE_WORLD_HOST: "127.0.0.1",
    FIBRE_WORLD_PORT: "0",
    FIBRE_PRIVATE_TOKEN: token,
    FIBRE_WORLD_RECONCILIATION_MS: "60000",
  });
  try {
    const baseUrl = `http://${runtime.address.host}:${runtime.address.port}`;
    const candidate = sampleV4Candidate({ threadId, name, reGenesisAt });

    const dry = await fetch(`${baseUrl}/internal/threads/${threadId}/re-genesis`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-fibre-private-token": token },
      body: JSON.stringify({ candidate, reGenesisAt, expectedGenomeDigest: seeded.genomeDigest, dryRun: true }),
    });
    assert.equal(dry.status, 200);
    const dryJson = await dry.json();
    assert.equal(dryJson.mode, "dry_run");
    assert.equal(dryJson.wrote, false);

    const applied = await fetch(`${baseUrl}/internal/threads/${threadId}/re-genesis`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-fibre-private-token": token },
      body: JSON.stringify({
        candidate,
        reGenesisAt,
        expectedGenomeDigest: seeded.genomeDigest,
        dryRun: false,
        projectPresentation: false,
      }),
    });
    assert.equal(applied.status, 200);
    const appliedJson = await applied.json();
    assert.equal(appliedJson.ok, true);
    assert.equal(appliedJson.verification.ok, true);

    const idStore = openIdentityStore(runtime.worldStorage);
    try {
      assert.equal(idStore.verifyThreadIdentityIntegrity(threadId).ok, true);
    } finally {
      idStore.close?.();
    }
  } finally {
    await runtime.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
