// Read-only local exporter turning any World snapshot or world:fast-forward
// rehearsal into JSON bundles for Admin Dashboard's God's-View & KPI Cockpit:
//   - society-bundle.json  -> /society (Swimlane, N x N Social Matrix, G3 Divergence)
//   - rehearsal-ab.json    -> /lab/rehearsals (when --against <control> is supplied)
//   - goal-score.json      -> /goals & / Cockpit (with (R) rehearsal tagging)
//
// Zero staging Durable Object reads: operates strictly on local .fibre/ files.
//
//   npm run world:cockpit-export -- [--snapshot <file> | --run <dir> [--against <control dir>]] [--hours 48] [--out <dir>]
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath, pathToFileURL } from "node:url";

import { localWorldStateStorage } from "../shared/local-world-state.mjs";
import { openLivedNowInspectionStore } from "../../services/world-kernel/src/lived-now-store.mjs";
import { openLivedExperienceInspectionStore } from "../../services/world-kernel/src/lived-experience-store.mjs";
import { regardOf } from "../../services/world-kernel/src/social-body.mjs";
import { socialBodyLoci } from "../../services/world-kernel/src/lived-now-regulation.mjs";
import { ambienceComparison, readWorldRun } from "./world-run-readout.mjs";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const HOUR_MS = 3_600_000;
const USAGE = "usage: world:cockpit-export -- [--snapshot <file> | --run <dir> [--against <control dir>]] [--hours 48] [--out <dir>]";

const round2 = (value) => Math.round(value * 100) / 100;
const pct = (part, of) => (of > 0 ? round2((100 * part) / of) : 0);

function crowdingBucket(crowding, isHome, phase) {
  if (phase === "in_transit") return "transit";
  if (isHome) return "home";
  const value = String(crowding ?? "").toLowerCase();
  if (value === "busy" || value === "crowded") return "busy";
  if (value === "some" || value === "moderate") return "moderate";
  if (value === "quiet" || value === "empty" || value === "few") return "quiet";
  return "public";
}

// Build a complete society-overview JSON bundle directly from a read-only
// local world.sqlite copy (snapshot or rehearsal). Unmeasured fields stay null;
// if social-friction.json is supplied from the G4.1 reader, encounter tone and
// per-pair frictionPct are populated from its measured counts.
export function buildSocietyBundleFromSqlite({ path, from, to, label = "Local World", rehearsal = false, runId = null, captures = [], modelCalls = [], socialFriction = null }) {
  const run = readWorldRun({ path, from, to, captures, modelCalls });
  const db = new DatabaseSync(path, { readOnly: true });
  const storage = { ...localWorldStateStorage(path, { driverId: "sqlite-cockpit-export" }), schemaReady: true };
  const lived = openLivedNowInspectionStore(storage);
  const experience = openLivedExperienceInspectionStore(storage);

  try {
    const fromMs = Date.parse(from);
    const toMs = Date.parse(to);
    const hours = Math.max(1, Math.round((toMs - fromMs) / HOUR_MS));
    const names = new Map(run.living.map((t) => [t.threadId, t.name]));
    const threadsById = new Map();
    for (const row of db.prepare("SELECT thread_id, state_json FROM threads").all()) {
      threadsById.set(row.thread_id, JSON.parse(row.state_json));
    }

    const ambStmt = db.prepare(`SELECT ambience_json FROM world_ambience_records
      WHERE thread_id=? AND situation_id=? ORDER BY at DESC LIMIT 1`);
    const sitStmt = db.prepare(`SELECT situation_id, established_at, record_json FROM current_situation_records
      WHERE thread_id=? AND established_at<=? ORDER BY established_at`);
    const readingStmt = db.prepare(`SELECT last_read_at AS at, work_ref AS ref, title FROM thread_readings
      WHERE thread_id=? AND last_read_at>? AND last_read_at<=? ORDER BY last_read_at`);
    const storyStmt = db.prepare(`SELECT DISTINCT s.encounter_id, s.occurred_at, s.story_json
      FROM thread_encounter_story_timeline t
      JOIN encounter_story_records s ON s.encounter_id=t.encounter_ref
      WHERE t.occurred_at>? AND t.occurred_at<=? ORDER BY s.occurred_at`);

    const encounters = [];
    const seenEncounters = new Set();
    const pairApproaches = new Map();

    for (const row of storyStmt.all(from, to)) {
      if (seenEncounters.has(row.encounter_id)) continue;
      seenEncounters.add(row.encounter_id);
      const story = JSON.parse(row.story_json);
      const beats = Array.isArray(story.beats) ? story.beats : [];
      const participants = [...new Set(beats.map((b) => b.actorThreadId).filter((id) => typeof id === "string" && names.has(id)))];
      if (participants.length >= 2) {
        const firstActor = beats.find((b) => typeof b.actorThreadId === "string" && names.has(b.actorThreadId))?.actorThreadId ?? participants[0];
        for (const other of participants) {
          if (other === firstActor) continue;
          const key = `${firstActor}->${other}`;
          pairApproaches.set(key, (pairApproaches.get(key) ?? 0) + 1);
        }
        const firstText = beats.find((b) => typeof b.text === "string" && b.text.trim())?.text ?? "Admitted encounter";
        const placeRef = story.placeRef ?? story.location?.placeRef ?? null;
        const venue = placeRef ? lived.getWorldPlace(participants[0], placeRef, { required: false }) : null;
        const scored = socialFriction?.encounters?.[row.encounter_id] ?? null;
        const tone = scored && Number(scored.turns) > 0
          ? (Number(scored.friction) > 0 ? "friction" : "no_friction")
          : null;
        encounters.push({
          id: row.encounter_id,
          at: row.occurred_at,
          participants,
          actors: participants,
          placeRef,
          placeName: venue?.displayName ?? placeRef ?? "Shared venue",
          summary: firstText.slice(0, 200),
          tone,
          frictionTurns: scored && Number.isFinite(Number(scored.friction)) ? Number(scored.friction) : null,
          scoredTurns: scored && Number.isFinite(Number(scored.turns)) ? Number(scored.turns) : null,
          turns: beats.filter((b) => b.kind === "utterance" || b.kind === "action").length,
        });
      }
    }

    const lanes = run.living.map((thread) => {
      const allSits = sitStmt.all(thread.threadId, to)
        .filter((row, idx, arr) => idx + 1 >= arr.length || arr[idx + 1].established_at > from);
      const blocks = [];
      for (let i = 0; i < allSits.length; i += 1) {
        const row = allSits[i];
        const sit = JSON.parse(row.record_json);
        const startMs = Math.max(fromMs, Date.parse(row.established_at));
        const endMs = Math.min(toMs, i + 1 < allSits.length ? Date.parse(allSits[i + 1].established_at) : toMs);
        if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs) continue;
        const placeRef = sit.location?.kind === "place" ? sit.location.placeRef : null;
        const place = placeRef ? lived.getWorldPlace(thread.threadId, placeRef, { required: false }) : null;
        const isHome = (place?.physicalVenue ?? null) === null;
        const ambRow = ambStmt.get(thread.threadId, row.situation_id);
        const amb = ambRow ? JSON.parse(ambRow.ambience_json) : null;
        blocks.push({
          id: row.situation_id,
          startAt: new Date(startMs).toISOString(),
          endAt: new Date(endMs).toISOString(),
          placeRef,
          placeName: place?.displayName ?? (isHome ? "Home" : placeRef ?? "Place"),
          bucket: crowdingBucket(amb?.crowding, isHome, sit.phase),
          ambience: amb,
          kind: sit.phase ?? "at_place",
        });
      }

      const markers = [];
      for (const r of readingStmt.all(thread.threadId, from, to)) {
        markers.push({
          id: `read_${thread.threadId}_${r.at}`,
          at: r.at,
          kind: "reading",
          placeName: "",
          label: `Read: ${r.title ?? r.ref ?? "book"}`,
        });
      }
      // Regard slights as stressor markers (for G5.2 visibility)
      const recentRegard = experience.listRecentPerceivedRegard?.(thread.threadId, { before: to, limit: 64 }) ?? [];
      for (const act of recentRegard) {
        if (!act?.asOf || act.asOf < from || act.asOf > to) continue;
        if (["slight", "dismissal", "rebuff", "insult", "hurt"].includes(String(act.act ?? "").toLowerCase())) {
          markers.push({
            id: `stressor_${thread.threadId}_${act.asOf}`,
            at: act.asOf,
            kind: "stressor",
            placeName: "",
            label: `Stressor (${act.act}) involving ${names.get(act.personThreadId) ?? act.personThreadId}`,
          });
        }
      }

      const life = thread.livelihood;
      return {
        threadId: thread.threadId,
        name: thread.name,
        sensoryPress: thread.busyRoomPress,
        orientation: [thread.sensory, thread.contactWant].filter(Boolean).join(" / ") || null,
        livelihood: life?.place ?? null,
        livelihoodVisited7d: life ? Boolean(life.real && life.visits7d > 0) : null,
        namedGround: null,
        lensShare: null,
        reflectionChurn: null,
        modernDomains: [],
        blocks,
        markers,
        encounterCount: thread.withOthers,
      };
    });

    // Build N x N directed social matrix from World's own regardOf evaluator.
    const cells = {};
    for (const observer of run.living) {
      const fullThread = threadsById.get(observer.threadId);
      const loci = fullThread ? socialBodyLoci(fullThread) : {};
      cells[observer.threadId] = {};
      for (const target of run.living) {
        if (observer.threadId === target.threadId) continue;
        const seen = regardOf({
          experienceStore: experience,
          threadId: observer.threadId,
          otherThreadId: target.threadId,
          at: to,
          trustLocus: loci.trust ?? null,
          standingLocus: loci.standing ?? null,
          attachmentLocus: loci.attachment ?? null,
        });
        const pairFriction = socialFriction?.pairs?.[observer.threadId]?.[target.threadId] ?? null;
        const frictionPct = pairFriction && Number(pairFriction.turns) > 0
          ? round2((100 * Number(pairFriction.friction ?? 0)) / Number(pairFriction.turns))
          : null;
        cells[observer.threadId][target.threadId] = {
          warmth: round2(seen.warmth ?? 0),
          trust: round2(seen.trust ?? 0),
          hurt: round2(seen.hurt ?? 0),
          held: round2(seen.status ?? 0),
          treated: round2(seen.treated ?? 0),
          approaches: pairApproaches.get(`${observer.threadId}->${target.threadId}`) ?? 0,
          frictionPct,
        };
      }
    }

    const realPlaces = new Set(run.living.map((t) => t.livelihood?.real ? t.livelihood.place : null).filter(Boolean));

    const societyBundle = {
      contract: "fibre-society-overview-v0.1",
      label,
      rehearsal,
      runId,
      from,
      asOf: to,
      hours,
      truncated: false,
      lanes,
      encounters,
      socialMatrix: { cells },
      divergence: {
        livelihoodClusters: realPlaces.size,
      },
    };

    return { run, societyBundle };
  } finally {
    experience.close?.();
    lived.close?.();
    db.close();
  }
}

function compactChainAudit(audit) {
  if (!audit) return null;
  return {
    redCount: Number(audit.redCount ?? 0),
    yellowCount: Number(audit.yellowCount ?? 0),
    liveTurns: Number(audit.liveTurns ?? 0),
    glances: Number(audit.glances ?? 0),
    avgBodyLines: Number(audit.avgBodyLines ?? 0),
    findings: (audit.findings ?? []).slice(0, 24),
    coupling: (audit.coupling ?? []).slice(0, 12),
    topHexJobs: (audit.promptJobs ?? []).filter((j) => !j.askedInFull && Number(j.opaqueIdPct ?? 0) >= 10).slice(0, 8),
  };
}

export function buildRehearsalAbReport({ treatmentRun, controlRun, treatmentMeta = {}, societyBundle = null }) {
  const cmp = ambienceComparison(treatmentRun, controlRun, { rehearsal: true });
  const controlById = new Map(controlRun.living.map((t) => [t.threadId, t]));
  const threads = treatmentRun.living.map((t) => {
    const c = controlById.get(t.threadId);
    return {
      threadId: t.threadId,
      name: t.name,
      sensoryDirection: t.sensory,
      socialOrientation: t.contactWant,
      sensoryPress: t.busyRoomPress,
      control: c ? {
        busyPublicPct: pct(c.hours.busy, c.hours.awake),
        homePct: pct(c.hours.home, c.hours.awake),
        hoursAmongPeople: round2(c.hours.amongSome),
        topVenuePct: pct(c.hours.topVenue, c.hours.public),
      } : {},
      treatment: {
        busyPublicPct: pct(t.hours.busy, t.hours.awake),
        homePct: pct(t.hours.home, t.hours.awake),
        hoursAmongPeople: round2(t.hours.amongSome),
        topVenuePct: pct(t.hours.topVenue, t.hours.public),
      },
    };
  });

  return {
    contract: "fibre-rehearsal-ab-v0.1",
    id: treatmentMeta.label ?? "rehearsal-ab",
    title: `Rehearsal A/B · ${treatmentMeta.label ?? "treatment"}`,
    createdAt: treatmentRun.to,
    gitSha: treatmentMeta.gitSha ?? null,
    days: treatmentMeta.days ?? null,
    costUsd: treatmentMeta.costUsd ?? null,
    treatmentSwitch: treatmentMeta.treatmentSwitch ?? "rehearsal",
    threads,
    guardrails: {
      clockLeaks: Number(treatmentMeta.clockLeaks ?? 0),
      collisionLoops: Number(treatmentMeta.collisionLoops ?? 0),
    },
    chainAudit: compactChainAudit(treatmentRun.chainAudit ?? null),
    controlChainAudit: compactChainAudit(controlRun?.chainAudit ?? null),
    readoutLines: cmp.lines,
    societyBundle,
  };
}

export function buildGoalScorePayload({ run, rehearsal = false, environment = "staging", gitSha = null, label = "world:cockpit-export" }) {
  const lives = run.living.map((t) => t.livelihood).filter(Boolean);
  const realCount = lives.filter((l) => l.real).length;
  const visitedCount = lives.filter((l) => l.real && l.visits7d > 0).length;
  // G3.2 sub-check 3 is +/-0.30; combine with known Sol churn (-0.25) and early Knowing (+0.10).
  const g32Sub3 = lives.length > 0 && realCount === lives.length && visitedCount === lives.length
    ? 0.30 : realCount === 0 ? -0.30 : round2((0.30 * (visitedCount / Math.max(1, lives.length))) - 0.15);
  const g32Score = round2(-0.25 + 0.10 + g32Sub3);

  return {
    contract: "fibre-goal-scorecard-v0.1",
    asOf: String(run.to).slice(0, 10),
    source: label,
    environment: rehearsal ? "rehearsal" : environment,
    gitSha,
    rehearsal,
    note: `Exported by world:cockpit-export (${run.from.slice(0, 16)}Z -> ${run.to.slice(0, 16)}Z). Measurable leaves updated directly from World records; untested leaves keep baseline values.`,
    leaves: [
      {
        id: "G3.2",
        score: g32Score,
        evidenceKind: "behavioral",
        rehearsal,
        gap: `${realCount}/${lives.length} real places, ${visitedCount}/${lives.length} visited in 7d (Sol churn -0.25 & craft tools still open).`,
      },
    ],
  };
}

function parseArgs(argv) {
  const opts = { snapshot: null, run: null, against: null, hours: 48, out: null };
  for (let i = 0; i < argv.length; i += 2) {
    const [flag, value] = [argv[i], argv[i + 1]];
    if (flag === "--snapshot") opts.snapshot = value;
    else if (flag === "--run") opts.run = value;
    else if (flag === "--against") opts.against = value;
    else if (flag === "--hours") opts.hours = Number(value);
    else if (flag === "--out") opts.out = value;
    else throw new TypeError(USAGE);
  }
  if ((opts.snapshot !== null && opts.run !== null) || (opts.against !== null && opts.run === null) || !(opts.hours > 0)) {
    throw new TypeError(USAGE);
  }
  return opts;
}

async function loadRehearsalDir(dirPath, hours) {
  const dir = resolve(dirPath);
  const report = JSON.parse(await readFile(join(dir, "report.json"), "utf8"));
  const lines = (await readFile(join(dir, "events.jsonl"), "utf8")).split("\n");
  const captures = lines.filter((line) => line.startsWith('{"event":"model-capture"')).map((line) => JSON.parse(line));
  const modelCalls = lines.filter((line) => line.startsWith('{"event":"model-call"')).map((line) => JSON.parse(line));
  let socialFriction = null;
  try {
    socialFriction = JSON.parse(await readFile(join(dir, "social-friction.json"), "utf8"));
  } catch {}
  const from = new Date(Math.max(Date.parse(report.from), Date.parse(report.to) - hours * HOUR_MS)).toISOString();
  return { dir, report, from, to: report.to, captures, modelCalls, socialFriction, sqlitePath: join(dir, "world.sqlite") };
}

// Helper for pure unit tests and offline callers applying social-friction.json
// to an already-built society bundle without fabricating unmeasured tones.
export function applySocialFriction(societyBundle, socialFriction) {
  if (!socialFriction || typeof socialFriction !== "object") return societyBundle;
  const encounters = (societyBundle.encounters ?? []).map((enc) => {
    const scored = socialFriction.encounters?.[enc.id] ?? null;
    const tone = scored && Number(scored.turns) > 0
      ? (Number(scored.friction) > 0 ? "friction" : "no_friction")
      : enc.tone ?? null;
    return {
      ...enc,
      tone,
      frictionTurns: scored && Number.isFinite(Number(scored.friction)) ? Number(scored.friction) : enc.frictionTurns ?? null,
      scoredTurns: scored && Number.isFinite(Number(scored.turns)) ? Number(scored.turns) : enc.scoredTurns ?? null,
    };
  });
  const cells = {};
  for (const [observerId, targets] of Object.entries(societyBundle.socialMatrix?.cells ?? {})) {
    cells[observerId] = {};
    for (const [targetId, metrics] of Object.entries(targets ?? {})) {
      const pair = socialFriction.pairs?.[observerId]?.[targetId] ?? null;
      const frictionPct = pair && Number(pair.turns) > 0
        ? round2((100 * Number(pair.friction ?? 0)) / Number(pair.turns))
        : metrics.frictionPct ?? null;
      cells[observerId][targetId] = { ...metrics, frictionPct };
    }
  }
  return { ...societyBundle, encounters, socialMatrix: { ...(societyBundle.socialMatrix ?? {}), cells } };
}

async function main(argv) {
  const o = parseArgs(argv);
  const outDir = resolve(o.out ?? join(ROOT, ".fibre", "cockpit-exports"));
  await mkdir(outDir, { recursive: true });

  if (o.run !== null) {
    const treat = await loadRehearsalDir(o.run, o.hours);
    const { run: treatRun, societyBundle } = buildSocietyBundleFromSqlite({
      path: treat.sqlitePath,
      from: treat.from,
      to: treat.to,
      label: `Rehearsal ${treat.report.label ?? "run"} (${o.hours}h)`,
      rehearsal: true,
      runId: treat.report.label ?? null,
      captures: treat.captures,
      modelCalls: treat.modelCalls,
      socialFriction: treat.socialFriction,
    });
    const societyFile = join(outDir, "society-bundle.json");
    await writeFile(societyFile, JSON.stringify(societyBundle, null, 2));
    console.log(`Wrote ${societyFile}`);

    const goalFile = join(outDir, "goal-score.json");
    await writeFile(goalFile, JSON.stringify(buildGoalScorePayload({
      run: treatRun,
      rehearsal: true,
      gitSha: treat.report.gitSha ?? null,
      label: treat.report.label ?? "rehearsal",
    }), null, 2));
    console.log(`Wrote ${goalFile}`);

    if (o.against !== null) {
      const ctrl = await loadRehearsalDir(o.against, o.hours);
      const ctrlRun = readWorldRun({ path: ctrl.sqlitePath, from: ctrl.from, to: ctrl.to, captures: ctrl.captures, modelCalls: ctrl.modelCalls });
      const ab = buildRehearsalAbReport({
        treatmentRun: treatRun,
        controlRun: ctrlRun,
        treatmentMeta: {
          label: treat.report.label ?? "treatment",
          gitSha: treat.report.gitSha ?? null,
          costUsd: treat.report.costUsd ?? null,
        },
        societyBundle,
      });
      const abFile = join(outDir, "rehearsal-ab.json");
      await writeFile(abFile, JSON.stringify(ab, null, 2));
      console.log(`Wrote ${abFile}`);
    }
    return;
  }

  const snapshots = join(ROOT, ".fibre", "snapshots");
  const sqlitePath = o.snapshot !== null ? resolve(o.snapshot)
    : join(snapshots, (await readdir(snapshots)).filter((name) => name.endsWith(".sqlite")).sort().at(-1) ?? "");
  const meta = JSON.parse(await readFile(`${sqlitePath}.json`, "utf8"));
  const from = new Date(Date.parse(meta.at) - o.hours * HOUR_MS).toISOString();
  const { run, societyBundle } = buildSocietyBundleFromSqlite({
    path: sqlitePath,
    from,
    to: meta.at,
    label: `Snapshot ${meta.env ?? "staging"} · ${String(meta.gitSha ?? "").slice(0, 7)} (${o.hours}h)`,
    rehearsal: false,
  });
  const societyFile = join(outDir, "society-bundle.json");
  await writeFile(societyFile, JSON.stringify(societyBundle, null, 2));
  console.log(`Wrote ${societyFile}`);

  const goalFile = join(outDir, "goal-score.json");
  await writeFile(goalFile, JSON.stringify(buildGoalScorePayload({
    run,
    rehearsal: false,
    environment: meta.env ?? "staging",
    gitSha: meta.gitSha ?? null,
    label: `snapshot:${String(meta.gitSha ?? "").slice(0, 7)}`,
  }), null, 2));
  console.log(`Wrote ${goalFile}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2)).catch((error) => {
    process.stderr.write(`Cockpit export failed: ${error?.message ?? error}\n`);
    process.exitCode = 1;
  });
}
