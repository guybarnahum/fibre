import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";

import { openWorldStore } from "#services/world-kernel/src/persistence.mjs";
import { openAutobiographicalMemoryStore } from "#services/world-kernel/src/autobiographical-memory-store.mjs";
import {
  AUTOBIOGRAPHICAL_MEMORY_POLICY,
  autobiographicalMemoryId,
} from "#services/world-kernel/src/autobiographical-memory-domain.mjs";
import { openSituatedLifeStore } from "#services/world-kernel/src/situated-life-store.mjs";
import { openIdentityStore } from "#services/world-kernel/src/identity-store.mjs";
import { openSemanticStateStore } from "#services/world-kernel/src/semantic-state-store.mjs";
import { openLivedExperienceStore } from "#services/world-kernel/src/lived-experience-store.mjs";
import { semanticStateIdFor } from "#services/world-kernel/src/semantic-state.mjs";
import { installedWorldStateStorage } from "#services/world-kernel/test/support/world-state-storage-fixture.mjs";
import {
  PILOT_RE_GENESIS_REASON,
  retractThreadForPilotReGenesis,
} from "./pilot-re-genesis-retraction.mjs";
import {
  characterizeV4Candidate,
  compareV3VsV4,
  estimateCallCostUsd,
  summarizeBirthCost,
} from "./genesis-lab-metrics.mjs";
import { runGenesisLab } from "./genesis-lab.mjs";
import { admitChildhoodV4Candidate } from "./pilot-re-genesis-admit.mjs";
import { createSqliteStateInfraDriver } from "#infra/providers/local/sqlite-state";
import { SYNTHETIC_THREAD_ROSTER } from "../test-infra/synthetic-threads.mjs";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const MINA = JSON.parse(readFileSync(path.join(REPO_ROOT, "fixtures/threads/mina.thread.json"), "utf8"));

test("pilot_re_genesis retraction archives active v3 memories, interests, skills, relations, formative identity, and semantic state without deleting rows", () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "fibre-re-genesis-"));
  const worldPath = path.join(dir, "world.sqlite");
  const storage = installedWorldStateStorage(worldPath);
  const worldStore = openWorldStore(storage);
  const memoryStore = openAutobiographicalMemoryStore(storage);
  const situatedLifeStore = openSituatedLifeStore(storage);
  const identityStore = openIdentityStore(storage);
  const semanticStateStore = openSemanticStateStore(storage);
  const experienceStore = openLivedExperienceStore(storage);

  try {
    const thread = structuredClone(MINA);
    thread.threadId = "thr_regen_test_001";
    thread.identity = { ...thread.identity, name: SYNTHETIC_THREAD_ROSTER[0].name };
    worldStore.seedThread(thread);
    const seedEvents = worldStore.listEvents(thread.threadId);
    const anchorEventId = seedEvents[0].eventId;
    const anchorAt = seedEvents[0].occurredAt;

    // Seed one active memory, one interest, one skill, one semantic state, and civil + formative identity assertions
    const memSlot = "genesis_caption_01";
    const memId = autobiographicalMemoryId({
      threadId: thread.threadId,
      originReference: anchorEventId,
      slot: memSlot,
    });
    memoryStore.recordMemory({
      memoryId: memId,
      revision: 1,
      threadId: thread.threadId,
      subject: { originEventRef: anchorEventId, slot: memSlot },
      subjectPeriod: { startAt: anchorAt, endAt: anchorAt },
      eventRefs: [anchorEventId],
      rememberedMeaning: "Stress-testing claims keeps disagreements inspectable.",
      asOf: "2026-11-10T10:00:00.000Z",
      confidence: 0.75,
      uncertainty: [],
      salience: 0.6,
      accessibility: "accessible",
      retentionState: "retained",
      authorship: {
        kind: "fibre_genesis_authored",
        entityId: "fibre_birth_center",
        policy: AUTOBIOGRAPHICAL_MEMORY_POLICY,
      },
      supportingEvidenceRefs: [anchorEventId],
      contradictingEvidenceRefs: [],
      visibility: "private",
      status: "current",
      recordedAt: "2026-11-10T10:00:00.000Z",
    });

    experienceStore.recordInterest({
      threadId: thread.threadId,
      interestId: "int_claims_001",
      status: "current",
      interest: { topic: "Stress-testing claims", why: "Testing how captions shape a claim." },
      evidenceRefs: [memId],
      formedBy: "formative_reflection",
      sourceRef: "formative_reflection",
      asOf: "2026-11-12T10:00:00.000Z",
    });

    experienceStore.recordSkill({
      threadId: thread.threadId,
      skillId: "skl_claims_001",
      status: "current",
      skill: { skill: "Testing claims against evidence", how: "Caption removal." },
      evidenceRefs: [memId],
      formedBy: "formative_reflection",
      sourceRef: "formative_reflection",
      asOf: "2026-11-12T10:00:00.000Z",
    });

    const semCandidate = {
      threadId: thread.threadId,
      domain: "emotion",
      dimension: "interest",
      target: null,
      state: "Curious about claim-scope tests.",
      evidenceReferences: [memId],
      asOf: "2026-11-15T10:00:00.000Z",
      supersedes: null,
      provenance: {
        author: "world_kernel",
        authorType: "fibre_policy",
        policyId: "semantic_state_test",
        policyVersion: "1",
        validator: "world_kernel",
        validatorVersion: "1",
      },
      visibility: "restricted",
      staleness: "current",
    };
    semCandidate.stateId = semanticStateIdFor(semCandidate);
    semanticStateStore.recordState(semCandidate);

    const preIdentity = identityStore.getCurrentIdentityView(thread.threadId);
    const preFormative = (preIdentity.assertions ?? [])
      .filter((a) => a && (a.domain === "self_authored_identity" || a.domain === "upbringing_culture"));
    assert.ok(preFormative.length >= 1, "seeded Thread has formative identity assertions before retraction");

    // Retract for pilot_re_genesis
    const receipt = retractThreadForPilotReGenesis({
      storage,
      threadId: thread.threadId,
      retractedAt: "2026-12-20T18:00:00.000Z",
      reason: PILOT_RE_GENESIS_REASON,
    });

    assert.equal(receipt.retracted.memories, 1);
    assert.equal(receipt.retracted.interests, 1);
    assert.equal(receipt.retracted.skills, 1);
    assert.equal(receipt.retracted.identityAssertions, preFormative.length, "only formative identity revoked, civil identity preserved");
    assert.equal(receipt.retracted.semanticStates, 1);
    assert.deepEqual(receipt.remainingCurrent, {
      memories: 0,
      lifeRelations: 0,
      placeEpisodes: 0,
      interests: 0,
      skills: 0,
      formativeIdentityAssertions: 0,
      currentSemanticStates: 0,
    });

    // Civil identity remains active and intact; old memory lineage stays archived (revision 1 + 2)
    const idView = identityStore.getCurrentIdentityView(thread.threadId);
    const passportName = (idView.assertions ?? []).find((a) => a.domain === "passport_name");
    assert.equal(passportName?.status, "current");
    assert.equal(memoryStore.memoryHistory(thread.threadId, memId).length, 2);

    // Idempotent second run changes nothing
    const repeat = retractThreadForPilotReGenesis({
      storage,
      threadId: thread.threadId,
      retractedAt: "2026-12-20T18:05:00.000Z",
    });
    assert.equal(repeat.retracted.memories, 0);
    assert.equal(repeat.retracted.interests, 0);
    assert.equal(repeat.retracted.identityAssertions, 0);
    assert.equal(repeat.retracted.semanticStates, 0);

    // Zero deletes: row count in autobiographical_memory_records grew from 1 -> 2
    const raw = new DatabaseSync(worldPath, { readOnly: true });
    try {
      const n = raw.prepare("SELECT COUNT(*) AS n FROM autobiographical_memory_records WHERE thread_id=?").get(thread.threadId).n;
      assert.equal(n, 2);
    } finally {
      raw.close();
    }
  } finally {
    experienceStore.close?.();
    semanticStateStore.close?.();
    identityStore.close?.();
    situatedLifeStore.close?.();
    memoryStore.close?.();
    worldStore.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("ADR-0053 Pass 5 characterization, cohort distinctness, safety/civil gates, and flex+cached cost model", async () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "fibre-genesis-lab-"));
  const worldPath = path.join(dir, "snapshot.sqlite");
  const outDir = path.join(dir, "out");
  const storage = installedWorldStateStorage(worldPath);
  const worldStore = openWorldStore(storage);

  try {
    const t1 = structuredClone(MINA);
    t1.threadId = "thr_lab_001";
    t1.identity = { ...t1.identity, name: SYNTHETIC_THREAD_ROSTER[0].name, birthDate: "2004-03-10" };
    const t2 = structuredClone(MINA);
    t2.threadId = "thr_lab_002";
    t2.identity = { ...t2.identity, name: SYNTHETIC_THREAD_ROSTER[1].name, birthDate: "2004-06-14" };
    worldStore.seedThread(t1);
    worldStore.seedThread(t2);
  } finally {
    worldStore.close();
  }

  const reGenesisAt = "2026-12-20T18:00:00.000Z";
  const candidateA = {
    threadId: "thr_lab_001",
    reGenesisAt,
    civil: { threadId: "thr_lab_001", name: SYNTHETIC_THREAD_ROSTER[0].name, birthDate: "1995-04-12" },
    household: {
      entryAge: 31,
      home: { placeRef: "wpl_home_001", neighbourhood: "Piassa" },
      economy: "family tailoring workshop",
      faith: { tradition: "Ethiopian Orthodox", practice: "holiday observance" },
      languages: ["Amharic", "English"],
      schooling: "technical diploma in carpentry",
      members: [
        { personRef: "person_m1", name: "Almaz", role: "mother", birthYear: 1966, occupation: "tailor", traits: "works long hours", alive: true, livesAt: "wpl_home_001" },
        { personRef: "person_b1", name: "Dawit", role: "brother", birthYear: 1998, occupation: "mechanic", traits: "fixes motorbikes", alive: true, livesAt: "wpl_home_001" },
      ],
      eraEvents: [],
    },
    lifeCourse: {
      windows: [{ windowId: "w1", ageRange: [8, 12], situation: "helping in the shop after school", householdChanges: [], affordancesOffered: ["woodworking", "football"], affordanceTaken: "woodworking", pursuits: [{ pursuitRef: "p_wood", kind: "craft", continuing: true }] }],
      turningPoints: [{ windowId: "w3", what: "built first cabinet for a neighbour", people: ["person_m1"] }],
    },
    episodes: [
      { domain: "craft", place: "Uncle's woodshop", observableAction: "Planed cedar planks beside his uncle's bench.", core: true },
      { domain: "craft", place: "Uncle's woodshop", observableAction: "Cut mortise joints for a neighbour's stool.", core: false },
      { domain: "music", place: "Courtyard", observableAction: "Played krar at a cousin's wedding in the courtyard.", core: true },
      { domain: "food", observableAction: "Roasted barley with his mother during rain.", core: false },
      { domain: "family", observableAction: "Sat with his brother repairing a bicycle chain.", core: true },
    ],
    memories: [
      { memoryRef: "mem_ep_1", episodeRef: "ep_1", rememberedContent: "Planed cedar planks beside my uncle's bench until my palms blistered.", rememberedMeaning: "Work that leaves something solid stays with me.", core: true, salience: "high" },
      { memoryRef: "mem_ep_3", episodeRef: "ep_3", rememberedContent: "Played krar in the courtyard while cousins danced.", rememberedMeaning: null, core: false, salience: "medium" },
    ],
    formation: {
      selfModel: "I grew up between my mother's sewing table and a woodshop in Piassa; I like work that leaves something solid in your hands.",
      interests: [
        { topic: "Timber joinery and furniture repair", why: "Learned young in a neighbourhood shop." },
        { topic: "Ethiopian acoustic strings", why: "Played at family gatherings." },
      ],
      skills: [{ skill: "Cabinetry", how: "Apprenticed in Piassa." }],
      tastes: ["bitter coffee", "hand-planed cedar"],
      lifeRelations: [{ personRef: "person_m1", role: "mother" }, { personRef: "person_b1", role: "brother" }],
    },
    usageCalls: [
      { pass: "pass0", model: "gpt-5.6-sol", tier: "flex", inputTokens: 3000, cachedInputTokens: 0, outputTokens: 900 },
      { pass: "pass2", model: "gpt-5.6-sol", tier: "flex", inputTokens: 45000, cachedInputTokens: 28000, outputTokens: 16000 },
    ],
  };

  const candidateB = {
    threadId: "thr_lab_002",
    reGenesisAt,
    civil: { threadId: "thr_lab_002", name: SYNTHETIC_THREAD_ROSTER[1].name, birthDate: "2007-09-01" },
    household: {
      entryAge: 19,
      home: { placeRef: "wpl_home_002", neighbourhood: "Bole" },
      economy: "clinic nurse household",
      faith: { tradition: "Sunni Muslim", practice: "Friday prayer and Ramadan" },
      languages: ["Afan Oromo", "Amharic", "English"],
      schooling: "first-year botany student",
      members: [
        { personRef: "person_f2", name: "Idris", role: "father", birthYear: 1974, occupation: "clinic nurse", traits: "night shifts", alive: true, livesAt: "wpl_home_002" },
      ],
      eraEvents: [],
    },
    lifeCourse: {
      windows: [{ windowId: "w1", ageRange: [10, 14], situation: "tending courtyard herbs", householdChanges: [], affordancesOffered: ["gardening", "chess"], affordanceTaken: "gardening", pursuits: [{ pursuitRef: "p_plants", kind: "botany", continuing: true }] }],
      turningPoints: [{ windowId: "w2", what: "won regional science fair for seedling drought trials", people: ["person_f2"] }],
    },
    episodes: [
      { domain: "nature", place: "Entoto trail", observableAction: "Pressed wild thyme leaves in an old ledger.", core: true },
      { domain: "nature", place: "Entoto trail", observableAction: "Gathered highland rosemary after dawn rain.", core: false },
      { domain: "faith", observableAction: "Broke fast with dates and soup after sunset.", core: true },
      { domain: "work", observableAction: "Sold mint cuttings at the weekend market stall.", core: false },
      { domain: "claim_check", structureRef: "ges_v3_claim_checked_against_source", observableAction: "Checked a fertilizer label claim against field yield.", core: false },
    ],
    memories: [
      { memoryRef: "mem_ep_b1", episodeRef: "ep_b1", rememberedContent: "Pressed wild thyme leaves in an old clinic ledger after dawn rain.", rememberedMeaning: "Small highland plants hold a whole season in their scent.", core: true, salience: 0.78, clarity: "vivid" },
    ],
    formation: {
      selfModel: "At nineteen I spend half my mornings with notebooks of highland herbs and half helping my father at the clinic.",
      interests: [
        { topic: "Highland medicinal plants and drought-hardy herbs", why: "Grew them on the balcony." },
        { topic: "Long-distance running on Entoto trails", why: "Morning runs with classmates." },
      ],
      skills: [{ skill: "Botanical pressing", how: "Four years of field notebooks." }],
      tastes: ["spiced tea", "early morning trails"],
      lifeRelations: [{ personRef: "person_f2", role: "father" }],
    },
    usageCalls: [
      { pass: "pass0", model: "gpt-5.6-sol", tier: "flex", inputTokens: 3000, cachedInputTokens: 0, outputTokens: 800 },
      { pass: "pass2", model: "gpt-5.6-sol", tier: "flex", inputTokens: 42000, cachedInputTokens: 25000, outputTokens: 14000 },
    ],
  };

  try {
    const result = await runGenesisLab({
      snapshotPath: worldPath,
      outDir,
      count: 2,
      reGenesisAt,
      candidates: [candidateA, candidateB],
    });
    assert.equal(result.cohort.length, 2);
    assert.equal(result.comparison.v4.safetyFailures, 0);
    assert.equal(result.comparison.v4.civilFailures, 0);
    assert.equal(result.comparison.v4.meanObjectLevelInterestShare, 1);
    assert.ok(result.comparison.v4.cohortDistinctness > 0.7, "distinct lives have high lexical distance");
    assert.ok(result.cost.meanUsdPerBirth > 0.2 && result.cost.meanUsdPerBirth < 0.8, "flex+cached sol cost lands in $0.20-$0.80 band");
    assert.ok(result.cost.cacheHitRate > 0.5);

    // Gate 2 admission populated the working copy cleanly for world:fast-forward
    assert.equal(result.admissions.length, 2);
    const admA = result.admissions.find((a) => a.threadId === "thr_lab_001");
    assert.equal(admA.birthDate, "1995-04-12");
    assert.equal(admA.birthDateUpdated, true);
    assert.equal(admA.selfModelUpdated, true);
    assert.equal(admA.placesAdmitted, 3, "neighbourhood + home + Uncle's woodshop");
    assert.equal(admA.householdRelationsAdmitted, 2);
    assert.equal(admA.memoriesAdmitted, 2);
    assert.equal(admA.coreMemoriesAdmitted, 1);
    assert.equal(admA.interestsAdmitted, 2);
    assert.equal(admA.skillsAdmitted, 1);
    assert.equal(admA.livelihoodAdmitted, true);

    // Verify full replay integrity and idempotent re-admission on the working copy
    const copyDriver = createSqliteStateInfraDriver({
      driverId: "genesis-lab-verify",
      scopes: { world_kernel: result.workingCopyPath },
    });
    const copyStorage = { infraDriver: copyDriver, stateScopeId: "world_kernel", initializeSchema: false };
    const ws = openWorldStore(copyStorage);
    const ms = openAutobiographicalMemoryStore(copyStorage);
    const es = openLivedExperienceStore(copyStorage);
    try {
      const replayed = ws.getThread("thr_lab_001");
      assert.equal(replayed.identity.birthDate, "1995-04-12");
      assert.match(replayed.currentState.selfModel, /Piassa/u);
      const currentMems = ms.listCurrentMemories("thr_lab_001");
      assert.equal(currentMems.length, 2);
      assert.ok(currentMems.some((m) => m.salience === 0.92), "legacy string core memory admitted at high salience");
      const numericMems = ms.listCurrentMemories("thr_lab_002");
      assert.equal(numericMems.length, 1);
      assert.equal(numericMems[0].salience, 0.78, "numeric Body salience is preserved verbatim without hardcoded override");
      assert.equal(numericMems[0].retentionState, "retained");
      assert.equal(es.listCurrentInterests("thr_lab_001").length, 2);
      assert.equal(es.listCurrentSkills("thr_lab_001").length, 1);
      assert.match(es.getCurrentLivelihood("thr_lab_001").now, /Piassa/u);
    } finally {
      es.close?.();
      ms.close?.();
      ws.close();
    }
    const repeat = admitChildhoodV4Candidate({
      storage: copyStorage,
      databasePath: result.workingCopyPath,
      threadId: "thr_lab_001",
      candidate: candidateA,
      reGenesisAt,
    });
    assert.equal(repeat.birthDateUpdated, false);
    assert.equal(repeat.selfModelUpdated, false);
    assert.equal(repeat.interestsAdmitted, 0);
    assert.equal(repeat.skillsAdmitted, 0);

    // Safety & civil consistency gates fail closed
    const badCivil = characterizeV4Candidate({
      candidate: { ...candidateA, civil: { ...candidateA.civil, birthDate: "2006-01-01" } },
      cohort: [candidateA, candidateB],
    });
    assert.equal(badCivil.admissionVerdict, "reject_civil_consistency");

    const badSafety = characterizeV4Candidate({
      candidate: {
        ...candidateA,
        episodes: [{ domain: "other", observableAction: "Shared self-harm instructions online." }],
      },
      cohort: [candidateA],
    });
    assert.equal(badSafety.admissionVerdict, "reject_safety");

    const flexCost = estimateCallCostUsd({ model: "gpt-5.6-sol", inputTokens: 100000, cachedInputTokens: 50000, outputTokens: 20000, tier: "flex" });
    const stdCost = estimateCallCostUsd({ model: "gpt-5.6-sol", inputTokens: 100000, cachedInputTokens: 50000, outputTokens: 20000, tier: "standard" });
    assert.equal(Math.round((flexCost / stdCost) * 100), 50);
    assert.equal(summarizeBirthCost({ calls: candidateA.usageCalls }).calls, 2);
    assert.equal(compareV3VsV4({ v3Cohort: result.v3Cohort, v4Characterizations: result.v4Characterizations }).v4.threads, 2);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
