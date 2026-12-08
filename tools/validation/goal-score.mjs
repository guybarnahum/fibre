// Objective Goal Tree Scorecard CLI (docs/validation/goal-tree-scorecard.md).
// Computes measurable G0-G5 leaf scores (-1.00 .. +1.00) directly from local
// World records (world:fast-forward rehearsal dir or local staging snapshot),
// enforcing the (R) 50% positive rehearsal cap via goal-scorecard-model.mjs,
// and writes goal-score.json for Admin Dashboard's /goals view.
// Zero staging Durable Object reads.
//
//   npm run goal:score
//   npm run goal:score -- --run <rehearsal-dir> [--against <control-dir>] [--hours 48] [--out <file>] [--json]
//   npm run goal:score -- --snapshot <sqlite-file> [--hours 48] [--out <file>] [--json]
//   npm run goal:score -- --latest-run [--hours 48] [--out <file>] [--json]
//   npm run goal:score -- --latest-snapshot [--hours 48] [--out <file>] [--json]
import { mkdir, readdir, readFile, stat, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath, pathToFileURL } from "node:url";

import {
  BASELINE_GOAL_SCORECARD,
  compareScorecards,
  normalizeGoalScorecard,
} from "../../apps/admin-dashboard/goal-scorecard-model.mjs";
import { normalizeRehearsalReport } from "../../apps/admin-dashboard/rehearsal-lab-model.mjs";
import { openLivedNowInspectionStore } from "../../services/world-kernel/src/lived-now-store.mjs";
import { openLivedExperienceInspectionStore } from "../../services/world-kernel/src/lived-experience-store.mjs";
import { localWorldStateStorage } from "../shared/local-world-state.mjs";
import { shortSha } from "../shared/repo-root.mjs";
import { buildRehearsalAbReport } from "../world/cockpit-export.mjs";
import { formatChainAuditLines, readWorldRun } from "../world/world-run-readout.mjs";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const DEFAULT_OUT = join(ROOT, ".fibre", "cockpit-exports", "goal-score.json");
const HOUR_MS = 3_600_000;
const DAY_MS = 86_400_000;
const USAGE = "usage: goal:score -- [--run <dir> [--against <control-dir>] | --snapshot <file> | --latest-run | --latest-snapshot] [--hours 48] [--out <file>] [--json]";

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const round2 = (v) => Math.round(v * 100) / 100;
const fmtScore = (v) => `${v > 0 ? "+" : ""}${Number(v).toFixed(2)}`;

function tableExists(db, name) {
  return Boolean(db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(name));
}

// Compute 5-pattern 12h post-stressor coping distribution (G5.2):
// goes home | seeks someone else | changes venue | ends a talk early | carries on.
function measurePostStressorCoping({ db, lived, experience, threadIds, from, to }) {
  const STRESSOR_ACTS = new Set(["slight", "dismissal", "rebuff", "insult", "hurt"]);
  const patterns = new Map();
  let totalStressors = 0;

  const sitStmt = db.prepare(`SELECT established_at, record_json FROM current_situation_records
    WHERE thread_id=? AND established_at>=? AND established_at<=? ORDER BY established_at`);
  const encStmt = db.prepare(`SELECT DISTINCT s.occurred_at, s.story_json
    FROM thread_encounter_story_timeline t
    JOIN encounter_story_records s ON s.encounter_id=t.encounter_ref
    WHERE t.thread_id=? AND t.occurred_at>=? AND t.occurred_at<=? ORDER BY s.occurred_at`);

  for (const threadId of threadIds) {
    const recent = experience.listRecentPerceivedRegard?.(threadId, { before: to, limit: 64 }) ?? [];
    for (const act of recent) {
      if (!act?.asOf || act.asOf < from || act.asOf > to) continue;
      if (!STRESSOR_ACTS.has(String(act.act ?? "").toLowerCase())) continue;
      totalStressors += 1;
      const startMs = Date.parse(act.asOf);
      const untilIso = new Date(Math.min(Date.parse(to), startMs + 12 * HOUR_MS)).toISOString();
      const sits = sitStmt.all(threadId, act.asOf, untilIso).map((r) => JSON.parse(r.record_json));
      const encs = encStmt.all(threadId, act.asOf, untilIso).map((r) => JSON.parse(r.story_json));

      let pattern = "carries on";
      let wentHome = false;
      let changedVenue = false;
      const firstPlace = sits[0]?.location?.placeRef ?? null;
      for (const sit of sits.slice(1)) {
        const ref = sit?.location?.kind === "place" ? sit.location.placeRef : null;
        if (!ref) continue;
        const place = lived.getWorldPlace(threadId, ref, { required: false });
        if ((place?.physicalVenue ?? null) === null) { wentHome = true; break; }
        if (firstPlace && ref !== firstPlace) changedVenue = true;
      }
      const soughtOther = encs.some((story) => {
        const actors = new Set((story.beats ?? []).map((b) => b.actorThreadId).filter(Boolean));
        return actors.size >= 2 && !actors.has(act.personThreadId);
      });

      if (wentHome) pattern = "goes home";
      else if (soughtOther) pattern = "seeks someone else";
      else if (changedVenue) pattern = "changes venue";
      patterns.set(pattern, (patterns.get(pattern) ?? 0) + 1);
    }
  }
  return { totalStressors, patterns: Object.fromEntries(patterns.entries()), distinctPatterns: patterns.size };
}

// Compute measurable G0-G5 leaf scores directly from a local World SQLite copy
// (and optional captures, modelCalls, socialFriction, and controlRun for A/B).
export function scoreWorldRun({
  sqlitePath,
  from,
  to,
  rehearsal = false,
  environment = "staging",
  gitSha = null,
  label = "goal:score",
  captures = [],
  modelCalls = [],
  socialFriction = null,
  controlRun = null,
  meta = {},
}) {
  const run = readWorldRun({ path: sqlitePath, from, to, captures, modelCalls });
  const db = new DatabaseSync(sqlitePath, { readOnly: true });
  const storage = { ...localWorldStateStorage(sqlitePath, { driverId: "sqlite-goal-score" }), schemaReady: true };
  const lived = openLivedNowInspectionStore(storage);
  const experience = openLivedExperienceInspectionStore(storage);

  try {
    const livingIds = run.living.map((t) => t.threadId);
    const nLiving = Math.max(1, livingIds.length);
    const windowDays = Math.max(0.25, (Date.parse(to) - Date.parse(from)) / DAY_MS);

    // G3.1: discoveries, distinct media kinds read, modern non-book works read, live-turn nothing_new
    let discoveries = 0;
    let deepenings = 0;
    let peerTeachings = 0;
    if (tableExists(db, "thread_knowledge_events")) {
      const kRows = db.prepare(
        "SELECT learning, source_kind FROM thread_knowledge_events WHERE at > ? AND at <= ?",
      ).all(from, to);
      for (const r of kRows) {
        if (r.learning === "discovery") discoveries += 1;
        if (r.learning === "deepening") deepenings += 1;
        if (r.source_kind === "heard") peerTeachings += 1;
      }
    }

    const mediaKindsByThread = new Map(livingIds.map((id) => [id, new Set()]));
    let modernWorksRead = 0;
    let finishedBooks = 0;
    if (tableExists(db, "thread_readings") && tableExists(db, "venue_holdings")) {
      const rRows = db.prepare(`
        SELECT r.thread_id, r.status, h.work_json
        FROM thread_readings r
        LEFT JOIN venue_holdings h ON h.holding_ref = r.holding_ref
        WHERE r.last_read_at > ? AND r.last_read_at <= ?
      `).all(from, to);
      for (const r of rRows) {
        const work = r.work_json ? JSON.parse(r.work_json) : null;
        const kind = work?.kind ?? "book";
        if (mediaKindsByThread.has(r.thread_id)) mediaKindsByThread.get(r.thread_id).add(kind);
        if (kind !== "book") modernWorksRead += 1;
        if (r.status === "finished") finishedBooks += 1;
      }
    }
    const meanDiscoveriesPerThread = round2((discoveries + modernWorksRead) / nLiving);
    const multiMediumShare = round2(
      [...mediaKindsByThread.values()].filter((set) => set.size >= 2).length / nLiving,
    );
    // G3.1 sub-check 2 (modern breadth, -1..+1): -1 at 0, +1 at >= 4 discoveries/modern works per Thread
    const g31Sub2 = round2(clamp((meanDiscoveriesPerThread / 2) - 1, -1, 1));
    // G3.1 sub-check 3 (multi-medium branching, 0 if none read, else -1..+1)
    const g31Sub3 = modernWorksRead === 0 ? 0 : round2(clamp(multiMediumShare * 2 - 1, -1, 1));
    // Keep baseline lens-share sub-check 1 (-1.00) unless we have carryover evidence showing improvement.
    const g31Score = round2(clamp((-1.0 + g31Sub2 + g31Sub3) / 3, -1, 1));

    // G3.2: real places + 7d visits + deepening
    const lives = run.living.map((t) => t.livelihood).filter(Boolean);
    const realCount = lives.filter((l) => l.real).length;
    const visitedCount = lives.filter((l) => l.real && l.visits7d > 0).length;
    const g32Sub3 = lives.length > 0 && realCount === lives.length && visitedCount === lives.length
      ? 0.30 : realCount === 0 ? -0.30 : round2((0.30 * (visitedCount / Math.max(1, lives.length))) - 0.15);
    const g32Deepening = deepenings > 0 ? round2(clamp(0.10 + (deepenings / nLiving) * 0.08, 0.10, 0.35)) : 0.10;
    const g32Score = round2(clamp(-0.25 + g32Deepening + g32Sub3, -1, 1));

    // G3.3: distinct livelihood places across cohort
    const distinctPlaces = new Set(lives.filter((l) => l.real && l.place).map((l) => l.place)).size;
    const uniqueRatio = lives.length > 0 ? distinctPlaces / lives.length : 0;
    const g33Sub2 = distinctPlaces <= 1 ? -0.30 : round2(clamp(((uniqueRatio - 0.25) / 0.5) * 0.60 - 0.30, -0.30, 0.30));
    const g33Score = round2(clamp(0.30 + g33Sub2 - 0.25, -1, 1));

    // G4.1: pair favourites (>= 2x asymmetry) + live-turn friction/held_ground + Decision B (-0.25 kept)
    const pairCounts = new Map();
    if (tableExists(db, "encounter_story_records") && tableExists(db, "thread_encounter_story_timeline")) {
      const seen = new Set();
      const sRows = db.prepare(`
        SELECT DISTINCT s.encounter_id, s.story_json
        FROM thread_encounter_story_timeline t
        JOIN encounter_story_records s ON s.encounter_id = t.encounter_ref
        WHERE t.occurred_at > ? AND t.occurred_at <= ?
      `).all(from, to);
      for (const row of sRows) {
        if (seen.has(row.encounter_id)) continue;
        seen.add(row.encounter_id);
        const story = JSON.parse(row.story_json);
        const actors = [...new Set((story.beats ?? []).map((b) => b.actorThreadId).filter((id) => livingIds.includes(id)))];
        if (actors.length < 2) continue;
        const initiator = (story.beats ?? []).find((b) => livingIds.includes(b.actorThreadId))?.actorThreadId ?? actors[0];
        for (const other of actors) {
          if (other === initiator) continue;
          const m = pairCounts.get(initiator) ?? new Map();
          m.set(other, (m.get(other) ?? 0) + 1);
          pairCounts.set(initiator, m);
        }
      }
    }
    let withFavourite = 0;
    let activeSocial = 0;
    for (const id of livingIds) {
      const m = pairCounts.get(id);
      if (!m || m.size < 2) continue;
      activeSocial += 1;
      const sorted = [...m.values()].sort((a, b) => b - a);
      if (sorted[0] >= 2 * sorted[1]) withFavourite += 1;
    }
    const favRate = activeSocial > 0 ? withFavourite / activeSocial : null;
    const g41Fav = favRate === null ? 0.10 : round2(clamp((favRate / 0.75) * 0.70 - 0.35, -0.35, 0.35));

    let frictionPct = null;
    if (socialFriction?.encounters) {
      let fTurns = 0, sTurns = 0;
      for (const e of Object.values(socialFriction.encounters)) {
        fTurns += Number(e?.friction ?? 0);
        sTurns += Number(e?.turns ?? 0);
      }
      if (sTurns > 0) frictionPct = round2((100 * fTurns) / sTurns);
    } else if (run.chainAudit && run.chainAudit.liveTurns > 0) {
      const heldFinding = run.chainAudit.findings.find((f) => f.link === "Decisions" && f.message.includes("held_ground"));
      if (heldFinding) {
        const m = /held_ground\s+(\d+)\/(\d+)/u.exec(heldFinding.message);
        if (m && Number(m[2]) > 0) frictionPct = round2((100 * Number(m[1])) / Number(m[2]));
      }
    }
    const g41Friction = frictionPct === null ? -0.30
      : frictionPct >= 5 && frictionPct <= 20 ? 0.35
      : frictionPct === 0 || frictionPct >= 40 ? -0.35
      : round2(clamp(((frictionPct / 5) * 0.70) - 0.35, -0.35, 0.35));
    // Decision B keeps -0.25 tired-ending failed evidence visible.
    const g41Score = round2(clamp(g41Friction + g41Fav - 0.25, -1, 1));

    // G4.2: verified peer teaching per Thread-week
    const teachPerThreadWeek = round2((peerTeachings / nLiving) * (7 / windowDays));
    const g42Score = peerTeachings === 0 ? -0.30 : round2(clamp((teachPerThreadWeek * 0.80) - 0.30, -0.30, 0.50));

    // G5.1: ambience A/B if controlRun supplied
    let g51Leaf = null;
    let abSummary = null;
    if (controlRun) {
      const ab = normalizeRehearsalReport(buildRehearsalAbReport({
        treatmentRun: run,
        controlRun,
        treatmentMeta: { label, gitSha, costUsd: meta.costUsd ?? null },
      }));
      abSummary = { verdict: ab.verdict, rho: ab.rho, sensitiveMeanShift: ab.sensitiveMeanShift, otherMeanShift: ab.otherMeanShift };
      const g51Raw = ab.verdict === "pass" ? 0.70 : ab.verdict === "falsified" ? -0.45 : 0.05;
      g51Leaf = {
        id: "G5.1",
        score: g51Raw,
        evidenceKind: "behavioral",
        rehearsal,
        gap: `A/B verdict=${ab.verdict} (rho=${ab.rho ?? "—"}, sensitive shift=${ab.sensitiveMeanShift ?? "—"} pp, others=${ab.otherMeanShift ?? "—"} pp).`,
      };
    }

    // G5.2: 5-pattern 12h post-stressor coping
    const coping = measurePostStressorCoping({ db, lived, experience, threadIds: livingIds, from, to });
    let g52Leaf = null;
    if (coping.totalStressors >= 3) {
      const g52Raw = coping.distinctPatterns >= 2 ? 0.50 : -0.25;
      g52Leaf = {
        id: "G5.2",
        score: g52Raw,
        evidenceKind: "behavioral",
        rehearsal,
        gap: `${coping.totalStressors} stressors -> ${coping.distinctPatterns} distinct 12h coping pattern(s): ${JSON.stringify(coping.patterns)}.`,
      };
    }

    // G5.3: rehearsal fidelity + chainAudit weak links
    const clockLeaks = Number(meta.clockLeaks ?? 0);
    const g53Fidelity = clockLeaks === 0 ? 0.35 : -0.35;
    const g53Score = round2(clamp(g53Fidelity + 0.10 - 0.15, -1, 1));

    const leaves = [
      {
        id: "G3.1",
        score: g31Score,
        evidenceKind: "behavioral",
        rehearsal,
        gap: `${discoveries} discoveries, ${modernWorksRead} modern works read (${meanDiscoveriesPerThread}/Thread), ${finishedBooks} books finished, multi-medium=${Math.round(multiMediumShare * 100)}% (baseline lens share kept until thread:chain rerun).`,
      },
      {
        id: "G3.2",
        score: g32Score,
        evidenceKind: "behavioral",
        rehearsal,
        gap: `${realCount}/${lives.length} real places, ${visitedCount}/${lives.length} visited in 7d, ${deepenings} deepenings.`,
      },
      {
        id: "G3.3",
        score: g33Score,
        evidenceKind: "behavioral",
        rehearsal,
        gap: `${distinctPlaces} distinct real livelihood place(s) across ${lives.length} living Threads.`,
      },
      {
        id: "G4.1",
        score: g41Score,
        evidenceKind: "behavioral",
        rehearsal,
        gap: `friction/held_ground=${frictionPct === null ? "unmeasured" : `${frictionPct}%`}, favourites=${favRate === null ? "n/a" : `${withFavourite}/${activeSocial} (${Math.round(favRate * 100)}%)`}; Decision B keeps -0.25 tired-ending evidence.`,
      },
      {
        id: "G4.2",
        score: g42Score,
        evidenceKind: "behavioral",
        rehearsal,
        gap: `${peerTeachings} verified conversation-sourced knowledge events (${teachPerThreadWeek}/Thread-week).`,
      },
      ...(g51Leaf ? [g51Leaf] : []),
      ...(g52Leaf ? [g52Leaf] : []),
      {
        id: "G5.3",
        score: g53Score,
        evidenceKind: "structural",
        rehearsal: false,
        gap: `clockLeaks=${clockLeaks}${run.chainAudit ? `, chainAudit=${run.chainAudit.redCount} RED / ${run.chainAudit.yellowCount} YEL` : ""}${meta.costUsd ? `, cost=$${meta.costUsd}` : ""}; staging K5 offset -0.15 kept.`,
      },
    ];

    const payload = {
      contract: "fibre-goal-scorecard-v0.1",
      asOf: String(to).slice(0, 10),
      source: label,
      environment: rehearsal ? "rehearsal" : environment,
      gitSha,
      rehearsal,
      note: `Computed by npm run goal:score (${from.slice(0, 16)}Z -> ${to.slice(0, 16)}Z, ${livingIds.length} living Threads). Untested leaves keep canonical baseline values.`,
      leaves,
    };
    const scorecard = normalizeGoalScorecard(payload);
    return {
      payload,
      scorecard,
      run,
      diagnostics: {
        livingThreads: livingIds.length,
        discoveries,
        deepenings,
        modernWorksRead,
        finishedBooks,
        peerTeachings,
        distinctPlaces,
        frictionPct,
        favourites: favRate === null ? null : { count: withFavourite, of: activeSocial },
        coping,
        abSummary,
      },
    };
  } finally {
    experience.close?.();
    lived.close?.();
    db.close();
  }
}

export function formatScorecardReport({ scorecard, baseline = normalizeGoalScorecard(BASELINE_GOAL_SCORECARD), chainAudit = null, diagnostics = null, outPath = null }) {
  const diff = compareScorecards(baseline, scorecard);
  const g0Delta = round2(scorecard.northStar.mean - baseline.northStar.mean);
  const lines = [
    `FIBRE GOAL SCORECARD · ${scorecard.source} (${scorecard.environment}${scorecard.gitSha ? ` · ${shortSha(scorecard.gitSha)}` : ""})`,
    `G0 North Star: ${fmtScore(scorecard.northStar.mean)} (${g0Delta === 0 ? "0.00" : fmtScore(g0Delta)} vs baseline) | Min: ${scorecard.northStar.minLeafId} (${fmtScore(scorecard.northStar.minLeafScore)}) | Tested: ${scorecard.northStar.tested}/${scorecard.northStar.total} | At +1.00: ${scorecard.northStar.atTarget}/${scorecard.northStar.total}`,
    "",
    "Pillars:",
  ];
  for (const p of scorecard.pillars) {
    const tag = p.structuralOnly ? " [structural]" : "";
    lines.push(`  ${p.id}  ${fmtScore(p.mean).padStart(6)}  min=${fmtScore(p.minLeafScore).padStart(6)}  tested=${p.tested}/${p.total}  ${p.name}${tag}`);
  }
  lines.push("", "Leaves:");
  for (const leaf of scorecard.leaves) {
    const d = diff.get(leaf.id)?.delta ?? 0;
    const dStr = d === 0 ? "     " : `(${fmtScore(d)})`;
    const rTag = leaf.rehearsal ? " (R)" : "";
    lines.push(`  ${leaf.id}  ${fmtScore(leaf.score).padStart(6)}${rTag.padEnd(4)} ${dStr.padEnd(8)} [${leaf.evidenceKind.slice(0, 4)}]  ${leaf.gap}`);
  }
  if (diagnostics) {
    lines.push("", `Measured (${diagnostics.livingThreads} Threads): discoveries=${diagnostics.discoveries}, modernWorksRead=${diagnostics.modernWorksRead}, finishedBooks=${diagnostics.finishedBooks}, peerTeachings=${diagnostics.peerTeachings}, stressors=${diagnostics.coping.totalStressors} (${diagnostics.coping.distinctPatterns} patterns)`);
  }
  if (chainAudit) {
    lines.push("");
    for (const line of formatChainAuditLines(chainAudit)) lines.push(line);
  }
  if (outPath) lines.push("", `Wrote ${outPath} (load at https://admin.staging.insidefibre.com/goals)`);
  return lines.join("\n");
}

async function loadRehearsalDir(dirPath, hours) {
  const dir = resolve(dirPath);
  const report = JSON.parse(await readFile(join(dir, "report.json"), "utf8"));
  const lines = (await readFile(join(dir, "events.jsonl"), "utf8")).split("\n");
  const captures = lines.filter((line) => line.startsWith('{"event":"model-capture"')).map((line) => JSON.parse(line));
  const modelCalls = lines.filter((line) => line.startsWith('{"event":"model-call"')).map((line) => JSON.parse(line));
  let socialFriction = null;
  try { socialFriction = JSON.parse(await readFile(join(dir, "social-friction.json"), "utf8")); } catch {}
  const from = new Date(Math.max(Date.parse(report.from), Date.parse(report.to) - hours * HOUR_MS)).toISOString();
  return { dir, report, from, to: report.to, captures, modelCalls, socialFriction, sqlitePath: join(dir, "world.sqlite") };
}

async function latestEntry(dir, predicate) {
  const entries = [];
  for (const name of await readdir(dir)) {
    const full = join(dir, name);
    if (!await predicate(full, name)) continue;
    const s = await stat(full);
    entries.push({ full, name, mtimeMs: s.mtimeMs });
  }
  entries.sort((a, b) => b.mtimeMs - a.mtimeMs || b.name.localeCompare(a.name));
  return entries[0]?.full ?? null;
}

function parseArgs(argv) {
  const opts = { run: null, against: null, snapshot: null, latestRun: false, latestSnapshot: false, hours: 48, out: null, json: false };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--run") opts.run = argv[++i];
    else if (arg.startsWith("--run=")) opts.run = arg.slice(6);
    else if (arg === "--against") opts.against = argv[++i];
    else if (arg.startsWith("--against=")) opts.against = arg.slice(10);
    else if (arg === "--snapshot") opts.snapshot = argv[++i];
    else if (arg.startsWith("--snapshot=")) opts.snapshot = arg.slice(11);
    else if (arg === "--latest-run") opts.latestRun = true;
    else if (arg === "--latest-snapshot") opts.latestSnapshot = true;
    else if (arg === "--hours") opts.hours = Number(argv[++i]);
    else if (arg.startsWith("--hours=")) opts.hours = Number(arg.slice(8));
    else if (arg === "--out") opts.out = argv[++i];
    else if (arg.startsWith("--out=")) opts.out = arg.slice(6);
    else if (arg === "--json") opts.json = true;
    else throw new TypeError(USAGE);
  }
  if (!(opts.hours > 0)) throw new TypeError(USAGE);
  return opts;
}

async function main(argv) {
  const opts = parseArgs(argv);

  if (opts.latestRun) {
    opts.run = await latestEntry(join(ROOT, ".fibre", "fast-forward"), async (full) => {
      try { await stat(join(full, "report.json")); return true; } catch { return false; }
    });
    if (!opts.run) throw new Error("No local rehearsal found under .fibre/fast-forward/");
  }
  if (opts.latestSnapshot) {
    opts.snapshot = await latestEntry(join(ROOT, ".fibre", "snapshots"), async (_, name) => name.endsWith(".sqlite"));
    if (!opts.snapshot) throw new Error("No local snapshot found under .fibre/snapshots/");
  }

  // Zero-arg mode: display canonical baseline scorecard + usage hints immediately.
  if (!opts.run && !opts.snapshot) {
    const baseline = normalizeGoalScorecard(BASELINE_GOAL_SCORECARD);
    if (opts.json) {
      console.log(JSON.stringify(BASELINE_GOAL_SCORECARD, null, 2));
      return;
    }
    console.log(formatScorecardReport({ scorecard: baseline, baseline }));
    console.log("\nScore a local run or snapshot:\n  npm run goal:score -- --latest-run\n  npm run goal:score -- --latest-snapshot\n  npm run goal:score -- --run <rehearsal-dir> --against <control-dir>");
    return;
  }

  let result;
  if (opts.run) {
    const treat = await loadRehearsalDir(opts.run, opts.hours);
    let controlRun = null;
    if (opts.against) {
      const ctrl = await loadRehearsalDir(opts.against, opts.hours);
      controlRun = readWorldRun({ path: ctrl.sqlitePath, from: ctrl.from, to: ctrl.to, captures: ctrl.captures, modelCalls: ctrl.modelCalls });
    }
    result = scoreWorldRun({
      sqlitePath: treat.sqlitePath,
      from: treat.from,
      to: treat.to,
      rehearsal: true,
      gitSha: treat.report.gitSha ?? null,
      label: `rehearsal:${treat.report.label ?? "run"}`,
      captures: treat.captures,
      modelCalls: treat.modelCalls,
      socialFriction: treat.socialFriction,
      controlRun,
      meta: treat.report,
    });
  } else {
    const sqlitePath = resolve(opts.snapshot);
    let meta = {};
    try { meta = JSON.parse(await readFile(`${sqlitePath}.json`, "utf8")); } catch {}
    const to = meta.at ?? new Date().toISOString();
    const from = new Date(Date.parse(to) - opts.hours * HOUR_MS).toISOString();
    result = scoreWorldRun({
      sqlitePath,
      from,
      to,
      rehearsal: false,
      environment: meta.env ?? "staging",
      gitSha: meta.gitSha ?? null,
      label: `snapshot:${shortSha(meta.gitSha) ?? "local"}`,
      meta,
    });
  }

  const outPath = resolve(opts.out ?? DEFAULT_OUT);
  await mkdir(dirname(outPath), { recursive: true });
  await writeFile(outPath, `${JSON.stringify(result.payload, null, 2)}\n`, "utf8");

  if (opts.json) {
    console.log(JSON.stringify({ ...result.payload, northStar: result.scorecard.northStar, diagnostics: result.diagnostics }, null, 2));
  } else {
    console.log(formatScorecardReport({
      scorecard: result.scorecard,
      chainAudit: result.run.chainAudit,
      diagnostics: result.diagnostics,
      outPath,
    }));
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2)).catch((error) => {
    process.stderr.write(`goal:score failed: ${error?.message ?? error}\n`);
    process.exitCode = 1;
  });
}
