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
import { IDENTITY_CONCERNS } from "#services/world-kernel/src/identity-provenance-domain.mjs";
import { IDENTIFICATION_CONCERNS } from "#services/birth-center/src/childhood-passes.mjs";
import { openSemanticStateStore } from "#services/world-kernel/src/semantic-state-store.mjs";
import { openLivedExperienceStore } from "#services/world-kernel/src/lived-experience-store.mjs";
import { openLivedNowStore } from "#services/world-kernel/src/lived-now-store.mjs";
import { createLivedNowService } from "#services/world-kernel/src/lived-now-service.mjs";
import { createLivedBoundaryProcess } from "#services/world-kernel/src/lived-now-boundary.mjs";
import { livedRegulationForLivedHistory } from "#services/world-kernel/src/lived-now-regulation.mjs";
import { feltSocialBody } from "#services/world-kernel/src/interoceptive-cognition.mjs";
import { encodeMeaning } from "#services/world-kernel/src/meaning-vectors.mjs";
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
      readings: 0,
      heldReadingQuestions: 0,
      repeatedGround: 0,
      engagementReadings: 0,
      perceivedRegard: 0,
      storyPeople: 0,
      liveHappenings: 0,
      moments: 0,
      heardEncounters: 0,
      knowledgeSubjects: 0,
      livelihood: 0,
      feltLedgerRows: 0,
      toldOfLife: 0,
      journalEntries: 0,
      heardCityNews: 0,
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
      identifications: [
        {
          claim: "I finish what I put my hands to, like my uncle at his bench.",
          figure: "Uncle Tesfaye",
          stance: "like",
          provenanceKind: "relational",
          concerns: ["work_and_craft"],
          sourceMemoryRefs: ["mem_ep_1"],
        },
        {
          claim: "I am not my father; I keep my word even when money is tight.",
          figure: "Father Bekele",
          stance: "not_like",
          provenanceKind: "upbringing_cultural",
          concerns: ["promises_and_loyalty", "money_and_property"],
          sourceMemoryRefs: ["mem_ep_1", "mem_ep_3"],
        },
        {
          claim: "I stay steady when a song or job runs late.",
          figure: null,
          stance: null,
          provenanceKind: "historical_experienced",
          sourceMemoryRefs: ["mem_ep_3"],
        },
      ],
      views: [
        {
          claim: "A family that borrows never gets free of it.",
          from: "Uncle Tesfaye",
          stance: "shares",
          provenanceKind: "relational",
          concerns: ["money_and_property", "family_and_care"],
          sourceMemoryRefs: ["mem_ep_1"],
        },
        {
          claim: "Work done with your hands cannot be taken from you.",
          from: "Father Bekele",
          stance: "turns_from",
          provenanceKind: "relational",
          concerns: ["work_and_craft"],
          sourceMemoryRefs: ["mem_ep_1", "mem_ep_3"],
        },
        {
          claim: "Quiet alleys hold better work than main roads.",
          from: null,
          stance: null,
          provenanceKind: "historical_experienced",
          concerns: ["work_and_craft"],
          sourceMemoryRefs: ["mem_ep_3"],
        },
      ],
    },
    feltLedger: [
      {
        at: "2005-04-12T12:00:00.000Z",
        family: "mastery_itch",
        triggerKind: null,
        targetKind: "self",
        valence: "satisfied",
        strength: 0.62,
        channel: "lived",
        sourceRef: "ep_1",
      },
      {
        at: "2007-04-12T12:00:00.000Z",
        family: "standing",
        triggerKind: "competence",
        targetKind: "person",
        valence: "pressed",
        strength: 0.74,
        channel: "lived",
        sourceRef: "ep_unretained_9",
      },
    ],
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
    assert.equal(admA.identificationsAdmitted, 3);
    assert.equal(admA.viewsAdmitted, 3);
    assert.equal(admA.feltLedgerRowsAdmitted, 2);
    assert.equal(admA.livelihoodAdmitted, false, "admission leaves livelihood for Day-1 endogenous formLivelihood");
    assert.match(admA.startingSituationId ?? "", /^sit_/u, "admission establishes a fresh starting CurrentSituation");
    assert.match(admA.startingPlaceRef ?? "", /^wpl_/u, "starting situation sits at the admitted v4 home");
    assert.ok(typeof admA.startingBoundaryDueAt === "string", "admission arms the next lived boundary");

    // Verify full replay integrity and idempotent re-admission on the working copy
    const copyDriver = createSqliteStateInfraDriver({
      driverId: "genesis-lab-verify",
      scopes: { world_kernel: result.workingCopyPath },
    });
    const copyStorage = { infraDriver: copyDriver, stateScopeId: "world_kernel", initializeSchema: false };
    const ws = openWorldStore(copyStorage);
    const ids = openIdentityStore(copyStorage);
    const ms = openAutobiographicalMemoryStore(copyStorage);
    const es = openLivedExperienceStore(copyStorage);
    const lns = openLivedNowStore(copyStorage);
    const sls = openSituatedLifeStore(copyStorage);
    const sss = openSemanticStateStore(copyStorage);
    try {
      const startSit = lns.getCurrentSituation("thr_lab_001");
      assert.equal(startSit?.situationId, admA.startingSituationId);
      assert.equal(startSit?.location?.placeRef, admA.startingPlaceRef);
      const startBoundary = lns.inspectLivedBoundary("thr_lab_001");
      assert.equal(startBoundary?.situationId, admA.startingSituationId);
      assert.equal(startBoundary?.dueAt, admA.startingBoundaryDueAt);
      const replayed = ws.getThread("thr_lab_001");
      assert.equal(replayed.identity.birthDate, "1995-04-12");
      assert.match(replayed.currentState.selfModel, /Piassa/u);
      const currentMems = ms.listCurrentMemories("thr_lab_001");
      assert.equal(currentMems.length, 2);
      const memIds = new Set(currentMems.map((m) => m.memoryId));
      assert.ok(currentMems.some((m) => m.salience === 0.92), "legacy string core memory admitted at high salience");
      const numericMems = ms.listCurrentMemories("thr_lab_002");
      assert.equal(numericMems.length, 1);
      assert.equal(numericMems[0].salience, 0.78, "numeric Body salience is preserved verbatim without hardcoded override");
      assert.equal(numericMems[0].retentionState, "retained");
      assert.equal(es.listCurrentInterests("thr_lab_001").length, 2);
      assert.equal(es.listCurrentSkills("thr_lab_001").length, 1);
      assert.equal(es.getCurrentLivelihood("thr_lab_001"), null, "livelihood stays unset at entry so Day-1 formLivelihood runs endogenously");

      // Childhood identifications admitted into self_authored_identity / kind=identification
      const idView = ids.getCurrentIdentityView("thr_lab_001");
      const admittedIds = (idView.assertions ?? []).filter(
        (a) => a.domain === "self_authored_identity" && a.kind === "identification" && a.status === "current",
      );
      assert.equal(admittedIds.length, 3, "all three childhood identifications admitted");
      for (const assertion of admittedIds) {
        assert.equal(assertion.authorship.kind, "thread_self_authored");
        assert.equal(assertion.authorship.entityId, "thr_lab_001");
        assert.equal(assertion.visibility, "private");
        assert.equal(assertion.behavioralStatus, "candidate_causal");
        assert.equal(assertion.projectionClass, "self_model");
        assert.ok(assertion.sourceReferences.every((ref) => memIds.has(ref)), "sourceReferences map strictly to admitted memory IDs");
      }
      assert.deepEqual(IDENTITY_CONCERNS, IDENTIFICATION_CONCERNS, "world-kernel and birth-center concern enums stay aligned");
      const likeUncle = admittedIds.find((a) => a.claimPredicate?.predicate === "identifies_like");
      assert.equal(likeUncle?.claimPredicate?.object, "Uncle Tesfaye");
      assert.equal(likeUncle?.provenanceClass, "relational");
      assert.deepEqual(likeUncle?.concerns, ["work_and_craft"]);
      assert.equal(likeUncle?.sourceReferences.length, 1);
      const notLikeFather = admittedIds.find((a) => a.claimPredicate?.predicate === "identifies_not_like");
      assert.equal(notLikeFather?.claimPredicate?.object, "Father Bekele");
      assert.equal(notLikeFather?.provenanceClass, "upbringing_cultural");
      assert.deepEqual(notLikeFather?.concerns, ["promises_and_loyalty", "money_and_property"]);
      assert.equal(notLikeFather?.sourceReferences.length, 2);
      assert.match(notLikeFather?.meaning ?? "", /not my father, I keep my word/u, "semicolon sanitized to satisfy atomic claim discipline");
      const selfDeed = admittedIds.find((a) => a.claimPredicate?.predicate === "identifies_as");
      assert.equal(selfDeed?.claimPredicate?.object, "lived_self");
      assert.equal(selfDeed?.provenanceClass, "historical_experienced");
      assert.equal(selfDeed?.concerns, undefined, "pre-Q3 identifications without concerns remain valid with concerns omitted");
      const admittedViews = idView.assertions.filter((a) => a.domain === "self_authored_identity" && a.kind === "view");
      assert.equal(admittedViews.length, 3, "all grounded childhood views admitted as private self_authored_identity / view");
      assert.ok(admittedViews.every((a) => a.visibility === "private" && a.behavioralStatus === "candidate_causal"));
      const borrowView = admittedViews.find((a) => a.meaning.includes("borrows"));
      assert.equal(borrowView?.claimPredicate?.predicate, "shares_view_with");
      assert.equal(borrowView?.claimPredicate?.object, "Uncle Tesfaye");
      assert.equal(borrowView?.provenanceClass, "relational");
      assert.deepEqual(borrowView?.concerns, ["money_and_property", "family_and_care"]);
      assert.equal(borrowView?.sourceReferences.length, 1);
      const handsView = admittedViews.find((a) => a.meaning.includes("hands"));
      assert.equal(handsView?.claimPredicate?.predicate, "turns_from_view_of");
      assert.equal(handsView?.claimPredicate?.object, "Father Bekele");
      assert.equal(handsView?.provenanceClass, "relational");
      const ownView = admittedViews.find((a) => a.meaning.includes("Quiet alleys"));
      assert.equal(ownView?.claimPredicate?.predicate, "holds_view");
      assert.equal(ownView?.claimPredicate?.object, "lived_world");
      assert.equal(ownView?.provenanceClass, "historical_experienced");
      assert.equal(ids.verifyThreadIdentityIntegrity("thr_lab_001").ok, true);

      // Childhood felt ledger admitted with historical `at` preserved under `recorded_at >= lifeEpoch`,
      // sourceRef mapped to admitted memory ID where retained and kept as episode ID otherwise.
      const ledger = es.listFeltLedger("thr_lab_001", { before: "2026-12-21T00:00:00.000Z" });
      assert.equal(ledger.length, 2, "childhood felt ledger rows survive lifeEpoch clamp via recorded_at");
      assert.equal(ledger[0].at, "2005-04-12T12:00:00.000Z");
      assert.equal(ledger[0].family, "mastery_itch");
      assert.equal(ledger[0].valence, "satisfied");
      assert.equal(ledger[0].strength, 0.62);
      assert.ok(memIds.has(ledger[0].sourceRef), "retained episode sourceRef maps to admitted memory ID");
      assert.equal(ledger[1].at, "2007-04-12T12:00:00.000Z");
      assert.equal(ledger[1].family, "standing");
      assert.equal(ledger[1].triggerKind, "competence");
      assert.equal(ledger[1].sourceRef, "ep_unretained_9", "unretained episode keeps its episode ID");
      assert.equal(es.listFeltLedger("thr_lab_001", { before: "2006-01-01T00:00:00.000Z" }).length, 1);
      assert.throws(() => es.appendFeltLedgerRows("thr_lab_001", [{
        at: "2026-12-20T19:00:00.000Z", family: "trust", triggerKind: null, targetKind: "person",
        valence: "pressed", strength: 0.5, channel: "imagined", sourceRef: "img_1",
      }]), /never imagined/u);

      // Day-1 LivedNow boundary plans cleanly from the new v4 home with zero pre-epoch places
      const plannedPrompts = [];
      const livedNow = createLivedNowService({
        livedNowStore: lns,
        worldStore: ws,
        identityStore: ids,
        semanticStateStore: sss,
        memoryStore: ms,
        situatedLifeStore: sls,
        experienceStore: es,
        modelAdapter: {
          async invoke(req) {
            const ctx = req.input.concern.externalContext;
            plannedPrompts.push(req.input);
            const evRef = req.input.developedSelfEvidence?.selected?.[0]?.reference
              ?? req.input.developedSelfEvidence?.memory?.[0]?.reference ?? null;
            return {
              provenance: { provider: "stub", modelId: "stub-day1", providerRequestId: `req_${plannedPrompts.length}` },
              output: {
                result: {
                  stops: [{
                    startAt: ctx.horizon.startAt,
                    endAt: ctx.horizon.endAt,
                    physicalPlaceRef: ctx.startingPlaceRef,
                    mediatedContext: null,
                    activity: "Beginning the morning at home.",
                    outwardActivity: "at home",
                    wakefulness: "awake",
                    purpose: "Starting the day.",
                    companionRefs: [],
                    travelFromPrevious: "",
                  }],
                },
                evidenceRefs: evRef ? [evRef] : [],
              },
            };
          },
        },
      });
      const boundary = createLivedBoundaryProcess({
        livedNowStore: lns,
        livedNow,
        now: () => new Date(Date.parse(admA.startingBoundaryDueAt) + 1_000).toISOString(),
      });
      const tick = await boundary.runOnce();
      assert.equal(tick.results.every((r) => r.outcome === "advanced"), true, "all re-gen'd Threads advance on Day 1");
      assert.equal(plannedPrompts.length, 2, "both cohort Threads invoke Day-1 planning");
      assert.equal(plannedPrompts.some((p) => JSON.stringify(p).includes("per:plce_")), false, "no pre-epoch place leaks into Day-1 planning");
    } finally {
      sss.close?.();
      sls.close?.();
      lns.close?.();
      es.close?.();
      ms.close?.();
      ids.close?.();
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
    assert.equal(repeat.identificationsAdmitted, 0);
    assert.equal(repeat.viewsAdmitted, 0);
    assert.equal(repeat.feltLedgerRowsAdmitted, 0);
    assert.equal(repeat.startingPlaceRef, admA.startingPlaceRef);

    // Retraction cleanly revokes admitted identifications and views and clamps prior-epoch felt ledger without deleting rows
    const postRetract = retractThreadForPilotReGenesis({
      storage: copyStorage,
      threadId: "thr_lab_001",
      retractedAt: "2026-12-21T00:00:00.000Z",
    });
    assert.equal(postRetract.retracted.identityAssertions, 6);
    assert.equal(postRetract.retracted.feltLedgerRows, 2);
    assert.equal(postRetract.remainingCurrent.formativeIdentityAssertions, 0);
    assert.equal(postRetract.remainingCurrent.feltLedgerRows, 0);
    const rawCheck = new DatabaseSync(result.workingCopyPath);
    try {
      assert.equal(rawCheck.prepare("SELECT COUNT(*) AS n FROM thread_felt_ledger WHERE thread_id=?").get("thr_lab_001").n, 2);
      assert.throws(() => rawCheck.prepare("UPDATE thread_felt_ledger SET strength=0.1").run(), /append-only/u);
      assert.throws(() => rawCheck.prepare("DELETE FROM thread_felt_ledger").run(), /append-only/u);
    } finally {
      rawCheck.close();
    }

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
    const costWithDiskCache = summarizeBirthCost({
      calls: [
        { ...candidateA.usageCalls[0], fromDiskCache: true },
        { ...candidateA.usageCalls[1], fromDiskCache: false },
      ],
    });
    assert.equal(costWithDiskCache.calls, 2);
    assert.equal(costWithDiskCache.liveCalls, 1);
    assert.equal(costWithDiskCache.diskCachedCalls, 1);
    assert.ok(costWithDiskCache.liveUsd > 0 && costWithDiskCache.liveUsd < costWithDiskCache.usd);
    assert.equal(compareV3VsV4({ v3Cohort: result.v3Cohort, v4Characterizations: result.v4Characterizations }).v4.threads, 2);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("pilot_re_genesis append-only life epoch clears v3 Body history without deleting rows and preserves post-retraction v4 life", () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "fibre-re-genesis-body-"));
  const worldPath = path.join(dir, "world.sqlite");
  const storage = installedWorldStateStorage(worldPath);
  const worldStore = openWorldStore(storage);
  const memoryStore = openAutobiographicalMemoryStore(storage);
  const experienceStore = openLivedExperienceStore(storage);
  const livedNowStore = openLivedNowStore(storage);

  try {
    const retractedThread = structuredClone(MINA);
    retractedThread.threadId = "thr_regen_body_a";
    retractedThread.identity = { ...retractedThread.identity, name: SYNTHETIC_THREAD_ROSTER[0].name };
    const untouchedThread = structuredClone(MINA);
    untouchedThread.threadId = "thr_regen_body_b";
    untouchedThread.identity = { ...untouchedThread.identity, name: SYNTHETIC_THREAD_ROSTER[1].name };
    worldStore.seedThread(retractedThread);
    worldStore.seedThread(untouchedThread);

    const v3At = "2026-12-20T18:00:00.000Z";
    const v3Earlier = "2026-12-20T15:00:00.000Z";
    const v3Earlier2 = "2026-12-20T16:30:00.000Z";

    // Seed v3 Body history on both Threads: repeated ground, weariness, book, open question, knowledge, and regard.
    for (const tid of [retractedThread.threadId, untouchedThread.threadId]) {
      experienceStore.recordEngagementReading({
        threadId: tid,
        reading: "nothing_new",
        sourceKind: "turn",
        sourceRef: `enc_v3_1_${tid}`,
        at: v3Earlier,
      });
      experienceStore.recordEngagementReading({
        threadId: tid,
        reading: "nothing_new",
        sourceKind: "turn",
        sourceRef: `enc_v3_2_${tid}`,
        at: v3Earlier2,
      });
      experienceStore.recordEngagementReading({
        threadId: tid,
        reading: "nothing_new",
        sourceKind: "turn",
        sourceRef: `enc_v3_3_${tid}`,
        at: "2026-12-20T17:30:00.000Z",
      });
      experienceStore.recordRepeatedGround({
        threadId: tid,
        at: "2026-12-20T17:35:00.000Z",
        centreRef: `enc_v3_3_${tid}`,
        vector: encodeMeaning([1, 0, 0, 0]),
        name: "questioning captions that claim unsupported causes",
      });
      experienceStore.recordThreadReading({
        threadId: tid,
        workRef: "gutenberg:5827",
        holdingRef: "hld_v3_book_001",
        title: "The Problems of Philosophy",
        nextByte: 4200,
        status: "reading",
        at: v3Earlier2,
      });
      experienceStore.recordReadingQuestions({
        threadId: tid,
        workRef: "gutenberg:5827",
        sittingId: `sit_v3_${tid}`,
        at: v3Earlier2,
        opened: [{ question: "How much of a public world can be warranted from knowable relations?", about: ["relations"] }],
      });
      experienceStore.recordKnowledge({
        threadId: tid,
        learning: "discovery",
        subjects: [{ key: "epistemology", subject: "Theory of knowledge" }],
        sourceKind: "book",
        sourceRef: "gutenberg:5827",
        at: v3Earlier2,
      });
      experienceStore.recordPerceivedRegard({
        regardId: `reg_v3_${tid}`,
        threadId: tid,
        personThreadId: tid === retractedThread.threadId ? untouchedThread.threadId : retractedThread.threadId,
        act: "credited",
        actorThreadId: tid === retractedThread.threadId ? untouchedThread.threadId : retractedThread.threadId,
        account: "Credited my caption critique.",
        evidenceRefs: [`exp_v3_${tid}`],
        sourceRef: `con_v3_${tid}`,
        asOf: v3Earlier,
      });
    }

    const fakeSituation = (tid, at) => ({
      situationId: `sit_now_${tid}_${at}`,
      threadId: tid,
      establishedAt: at,
      location: { kind: "place", placeRef: "wpl_test_addis" },
      activity: "sitting quietly",
      wakefulness: "awake",
      participantRefs: [tid],
      evidenceRefs: [`evt_${tid}`],
    });

    // Before retraction: v3 repeated ground, book, and open question all reach feltSocialBody.
    const preFrame = livedRegulationForLivedHistory({
      thread: worldStore.getThread(retractedThread.threadId),
      livedNowStore,
      currentSituation: fakeSituation(retractedThread.threadId, v3At),
      experienceStore,
      memoryStore,
      asOf: v3At,
    });
    const preText = feltSocialBody(preFrame).join("\n");
    assert.match(preText, /questioning captions that claim unsupported causes/u, "v3 repeated ground is felt before retraction");
    assert.match(preText, /The Problems of Philosophy/u, "v3 book and closure question are felt before retraction");

    // Append-only retraction on Thread A only.
    const receipt = retractThreadForPilotReGenesis({
      storage,
      threadId: retractedThread.threadId,
      retractedAt: "2026-12-21T00:00:00.000Z",
      reason: PILOT_RE_GENESIS_REASON,
    });
    assert.equal(receipt.retracted.lifeEpoch, 1);
    assert.equal(receipt.retracted.repeatedGround, 1);
    assert.equal(receipt.retracted.readings, 1);
    assert.equal(receipt.retracted.heldReadingQuestions, 1);
    assert.equal(receipt.retracted.engagementReadings, 3);
    assert.equal(receipt.retracted.perceivedRegard, 1);
    assert.equal(receipt.retracted.knowledgeSubjects, 1);
    assert.equal(Object.values(receipt.remainingCurrent).reduce((a, b) => a + b, 0), 0);

    // Zero deletes & append-only triggers on thread_life_epochs.
    const raw = new DatabaseSync(worldPath);
    try {
      assert.equal(raw.prepare("SELECT COUNT(*) AS n FROM thread_engagement_readings WHERE thread_id=?").get(retractedThread.threadId).n, 3);
      assert.equal(raw.prepare("SELECT COUNT(*) AS n FROM thread_repeated_ground WHERE thread_id=?").get(retractedThread.threadId).n, 1);
      assert.equal(raw.prepare("SELECT COUNT(*) AS n FROM thread_readings WHERE thread_id=?").get(retractedThread.threadId).n, 1);
      assert.equal(raw.prepare("SELECT COUNT(*) AS n FROM thread_reading_questions WHERE thread_id=?").get(retractedThread.threadId).n, 1);
      assert.equal(raw.prepare("SELECT COUNT(*) AS n FROM thread_happenings WHERE thread_id=?").get(retractedThread.threadId).n, 1);
      assert.equal(raw.prepare("SELECT COUNT(*) AS n FROM thread_knowledge_events WHERE thread_id=?").get(retractedThread.threadId).n, 1);
      assert.throws(() => raw.prepare("UPDATE thread_life_epochs SET reason='mutated'").run(), /append-only/u);
      assert.throws(() => raw.prepare("DELETE FROM thread_life_epochs").run(), /append-only/u);
    } finally {
      raw.close();
    }

    // After retraction: Thread A's Body has zero v3 repeated ground, book, closure question, or weariness —
    // even when evaluated at the snapshot's last v3 situation timestamp (decision-probe.mjs case).
    const postFrameA = livedRegulationForLivedHistory({
      thread: worldStore.getThread(retractedThread.threadId),
      livedNowStore,
      currentSituation: fakeSituation(retractedThread.threadId, v3At),
      experienceStore,
      memoryStore,
      asOf: v3At,
    });
    const postTextA = postFrameA ? feltSocialBody(postFrameA).join("\n") : "";
    assert.doesNotMatch(postTextA, /questioning captions/u, "v3 repeated ground does not survive retraction");
    assert.doesNotMatch(postTextA, /Problems of Philosophy/u, "v3 book and closure question do not survive retraction");
    assert.doesNotMatch(postTextA, /had enough/u, "v3 weariness does not survive retraction");

    // Non-retracted Thread B keeps 100% of its lived Body history untouched.
    const postFrameB = livedRegulationForLivedHistory({
      thread: worldStore.getThread(untouchedThread.threadId),
      livedNowStore,
      currentSituation: fakeSituation(untouchedThread.threadId, v3At),
      experienceStore,
      memoryStore,
      asOf: v3At,
    });
    const postTextB = feltSocialBody(postFrameB).join("\n");
    assert.match(postTextB, /questioning captions that claim unsupported causes/u, "non-retracted Thread retains its Body");
    assert.match(postTextB, /The Problems of Philosophy/u, "non-retracted Thread retains its reading");

    // Post-retraction v4 lived records (>= epoch) register normally on Thread A.
    const v4At = "2026-12-21T09:00:00.000Z";
    experienceStore.recordThreadReading({
      threadId: retractedThread.threadId,
      workRef: "wiki:addis-radios",
      holdingRef: "hld_v4_book_001",
      title: "Shortwave Radio Repair",
      nextByte: 1200,
      status: "reading",
      at: "2026-12-21T08:00:00.000Z",
    });
    experienceStore.recordReadingQuestions({
      threadId: retractedThread.threadId,
      workRef: "wiki:addis-radios",
      sittingId: "sit_v4_a",
      at: "2026-12-21T08:00:00.000Z",
      opened: [{ question: "Why does the tuning coil drift when warm?", about: ["tuning coil"] }],
    });
    const v4FrameA = livedRegulationForLivedHistory({
      thread: worldStore.getThread(retractedThread.threadId),
      livedNowStore,
      currentSituation: fakeSituation(retractedThread.threadId, v4At),
      experienceStore,
      memoryStore,
      asOf: v4At,
    });
    const v4TextA = feltSocialBody(v4FrameA).join("\n");
    assert.match(v4TextA, /Shortwave Radio Repair/u, "post-retraction v4 book reaches Body normally");
    assert.match(v4TextA, /tuning coil drift/u, "post-retraction v4 closure question reaches Body normally");
    assert.doesNotMatch(v4TextA, /Problems of Philosophy/u, "v3 book stays excluded alongside active v4 life");

    // Repeat retraction with no new records is idempotent when called at a later timestamp.
    const repeat = retractThreadForPilotReGenesis({
      storage,
      threadId: retractedThread.threadId,
      retractedAt: "2026-12-21T10:00:00.000Z",
    });
    assert.equal(repeat.retracted.readings, 1);
    const repeatAgain = retractThreadForPilotReGenesis({
      storage,
      threadId: retractedThread.threadId,
      retractedAt: "2026-12-21T10:05:00.000Z",
    });
    assert.equal(repeatAgain.retracted.lifeEpoch, 0, "repeat retraction with empty active Body inserts no redundant epoch");
  } finally {
    livedNowStore.close();
    experienceStore.close?.();
    memoryStore.close?.();
    worldStore.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
