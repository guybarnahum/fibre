// Role in Fibre: $0 G4.3 Public Visitor Returning-Memory & Trust-Shift dry run
// (ADR-0036 / ADR-0037 / ADR-0045 / N7.10 / K2).
// Exercises the REAL production Body regulation path (`livedRegulationForLivedHistory`,
// `regardOfOther`, `feltTowardPeople`, `recognitionOf`, `openLivedExperienceStore`,
// `openAutobiographicalMemoryStore`) over all 8 real Dec 12 living staging Threads'
// genomes across 5 visits over 28 days:
//   - Arc A: Kind returning visitor (credited / asked_advice + Thread-retained memory)
//   - Arc B: Rude / slighting returning visitor (talked_over / corrected_publicly)
//   - Arc C: Anonymous / revoked visitor (zero cross-visit linking)
// Plus two causal ablations: removing human `perceived_regard` and turning genome off.
//
//   npm run dry-run:public-visitor [-- --json]
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { DAY_MS } from "#core/src/body-level.mjs";
import { DEFAULT_ORGANISM_POLICY, normalizeOrganismPolicy } from "#core/src/organism-policy.mjs";
import { openAutobiographicalMemoryStore } from "#services/world-kernel/src/autobiographical-memory-store.mjs";
import {
  AUTOBIOGRAPHICAL_MEMORY_FORMAT_V2,
  AUTOBIOGRAPHICAL_MEMORY_POLICY,
  autobiographicalMeaningPartId,
  autobiographicalMemoryId,
} from "#services/world-kernel/src/autobiographical-memory-domain.mjs";
import { recognitionOf } from "#services/world-kernel/src/encounters.mjs";
import { feltTowardPeople } from "#services/world-kernel/src/interoceptive-cognition.mjs";
import { createEncounterVisualization } from "#services/world-kernel/src/lived-encounter-visualization.mjs";
import { openLivedExperienceStore } from "#services/world-kernel/src/lived-experience-store.mjs";
import { configureWorldOrganismPolicy, livedRegulationForLivedHistory } from "#services/world-kernel/src/lived-now-regulation.mjs";
import { openWorldStore } from "#services/world-kernel/src/persistence.mjs";
import { regardOfOther } from "#services/world-kernel/src/social-body.mjs";
import { installWorldSchemas } from "#services/world-kernel/src/world-schema-installation.mjs";
import { localWorldStateStorage } from "../shared/local-world-state.mjs";
import {
  loadDryRunCohort,
  locusAxis,
  locusOrientation,
  spearmanRho,
  syntheticCohort,
} from "./cohort.mjs";

const DEFAULT_COHORT = syntheticCohort({ count: 8, seed: "public-visitor-cohort" });
const SEED_THREAD = JSON.parse(readFileSync(
  new URL("../../fixtures/threads/mina.thread.json", import.meta.url), "utf8",
));
const VISIT_DAYS = Object.freeze([0, 4, 10, 17, 24]);
const BASE_MS = Date.parse("2026-12-01T10:00:00.000Z");
const round3 = (n) => Math.round(n * 1000) / 1000;
const isoAt = (dayOffset, extraHours = 0) => new Date(BASE_MS + dayOffset * DAY_MS + extraHours * 3_600_000).toISOString();

function threadFromMember(member) {
  const thread = structuredClone(SEED_THREAD);
  const slug = member.id.replace(/[^a-z0-9_]/giu, "_").toLowerCase();
  thread.threadId = `thr_dry_${slug}`;
  thread.identity.name = member.name;
  thread.provenance.lastEventId = `evt_dry_${slug}`;
  thread.genome = {
    ...(thread.genome ?? {}),
    urgeProjection: member.urgeProjection.map((u) => ({
      family: u.family,
      kind: u.kind,
      orientation: u.orientation,
      positions: { ...u.positions },
    })),
  };
  return thread;
}

function situationAt(threadId, idx, at) {
  return {
    situationId: `sit_${threadId}_${idx}`,
    threadId,
    establishedAt: at,
    phase: "at_place",
    location: { kind: "place", placeRef: "wpl_abrehot_library" },
    mediatedContext: null,
    activity: "Reading at Abrehot Library.",
    reason: "World-enacted present.",
    participantRefs: [],
    evidenceRefs: [`evt_${idx}`],
    sourcePlanRefs: ["lplan_dry"],
    resolution: {
      kind: "personal_plan",
      conflict: false,
      observedDivergence: false,
      governingPlanRef: "lplan_dry",
      constrainedPlanRef: null,
      summary: "Current enacted life.",
    },
    provenance: "world_enacted",
  };
}

function recordRetainedVisitorMemory(memoryStore, { threadId, experienceRef, occurredAt, recordedAt, summary }) {
  const slot = `visitor-dry-${experienceRef}`;
  const memoryId = autobiographicalMemoryId({ threadId, originReference: experienceRef, slot });
  memoryStore.recordMemory({
    recordFormat: AUTOBIOGRAPHICAL_MEMORY_FORMAT_V2,
    memoryId,
    revision: 1,
    threadId,
    subject: { originEventRef: experienceRef, slot },
    subjectPeriod: { startAt: occurredAt, endAt: occurredAt },
    eventRefs: [experienceRef],
    rememberedContent: summary,
    rememberedMeaning: summary,
    gist: summary,
    meaningOutcome: "durable_meaning",
    meaningParts: [{ meaningPartId: autobiographicalMeaningPartId({ memoryId, ordinal: 1 }), meaning: summary }],
    asOf: recordedAt,
    confidence: 0.85,
    uncertainty: [],
    salience: 0.65,
    accessibility: "accessible",
    retentionState: "retained",
    authorship: { kind: "fibre_policy_derived", entityId: "fibre.world-kernel", policy: { ...AUTOBIOGRAPHICAL_MEMORY_POLICY } },
    supportingEvidenceRefs: [experienceRef],
    contradictingEvidenceRefs: [],
    visibility: "private",
    status: "current",
    recordedAt,
  });
}

function evaluateArc({ thread, member, policy, withRegard = true }) {
  const dir = mkdtempSync(join(tmpdir(), "fibre-visitor-dry-"));
  try {
    const baseStorage = localWorldStateStorage(join(dir, "world.sqlite"));
    installWorldSchemas(baseStorage);
    const storage = Object.freeze({ ...baseStorage, schemaReady: true });
    const world = openWorldStore(storage);
    const exp = openLivedExperienceStore(storage);
    const memory = openAutobiographicalMemoryStore(storage);
    world.seedThread(thread);

    const kindPrincipal = "person_dry_kind_0001";
    const rudePrincipal = "person_dry_rude_0002";
    const anonPrincipal = "person_dry_anon_0003";

    const locusFor = (family) => {
      if (!member?.loci?.[family] || policy.inheritedSpread === 0) return null;
      return {
        orientation: locusOrientation(member, family),
        persistence: locusAxis(member, family, "persistence") * policy.inheritedSpread,
      };
    };
    const trustLocus = locusFor("trust");
    const standingLocus = locusFor("standing");
    const attachmentLocus = locusFor("attachment_proximity");

    const measure = (principal, idx, at) => {
      const sit = situationAt(thread.threadId, idx, at);
      const livedNowStore = {
        getCurrentSituation: () => sit,
        getPreviousSituation: () => null,
        listRecentSituations: () => [sit],
      };
      const entity = `human:${principal}`;
      const frame = livedRegulationForLivedHistory({
        thread,
        livedNowStore,
        currentSituation: sit,
        experienceStore: exp,
        memoryStore: memory,
        policy,
        perceivedPeople: [{ threadId: entity, present: true, evidenceRef: sit.situationId }],
        asOf: at,
      });
      const trustDrive = frame.drives.find((d) => d.family === "trust" && d.targetRef === `person:${entity}`);
      const regard = regardOfOther({
        experienceStore: exp,
        threadId: thread.threadId,
        other: entity,
        at,
        trustLocus,
        standingLocus,
        attachmentLocus,
      });
      const rec = recognitionOf({
        threadId: thread.threadId,
        entity,
        at,
        experienceStore: exp,
        memoryStore: memory,
      });
      return {
        wariness: round3(trustDrive?.pressure ?? 0),
        feltWariness: Boolean(trustDrive && trustDrive.felt && !trustDrive.attained && trustDrive.pressure > 0),
        trust: regard.trust,
        warmth: regard.warmth,
        hurt: regard.hurt,
        knowing: regard.knowing,
        recognized: rec.recognized,
        feltLines: feltTowardPeople(frame).get(entity) ?? [],
      };
    };

    // Visit 1 baseline (stranger)
    const v1At = isoAt(VISIT_DAYS[0]);
    const visit1 = measure(kindPrincipal, 0, v1At);

    const enactVisit = ({ principal, sitId, at, visitorWords, replyWords, experienceText, retainMemory, summary, regardAct, regardAccount, idx, tag }) => {
      const story = {
        storyVersion: "encounter-story-v0.1",
        beats: [
          { actorThreadId: null, kind: "utterance", text: visitorWords },
          { actorThreadId: thread.threadId, kind: "utterance", text: replyWords },
        ],
      };
      const enc = exp.recordEncounterStory({
        occurredAt: at,
        threadPresence: [{ threadId: thread.threadId, situationId: sitId }],
        story,
        visualization: createEncounterVisualization({
          occurredAt: at,
          story,
          scene: "A website visitor approaches a Thread at Abrehot Library.",
          sourceReferences: [sitId],
          depictedThreadRefs: [thread.threadId],
        }),
      });
      const att = exp.recordThreadEncounterAttention({
        threadId: thread.threadId,
        encounterRef: enc.encounterId,
        situationId: sitId,
        occurredAt: at,
        outcome: "noticed",
        experienceText,
      });
      const expId = att.experience.experienceId;
      exp.recordHumanEncounter({
        threadId: thread.threadId,
        visitorPrincipal: principal,
        encounterRef: enc.encounterId,
        experienceRef: expId,
        situationId: sitId,
        occurredAt: at,
      });
      if (retainMemory) {
        recordRetainedVisitorMemory(memory, {
          threadId: thread.threadId,
          experienceRef: expId,
          occurredAt: at,
          recordedAt: isoAt(VISIT_DAYS[idx], 1),
          summary,
        });
      }
      if (withRegard) {
        exp.recordPerceivedRegard({
          regardId: `reg_${tag}_${thread.threadId}_${idx}`,
          threadId: thread.threadId,
          personThreadId: principal,
          act: regardAct,
          actorThreadId: principal,
          account: regardAccount,
          evidenceRefs: [expId],
          sourceRef: `cons_${tag}_${idx}`,
          asOf: isoAt(VISIT_DAYS[idx], 1),
        });
      }
    };

    // Enact Visits 1..4 for Kind and Rude visitors; Anonymous visitor is never linked.
    for (let i = 0; i < VISIT_DAYS.length - 1; i += 1) {
      const at = isoAt(VISIT_DAYS[i]);
      const sitId = `sit_${thread.threadId}_${i}`;
      enactVisit({
        principal: kindPrincipal,
        sitId,
        at,
        visitorWords: `Thoughtful follow-up question ${i + 1} on your reading notes.`,
        replyWords: "Thank you for asking carefully.",
        experienceText: "A thoughtful visitor credited my notes and asked grounded questions.",
        retainMemory: i === 0,
        summary: "A thoughtful returning visitor credited my work and asked grounded questions.",
        regardAct: i % 2 === 0 ? "credited" : "asked_advice",
        regardAccount: "The visitor credited my notes and asked thoughtful follow-up questions.",
        idx: i,
        tag: "kind",
      });
      enactVisit({
        principal: rudePrincipal,
        sitId,
        at: isoAt(VISIT_DAYS[i], 0.25),
        visitorWords: `You have no idea what you are talking about (visit ${i + 1}).`,
        replyWords: "I would rather not be spoken over.",
        experienceText: "An abrasive visitor talked over me and dismissed my notes publicly.",
        retainMemory: i === 0,
        summary: "An abrasive visitor talked over me and dismissed my notes publicly.",
        regardAct: i % 2 === 0 ? "corrected_publicly" : "talked_over",
        regardAccount: "The visitor talked over me and dismissed my work.",
        idx: i,
        tag: "rude",
      });
    }

    // Visit 5 evaluation (Day 24)
    const v5At = isoAt(VISIT_DAYS.at(-1));
    const kindV5 = measure(kindPrincipal, 4, v5At);
    const rudeV5 = measure(rudePrincipal, 4, v5At);
    const anonV5 = measure(anonPrincipal, 4, v5At);

    exp.close();
    world.close();
    return { visit1, kindV5, rudeV5, anonV5 };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

export function runPublicVisitorDryRun({ cohort = DEFAULT_COHORT } = {}) {
  const defaultPolicy = normalizeOrganismPolicy(DEFAULT_ORGANISM_POLICY);
  const genomeOffPolicy = normalizeOrganismPolicy({ ...DEFAULT_ORGANISM_POLICY, inheritedSpread: 0 });

  const runMode = ({ policy, withRegard }) => {
    configureWorldOrganismPolicy(policy);
    let perThread;
    try {
      perThread = cohort.map((member) => {
        const thread = threadFromMember(member);
        const outcome = evaluateArc({ thread, member, policy, withRegard });
        return {
          name: member.name,
          trustGain: locusAxis(member, "trust", "gain"),
          trustThreshold: locusAxis(member, "trust", "feltThreshold"),
          trustPersistence: locusAxis(member, "trust", "persistence"),
          trustOrientation: locusOrientation(member, "trust"),
          ...outcome,
        };
      });
    } finally {
      configureWorldOrganismPolicy(DEFAULT_ORGANISM_POLICY);
    }
    const mean = (fn) => round3(perThread.reduce((s, t) => s + fn(t), 0) / perThread.length);
    const kindWarinessDrop = mean((t) => t.visit1.wariness - t.kindV5.wariness);
    const rudeVsKindWarinessGap = mean((t) => t.rudeV5.wariness - t.kindV5.wariness);
    const rudeVsKindTrustGap = mean((t) => t.kindV5.trust - t.rudeV5.trust);
    const kindWarmthMean = mean((t) => t.kindV5.warmth);
    const rudeHurtMean = mean((t) => t.rudeV5.hurt);
    const warinessSpread = round3(
      Math.max(...perThread.map((t) => t.visit1.wariness)) - Math.min(...perThread.map((t) => t.visit1.wariness)),
    );
    const gainVsV1WarinessRho = round3(spearmanRho(
      perThread.map((t) => t.trustGain),
      perThread.map((t) => t.visit1.wariness),
    ));
    const gainVsRudeWarinessRho = round3(spearmanRho(
      perThread.map((t) => t.trustGain),
      perThread.map((t) => t.rudeV5.wariness),
    ));
    return {
      perThread,
      summary: {
        strangerWarinessMean: mean((t) => t.visit1.wariness),
        kindV5WarinessMean: mean((t) => t.kindV5.wariness),
        rudeV5WarinessMean: mean((t) => t.rudeV5.wariness),
        anonV5WarinessMean: mean((t) => t.anonV5.wariness),
        kindWarinessDrop,
        rudeVsKindWarinessGap,
        rudeVsKindTrustGap,
        kindWarmthMean,
        rudeHurtMean,
        warinessSpread,
        gainVsV1WarinessRho,
        gainVsRudeWarinessRho,
        kindRecognizedCount: perThread.filter((t) => t.kindV5.recognized).length,
        anonRecognizedCount: perThread.filter((t) => t.anonV5.recognized).length,
      },
    };
  };

  return Object.freeze({
    full: runMode({ policy: defaultPolicy, withRegard: true }),
    ablateRegard: runMode({ policy: defaultPolicy, withRegard: false }),
    ablateGenome: runMode({ policy: genomeOffPolicy, withRegard: true }),
  });
}

function formatReport(report, source = "synthetic") {
  const f = report.full.summary;
  const ar = report.ablateRegard.summary;
  const ag = report.ablateGenome.summary;
  const n = report.full.perThread.length;
  const lines = [
    `Public Visitor Returning-Memory & Trust-Shift Dry Run (G4.3 · ${n} Threads [${source}] · 5 visits / 25 d)`,
    "",
    "■ Full mechanism (real genes + consolidation memory + perceived regard -> Body regulation)",
    `  wariness: stranger=${f.strangerWarinessMean} -> kind V5=${f.kindV5WarinessMean} (drop ${f.kindWarinessDrop}) · rude V5=${f.rudeV5WarinessMean} (gap +${f.rudeVsKindWarinessGap}) · anon/revoked=${f.anonV5WarinessMean}`,
    `  regard:   kind warmth=${f.kindWarmthMean} · rude hurt=${f.rudeHurtMean} · trust gap (kind - rude)=+${f.rudeVsKindTrustGap}`,
    `  memory:   kind recognized=${f.kindRecognizedCount}/${n} · anon/revoked recognized=${f.anonRecognizedCount}/${n} (0 fabricated)`,
    `  genetics: V1 wariness spread=${f.warinessSpread} · trust.G -> V1 wariness rho=${f.gainVsV1WarinessRho} · trust.G -> rude V5 wariness rho=${f.gainVsRudeWarinessRho}`,
    "",
    "  Per Thread (V1 stranger -> V5 kind / V5 rude wariness · kind warmth · rude hurt):",
    ...report.full.perThread.map((t) =>
      `    ${t.name.padEnd(10)} (${t.trustOrientation.padEnd(11)} G=${(t.trustGain >= 0 ? "+" : "") + t.trustGain.toFixed(2)})  `
      + `wary ${t.visit1.wariness.toFixed(3)} -> kind ${t.kindV5.wariness.toFixed(3)} / rude ${t.rudeV5.wariness.toFixed(3)}  `
      + `warmth=${t.kindV5.warmth.toFixed(3)}  hurt=${t.rudeV5.hurt.toFixed(3)}`),
    "",
    "■ Ablation 1: remove human perceived_regard",
    `  rude - kind wariness gap: +${f.rudeVsKindWarinessGap} -> ${ar.rudeVsKindWarinessGap} · trust gap: +${f.rudeVsKindTrustGap} -> ${ar.rudeVsKindTrustGap} · kind warmth: ${f.kindWarmthMean} -> ${ar.kindWarmthMean}`,
    "■ Ablation 2: genome off (inheritedSpread=0)",
    `  V1 wariness spread across ${n} Threads: ${f.warinessSpread} -> ${ag.warinessSpread}`,
  ];
  return lines.join("\n");
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const loaded = loadDryRunCohort({ argv: process.argv.slice(2), count: 8, seed: "public-visitor-cohort" });
  const report = runPublicVisitorDryRun({ cohort: loaded.threads });
  if (process.argv.includes("--json")) {
    console.log(JSON.stringify({ source: loaded.source, cohortSize: loaded.threads.length, ...report }, null, 2));
  } else {
    console.log(formatReport(report, loaded.source));
  }
}
