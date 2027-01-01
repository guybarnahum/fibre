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
import { existsSync } from "node:fs";
import { mkdir, readdir, readFile, stat, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath, pathToFileURL } from "node:url";

import {
  BASELINE_GOAL_SCORECARD,
  compareScorecards,
  normalizeGoalScorecard,
} from "#apps/admin-dashboard/goal-scorecard-model.mjs";
import { normalizeRehearsalReport } from "#apps/admin-dashboard/rehearsal-lab-model.mjs";
import { environmentOrigin, loadCloudflareHostsSync } from "#tools/deployment/deployment-manifest.mjs";
import { openLivedNowInspectionStore } from "#services/world-kernel/src/lived-now-store.mjs";
import { openLivedExperienceInspectionStore } from "#services/world-kernel/src/lived-experience-store.mjs";
import { threadLifeEpoch } from "#services/world-kernel/src/world-state-storage.mjs";
import { localWorldStateStorage } from "../shared/local-world-state.mjs";
import { shortSha } from "../shared/repo-root.mjs";
import { buildRehearsalAbReport } from "../world/cockpit-export.mjs";
import { extractWorldFailures, formatChainAuditLines, readWorldRun } from "../world/world-run-readout.mjs";
import { formatMomentsAndM1Lines, measureMomentsAndM1 } from "./social-moments-metrics.mjs";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const DEFAULT_OUT = join(ROOT, ".fibre", "cockpit-exports", "goal-score.json");
const HOUR_MS = 3_600_000;
const DAY_MS = 86_400_000;
const UNREAD_INTENSITY = 0.2;
const USAGE = "usage: goal:score -- [--run <dir> [--against <control-dir>] [--ambience] | --snapshot <file> | --latest-run | --latest-snapshot] [--hours 48] [--out <file>] [--json]";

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

// Measure Step 3 reading, their-shoes (ADR-0043), and closure (ADR-0044)
// outcomes per living Thread directly from World SQLite tables, staying
// backwards-compatible with snapshots/runs predating the new tables.
export function measureReadingLife({ db, living, from, to }) {
  const byId = new Map();
  for (const t of living) {
    byId.set(t.threadId, {
      threadId: t.threadId,
      name: t.name ?? t.threadId,
      sittings: 0,
      rereads: 0,
      bookRereads: 0,
      newsRereads: 0,
      finished: 0,
      setAside: 0,
      modernWorks: 0,
      peerTeachings: 0,
      questions: { opened: 0, heldAtEnd: 0, meanHeld: 0, answered: 0, workedOut: 0, told: 0, cold: 0, hanging: 0, forgotten: 0 },
      storyPeople: { total: 0, perSitting: 0, struck: { admire: 0, ordinary: 0, dislike: 0 }, happened: {} },
    });
  }
  const livingSet = new Set(living.map((t) => t.threadId));
  const get = (threadId) => (livingSet.has(threadId) ? byId.get(threadId) : null);

  // Sittings & rereads (start_byte = 0 on a work that already had a sitting with next_byte IS NULL),
  // separating book rereads from news rereads.
  const hasHoldings = tableExists(db, "venue_holdings");
  const kindByWorkRef = new Map();
  if (hasHoldings && tableExists(db, "thread_readings")) {
    const kRows = db.prepare(`
      SELECT r.work_ref, h.work_json
      FROM thread_readings r
      LEFT JOIN venue_holdings h ON h.holding_ref = r.holding_ref
      WHERE h.work_json IS NOT NULL
    `).all();
    for (const r of kRows) {
      try {
        const w = JSON.parse(r.work_json);
        if (w?.kind) kindByWorkRef.set(r.work_ref, w.kind);
      } catch {}
    }
  }
  const workKindOf = (workRef, workJson) => {
    if (workJson) {
      try {
        const w = JSON.parse(workJson);
        if (w?.kind) return w.kind;
      } catch {}
    }
    if (kindByWorkRef.has(workRef)) return kindByWorkRef.get(workRef);
    return String(workRef ?? "").startsWith("global-voices:") ? "news" : "book";
  };

  const sittingsByThread = new Map();
  if (tableExists(db, "thread_reading_sittings")) {
    const sRows = hasHoldings
      ? db.prepare(`
          SELECT s.thread_id, s.work_ref, s.read_at, s.start_byte, s.next_byte, h.work_json
          FROM thread_reading_sittings s
          LEFT JOIN venue_holdings h ON h.holding_ref = s.holding_ref
          WHERE s.read_at <= ?
          ORDER BY s.read_at ASC, s.rowid ASC
        `).all(to)
      : db.prepare(`
          SELECT thread_id, work_ref, read_at, start_byte, next_byte, NULL AS work_json
          FROM thread_reading_sittings
          WHERE read_at <= ?
          ORDER BY read_at ASC, rowid ASC
        `).all(to);
    const finishedBefore = new Set();
    for (const row of sRows) {
      const entry = get(row.thread_id);
      if (!entry) continue;
      const key = `${row.thread_id}::${row.work_ref}`;
      if (row.read_at > from) {
        entry.sittings += 1;
        if (Number(row.start_byte) === 0 && finishedBefore.has(key)) {
          entry.rereads += 1;
          const kind = workKindOf(row.work_ref, row.work_json);
          if (kind === "news") entry.newsRereads += 1;
          else if (kind === "book") entry.bookRereads += 1;
        }
        const times = sittingsByThread.get(row.thread_id) ?? [];
        times.push(row.read_at);
        sittingsByThread.set(row.thread_id, times);
      }
      if (row.next_byte === null || row.next_byte === undefined) finishedBefore.add(key);
    }
  }

  // Finished, modern works (G3.1 measures unchanged), and set_aside (keeps last_read_at as last real sitting).
  if (tableExists(db, "thread_readings")) {
    const rRows = hasHoldings
      ? db.prepare(`
          SELECT r.thread_id, r.status, r.last_read_at, h.work_json
          FROM thread_readings r
          LEFT JOIN venue_holdings h ON h.holding_ref = r.holding_ref
        `).all()
      : db.prepare("SELECT thread_id, status, last_read_at, NULL AS work_json FROM thread_readings").all();
    for (const r of rRows) {
      const entry = get(r.thread_id);
      if (!entry) continue;
      if (r.status === "set_aside") entry.setAside += 1;
      if (r.last_read_at && r.last_read_at > from && r.last_read_at <= to) {
        const work = r.work_json ? JSON.parse(r.work_json) : null;
        if ((work?.kind ?? "book") !== "book") entry.modernWorks += 1;
        if (r.status === "finished") entry.finished += 1;
      }
    }
  }

  // Peer tellings (G4.2 measure unchanged: source_kind = 'heard').
  if (tableExists(db, "thread_knowledge_events")) {
    const kRows = db.prepare(`
      SELECT thread_id FROM thread_knowledge_events
      WHERE source_kind = 'heard' AND at > ? AND at <= ?
    `).all(from, to);
    for (const r of kRows) {
      const entry = get(r.thread_id);
      if (entry) entry.peerTeachings += 1;
    }
  }

  // Questions (closure, ADR-0044): one opened row + at most one closing row.
  const hasQuestions = tableExists(db, "thread_reading_questions");
  if (hasQuestions) {
    const qRows = db.prepare(`
      SELECT question_id, event, thread_id, at, how
      FROM thread_reading_questions
      WHERE at <= ?
      ORDER BY at ASC, rowid ASC
    `).all(to);
    const byQuestion = new Map();
    for (const r of qRows) {
      const entry = get(r.thread_id);
      if (!entry) continue;
      const q = byQuestion.get(r.question_id) ?? { threadId: r.thread_id, openedAt: null, closedAt: null };
      if (r.event === "opened") q.openedAt = r.at;
      else q.closedAt = r.at;
      byQuestion.set(r.question_id, q);

      if (r.at > from) {
        if (r.event === "opened") entry.questions.opened += 1;
        else if (r.event === "answered") {
          entry.questions.answered += 1;
          if (r.how === "worked_out") entry.questions.workedOut += 1;
          else if (r.how === "told") entry.questions.told += 1;
        } else if (r.event === "cold") entry.questions.cold += 1;
        else if (r.event === "hanging") entry.questions.hanging += 1;
        else if (r.event === "forgotten") entry.questions.forgotten += 1;
      }
    }
    const qsByThread = new Map();
    for (const q of byQuestion.values()) {
      if (!q.openedAt) continue;
      const list = qsByThread.get(q.threadId) ?? [];
      list.push(q);
      qsByThread.set(q.threadId, list);
      if (q.closedAt === null || q.closedAt > to) {
        const entry = get(q.threadId);
        if (entry) entry.questions.heldAtEnd += 1;
      }
    }
    for (const [threadId, entry] of byId.entries()) {
      const qs = qsByThread.get(threadId) ?? [];
      const times = sittingsByThread.get(threadId) ?? [];
      if (times.length === 0) {
        entry.questions.meanHeld = entry.questions.heldAtEnd;
      } else {
        let sum = 0;
        for (const at of times) {
          for (const q of qs) {
            if (q.openedAt <= at && (q.closedAt === null || q.closedAt > at)) sum += 1;
          }
        }
        entry.questions.meanHeld = round2(sum / times.length);
      }
    }
  }

  // People followed (their shoes, ADR-0043).
  // Since ADR-0052 §4 they are happenings read in a story (thread_happenings);
  // older snapshots keep them in thread_story_people.
  const storyPeopleSql = tableExists(db, "thread_happenings")
    ? "SELECT thread_id, happened, appraisal AS struck FROM thread_happenings WHERE reading = 'story' AND at > ? AND at <= ?"
    : tableExists(db, "thread_story_people")
      ? "SELECT thread_id, happened, struck FROM thread_story_people WHERE read_at > ? AND read_at <= ?"
      : null;
  const hasStoryPeople = storyPeopleSql !== null;
  const totalHappened = {};
  if (hasStoryPeople) {
    const pRows = db.prepare(storyPeopleSql).all(from, to);
    for (const r of pRows) {
      const entry = get(r.thread_id);
      if (!entry) continue;
      entry.storyPeople.total += 1;
      if (r.struck === "admire" || r.struck === "ordinary" || r.struck === "dislike") {
        entry.storyPeople.struck[r.struck] += 1;
      }
      const h = String(r.happened ?? "").trim();
      if (h) {
        entry.storyPeople.happened[h] = (entry.storyPeople.happened[h] ?? 0) + 1;
        totalHappened[h] = (totalHappened[h] ?? 0) + 1;
      }
    }
    for (const entry of byId.values()) {
      entry.storyPeople.perSitting = entry.sittings > 0 ? round2(entry.storyPeople.total / entry.sittings) : 0;
    }
  }

  const perThread = [...byId.values()];
  const sum = (fn) => perThread.reduce((acc, t) => acc + fn(t), 0);
  const totalSittings = sum((t) => t.sittings);
  const totalPeople = sum((t) => t.storyPeople.total);
  const meanHeld = perThread.length > 0 ? round2(sum((t) => t.questions.meanHeld) / perThread.length) : 0;
  return {
    hasQuestions,
    hasStoryPeople,
    totals: {
      sittings: totalSittings,
      rereads: sum((t) => t.rereads),
      bookRereads: sum((t) => t.bookRereads),
      newsRereads: sum((t) => t.newsRereads),
      finished: sum((t) => t.finished),
      setAside: sum((t) => t.setAside),
      modernWorks: sum((t) => t.modernWorks),
      peerTeachings: sum((t) => t.peerTeachings),
      questions: {
        opened: sum((t) => t.questions.opened),
        heldAtEnd: sum((t) => t.questions.heldAtEnd),
        meanHeld,
        answered: sum((t) => t.questions.answered),
        workedOut: sum((t) => t.questions.workedOut),
        told: sum((t) => t.questions.told),
        cold: sum((t) => t.questions.cold),
        hanging: sum((t) => t.questions.hanging),
        forgotten: sum((t) => t.questions.forgotten),
      },
      storyPeople: {
        total: totalPeople,
        perSitting: totalSittings > 0 ? round2(totalPeople / totalSittings) : 0,
        struck: {
          admire: sum((t) => t.storyPeople.struck.admire),
          ordinary: sum((t) => t.storyPeople.struck.ordinary),
          dislike: sum((t) => t.storyPeople.struck.dislike),
        },
        happened: totalHappened,
      },
    },
    perThread,
  };
}

// Measure Article XIV ("The catch, not the search") lived experience catch:
// summed felt_intensity per Thread and per UTC day, split into away from home
// vs. at home (and other, e.g. transit or asleep day-lived summaries). Epoch-
// clamped per Thread; unread experiences (felt_intensity IS NULL) weigh 0.2
// (matching experience-potential.mjs) and are counted separately.
export function measureLivedCatch({ db, lived, living, from, to }) {
  const nLiving = Math.max(1, living.length);
  const windowDays = Math.max(0.25, (Date.parse(to) - Date.parse(from)) / DAY_MS);
  const perThread = living.map((t) => ({
    threadId: t.threadId,
    name: t.name ?? t.threadId,
    experiences: 0,
    measured: 0,
    unread: 0,
    catchTotal: 0,
    away: { experiences: 0, catch: 0 },
    home: { experiences: 0, catch: 0 },
    other: { experiences: 0, catch: 0 },
  }));
  const empty = () => ({
    totals: {
      experiences: 0,
      measured: 0,
      unread: 0,
      catchTotal: 0,
      away: { experiences: 0, catch: 0 },
      home: { experiences: 0, catch: 0 },
      other: { experiences: 0, catch: 0 },
      perThreadDay: 0,
    },
    byDay: [],
    retention: { lastVsPrev: null, day3VsDay2: null },
    perThread,
  });
  if (!tableExists(db, "thread_encounter_experiences")) return empty();

  const hasIntensity = db.prepare("PRAGMA table_info(thread_encounter_experiences)")
    .all().some((column) => column.name === "felt_intensity");
  const hasSituations = tableExists(db, "current_situation_records");
  const stmt = hasSituations
    ? db.prepare(`
        SELECT e.situation_id, e.occurred_at, ${hasIntensity ? "e.felt_intensity" : "NULL"} AS felt_intensity,
               s.record_json AS situation_json
        FROM thread_encounter_experiences e
        LEFT JOIN current_situation_records s ON s.situation_id = e.situation_id
        WHERE e.thread_id = ? AND e.occurred_at > ? AND e.occurred_at <= ? AND e.occurred_at >= ?
        ORDER BY e.occurred_at ASC
      `)
    : db.prepare(`
        SELECT situation_id, occurred_at, ${hasIntensity ? "felt_intensity" : "NULL"} AS felt_intensity,
               NULL AS situation_json
        FROM thread_encounter_experiences
        WHERE thread_id = ? AND occurred_at > ? AND occurred_at <= ? AND occurred_at >= ?
        ORDER BY occurred_at ASC
      `);

  const dayBuckets = new Map();
  const dayEntry = (day) => {
    let bucket = dayBuckets.get(day);
    if (bucket === undefined) {
      bucket = {
        day,
        experiences: 0,
        measured: 0,
        unread: 0,
        catchTotal: 0,
        away: { experiences: 0, catch: 0 },
        home: { experiences: 0, catch: 0 },
        other: { experiences: 0, catch: 0 },
      };
      dayBuckets.set(day, bucket);
    }
    return bucket;
  };
  const placeCache = new Map();
  const classifyPlace = (threadId, situationJson) => {
    if (!situationJson) return "other";
    let sit;
    try { sit = JSON.parse(situationJson); } catch { return "other"; }
    if (sit?.wakefulness === "asleep" || sit?.phase !== "at_place" || sit?.location?.kind !== "place") {
      return "other";
    }
    const ref = sit.location.placeRef;
    if (typeof ref !== "string" || !ref) return "other";
    const key = `${threadId}\0${ref}`;
    if (!placeCache.has(key)) {
      const place = lived?.getWorldPlace?.(threadId, ref, { required: false }) ?? null;
      if (place === null) {
        placeCache.set(key, "other");
      } else {
        const isHome = (place.physicalVenue ?? null) === null
          && (place.ownerThreadId === undefined || place.ownerThreadId === null || place.ownerThreadId === threadId);
        placeCache.set(key, isHome ? "home" : "away");
      }
    }
    return placeCache.get(key);
  };

  for (const entry of perThread) {
    const epoch = threadLifeEpoch(db, entry.threadId) ?? "";
    const rows = stmt.all(entry.threadId, from, to, epoch);
    for (const row of rows) {
      const hasVal = row.felt_intensity !== null && row.felt_intensity !== undefined && Number.isFinite(Number(row.felt_intensity));
      const weight = hasVal ? Number(row.felt_intensity) : UNREAD_INTENSITY;
      const bucket = classifyPlace(entry.threadId, row.situation_json);
      const day = dayEntry(String(row.occurred_at).slice(0, 10));

      entry.experiences += 1;
      day.experiences += 1;
      if (hasVal) { entry.measured += 1; day.measured += 1; }
      else { entry.unread += 1; day.unread += 1; }
      entry.catchTotal += weight;
      day.catchTotal += weight;
      entry[bucket].experiences += 1;
      entry[bucket].catch += weight;
      day[bucket].experiences += 1;
      day[bucket].catch += weight;
    }
    entry.catchTotal = round2(entry.catchTotal);
    entry.away.catch = round2(entry.away.catch);
    entry.home.catch = round2(entry.home.catch);
    entry.other.catch = round2(entry.other.catch);
  }

  const byDay = [...dayBuckets.values()]
    .sort((a, b) => a.day.localeCompare(b.day))
    .map((d) => ({
      day: d.day,
      experiences: d.experiences,
      measured: d.measured,
      unread: d.unread,
      catchTotal: round2(d.catchTotal),
      perThread: round2(d.catchTotal / nLiving),
      away: { experiences: d.away.experiences, catch: round2(d.away.catch) },
      home: { experiences: d.home.experiences, catch: round2(d.home.catch) },
      other: { experiences: d.other.experiences, catch: round2(d.other.catch) },
    }));

  const sum = (fn) => perThread.reduce((acc, t) => acc + fn(t), 0);
  const totalCatch = round2(sum((t) => t.catchTotal));
  const lastVsPrev = byDay.length >= 2 && byDay.at(-2).catchTotal > 0
    ? round2(byDay.at(-1).catchTotal / byDay.at(-2).catchTotal) : null;
  const day3VsDay2 = byDay.length >= 3 && byDay[1].catchTotal > 0
    ? round2(byDay[2].catchTotal / byDay[1].catchTotal) : null;

  return {
    totals: {
      experiences: sum((t) => t.experiences),
      measured: sum((t) => t.measured),
      unread: sum((t) => t.unread),
      catchTotal: totalCatch,
      away: { experiences: sum((t) => t.away.experiences), catch: round2(sum((t) => t.away.catch)) },
      home: { experiences: sum((t) => t.home.experiences), catch: round2(sum((t) => t.home.catch)) },
      other: { experiences: sum((t) => t.other.experiences), catch: round2(sum((t) => t.other.catch)) },
      perThreadDay: round2(totalCatch / (nLiving * windowDays)),
    },
    byDay,
    retention: { lastVsPrev, day3VsDay2 },
    perThread,
  };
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
  worldFailures = [],
  socialFriction = null,
  controlRun = null,
  ambienceAb = false,
  meta = {},
}) {
  const run = readWorldRun({ path: sqlitePath, from, to, captures, modelCalls, worldFailures });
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

    // G4.3: returning human-Thread working continuity (measured only when human visits exist in World DB)
    let g43Leaf = null;
    if (tableExists(db, "thread_human_encounters")) {
      const hRows = db.prepare(`
        SELECT thread_id, visitor_principal, encounter_ref, experience_ref, occurred_at
        FROM thread_human_encounters
        WHERE occurred_at <= ?
      `).all(to);
      if (hRows.length > 0) {
        const pairCounts = new Map();
        const visitorPrincipals = new Set();
        const refsByPair = new Map();
        for (const r of hRows) {
          visitorPrincipals.add(r.visitor_principal);
          const key = `${r.thread_id}::${r.visitor_principal}`;
          pairCounts.set(key, (pairCounts.get(key) ?? 0) + 1);
          const set = refsByPair.get(key) ?? new Set();
          set.add(r.encounter_ref);
          if (r.experience_ref) set.add(r.experience_ref);
          refsByPair.set(key, set);
        }
        const returningPairs = [...pairCounts.entries()].filter(([, n]) => n >= 2);
        let rememberedPairs = 0;
        if (tableExists(db, "autobiographical_memory_records")) {
          const mRows = db.prepare(`
            SELECT thread_id, json_extract(record_json, '$.eventRefs') AS event_refs
            FROM autobiographical_memory_records
            WHERE status = 'current'
          `).all();
          const memRefsByThread = new Map();
          for (const m of mRows) {
            const list = memRefsByThread.get(m.thread_id) ?? new Set();
            for (const ref of JSON.parse(m.event_refs ?? "[]")) list.add(ref);
            memRefsByThread.set(m.thread_id, list);
          }
          for (const [key] of returningPairs) {
            const [tid] = key.split("::");
            const mRefs = memRefsByThread.get(tid);
            const pRefs = refsByPair.get(key);
            if (mRefs && pRefs && [...pRefs].some((ref) => mRefs.has(ref))) rememberedPairs += 1;
          }
        }
        let humanRegardCount = 0;
        if (tableExists(db, "thread_happenings")) {
          humanRegardCount = db.prepare(`
            SELECT COUNT(*) AS n FROM thread_happenings
            WHERE reading = 'regard' AND party LIKE 'person_%' AND at <= ?
          `).get(to).n;
        } else if (tableExists(db, "thread_perceived_regard")) {
          humanRegardCount = db.prepare(`
            SELECT COUNT(*) AS n FROM thread_perceived_regard
            WHERE person_thread_id LIKE 'person_%' AND as_of <= ?
          `).get(to).n;
        }
        // 1 structural (+0.30 witness live) + 2 behavioral (+0.40 recall + +0.30 trust/regard shift)
        const g43Raw = round2(clamp(
          0.30
          + (rememberedPairs > 0 ? 0.40 : 0.00)
          + (returningPairs.length > 0 && humanRegardCount > 0 ? 0.30 : 0.00),
          -1, 1,
        ));
        g43Leaf = {
          id: "G4.3",
          score: g43Raw,
          evidenceKind: "behavioral",
          rehearsal,
          gap: `${hRows.length} opted-in human visit(s) across ${visitorPrincipals.size} visitor(s), ${returningPairs.length} returning pair(s), ${rememberedPairs} with Thread-retained memory, ${humanRegardCount} perceived-regard act(s).`,
        };
      }
    }

    // G5.1: ambience A/B only when explicitly requested via --ambience
    let g51Leaf = null;
    let abSummary = null;
    if (controlRun && ambienceAb) {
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

    // G1.1–G1.3: real standalone Work Market & Banking rehearsal evidence (when present)
    const economy = measureEconomicLife({ runDir: dirname(sqlitePath) });
    const g1Leaves = [];
    if (economy && economy.offers > 0) {
      const totalDecisions = economy.decisions.accept + economy.decisions.counter
        + economy.decisions.clarify + economy.decisions.refuse;
      const distinctDecisions = Object.values(economy.decisions).filter((n) => n > 0).length;
      const g11Score = round2(clamp(
        (totalDecisions > 0 ? 0.30 : 0)
        + (distinctDecisions >= 2 ? 0.25 : 0)
        + (economy.deliverables > 0 ? 0.20 : 0)
        + (economy.verdicts.accepted > 0 ? 0.25 : 0),
        -1, 1,
      ));
      const g12Score = !economy.ledgerBalanced
        ? -1.00
        : round2(clamp(
          (economy.contracts > 0 ? 0.30 : 0)
          + (economy.escrows.held > 0 ? 0.25 : 0)
          + ((economy.escrows.released + economy.escrows.refunded) > 0 ? 0.25 : 0)
          + (economy.positiveThreads > 0 ? 0.20 : 0),
          -1, 1,
        ));
      const totalVerdicts = economy.verdicts.accepted + economy.verdicts.rejected
        + economy.verdicts.revision_requested + economy.verdicts.disputed;
      const g13Score = round2(clamp(
        (totalVerdicts > 0 ? 0.30 : 0)
        + (economy.settledCredits > 0 ? 0.30 : 0)
        + (economy.verdicts.rejected > 0 && economy.escrows.refunded > 0 ? 0.40 : 0),
        -1, 1,
      ));
      g1Leaves.push(
        {
          id: "G1.1",
          score: g11Score,
          evidenceKind: "behavioral",
          rehearsal,
          gap: `${economy.offers} offers appraised (accept=${economy.decisions.accept}, counter=${economy.decisions.counter}, clarify=${economy.decisions.clarify}, refuse=${economy.decisions.refuse}), ${economy.deliverables} deliverables, ${economy.verdicts.accepted} accepted.`,
        },
        {
          id: "G1.2",
          score: g12Score,
          evidenceKind: "behavioral",
          rehearsal,
          gap: `${economy.contracts} SHA-256 bound contract(s), escrows held=${economy.escrows.held} released=${economy.escrows.released} refunded=${economy.escrows.refunded}, double-entry balanced=${economy.ledgerBalanced} (${economy.postingCount} postings), ${economy.positiveThreads} Thread(s) with positive FC balance.`,
        },
        {
          id: "G1.3",
          score: g13Score,
          evidenceKind: "behavioral",
          rehearsal,
          gap: `${totalVerdicts} buyer verdict(s) (accepted=${economy.verdicts.accepted}, rejected=${economy.verdicts.rejected}), ${economy.settledCredits} FC settled.`,
        },
      );
    }

    const leaves = [
      ...g1Leaves,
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
      ...(g43Leaf ? [g43Leaf] : []),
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

    // Reading, their-shoes (ADR-0043), and closure (ADR-0044) Step 3 metrics
    const reading = measureReadingLife({ db, living: run.living, from, to });
    // Article XIV ("The catch, not the search"): summed felt_intensity away vs home, day over day
    const livedCatch = measureLivedCatch({ db, lived, living: run.living, from, to });
    // M1 gate & moments reader: moments/turn, moments/occasion, pair warmth, PROPOSE/AGREE/kept, told_about, friend-learned venues
    const m1 = measureMomentsAndM1({ db, experience, lived, living: run.living, from, to, costUsd: meta.costUsd ?? null });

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
        reading,
        livedCatch,
        m1,
        economy,
        checkpoint: meta?.checkpoint ?? null,
      },
    };
  } finally {
    experience.close?.();
    lived.close?.();
    db.close();
  }
}

// Measure G1 economic participation directly from standalone work-market.sqlite
// and banking.sqlite stores written alongside world.sqlite during rehearsals.
export function measureEconomicLife({ runDir }) {
  const wmPath = join(runDir, "work-market.sqlite");
  const bkPath = join(runDir, "banking.sqlite");
  if (!existsSync(wmPath) || !existsSync(bkPath)) return null;

  const wm = new DatabaseSync(wmPath, { readOnly: true });
  const bk = new DatabaseSync(bkPath, { readOnly: true });
  try {
    const offers = tableExists(wm, "work_offers")
      ? wm.prepare("SELECT COUNT(*) AS n FROM work_offers").get().n : 0;
    const bids = tableExists(wm, "work_bids")
      ? wm.prepare("SELECT COUNT(*) AS n FROM work_bids").get().n : 0;
    const responseRows = tableExists(wm, "work_responses")
      ? wm.prepare("SELECT decision, COUNT(*) AS n FROM work_responses GROUP BY decision").all() : [];
    const contracts = tableExists(wm, "work_contracts")
      ? wm.prepare("SELECT COUNT(*) AS n, COALESCE(SUM(agreed_credits), 0) AS total_credits FROM work_contracts").get()
      : { n: 0, total_credits: 0 };
    const deliverables = tableExists(wm, "work_deliverables")
      ? wm.prepare("SELECT COUNT(*) AS n FROM work_deliverables").get().n : 0;
    const outcomeRows = tableExists(wm, "work_outcomes")
      ? wm.prepare("SELECT verdict, COUNT(*) AS n, COALESCE(SUM(settled_credits), 0) AS credits FROM work_outcomes GROUP BY verdict").all()
      : [];

    const decisions = { accept: contracts.n, counter: 0, clarify: 0, refuse: 0 };
    for (const r of responseRows) decisions[r.decision] = r.n;
    const verdicts = { accepted: 0, revision_requested: 0, rejected: 0, disputed: 0 };
    let settledCredits = 0;
    for (const r of outcomeRows) {
      verdicts[r.verdict] = r.n;
      settledCredits += Number(r.credits ?? 0);
    }

    const postingSum = tableExists(bk, "bank_postings")
      ? bk.prepare("SELECT COALESCE(SUM(signed_amount), 0) AS net, COUNT(*) AS n FROM bank_postings").get()
      : { net: 0, n: 0 };
    const escrowHolds = tableExists(bk, "bank_escrow_holds")
      ? bk.prepare("SELECT COUNT(*) AS n FROM bank_escrow_holds").get().n : 0;
    const escrowResRows = tableExists(bk, "bank_escrow_resolutions")
      ? bk.prepare("SELECT action, COUNT(*) AS n FROM bank_escrow_resolutions GROUP BY action").all() : [];
    const escrows = { held: escrowHolds, released: 0, refunded: 0 };
    for (const r of escrowResRows) escrows[r.action] = r.n;

    const threadBalanceRows = tableExists(bk, "bank_postings") && tableExists(bk, "bank_accounts")
      ? bk.prepare(`
          SELECT a.account_ref, COALESCE(SUM(p.signed_amount), 0) AS balance
          FROM bank_accounts a
          LEFT JOIN bank_postings p ON p.account_ref = a.account_ref
          WHERE a.owner_kind = 'thread'
          GROUP BY a.account_ref
        `).all()
      : [];
    const positiveThreads = threadBalanceRows.filter((r) => r.balance > 0).length;

    return Object.freeze({
      offers,
      bids,
      decisions,
      contracts: contracts.n,
      agreedCredits: contracts.total_credits,
      deliverables,
      verdicts,
      settledCredits,
      escrows,
      ledgerBalanced: postingSum.net === 0,
      postingCount: postingSum.n,
      threadAccounts: threadBalanceRows.length,
      positiveThreads,
    });
  } finally {
    wm.close();
    bk.close();
  }
}

export function formatReadingClosureLines(reading, controlReading = null) {
  if (!reading) return [];
  const t = reading.totals;
  const hasAny = controlReading !== null
    || t.sittings > 0 || t.finished > 0 || t.modernWorks > 0 || t.setAside > 0
    || t.questions.opened > 0 || t.questions.heldAtEnd > 0 || t.storyPeople.total > 0;
  if (!hasAny) return [];

  const fmtDelta = (after, before) => {
    const d = round2(after - before);
    return `${before} -> ${after} (${d > 0 ? `+${d}` : d})`;
  };
  const lines = [controlReading ? "Reading, Their-Shoes & Closure (A/B: control -> treatment):" : "Reading, Their-Shoes & Closure:"];
  if (controlReading) {
    const c = controlReading.totals;
    const cBook = c.bookRereads ?? 0;
    const cNews = c.newsRereads ?? 0;
    lines.push(
      `  Cohort: sittings ${fmtDelta(t.sittings, c.sittings)} · finished ${fmtDelta(t.finished, c.finished)} · rereads ${fmtDelta(t.rereads, c.rereads)} (books ${cBook}->${t.bookRereads}, news ${cNews}->${t.newsRereads}) · modern ${fmtDelta(t.modernWorks, c.modernWorks)} · set_aside ${fmtDelta(t.setAside, c.setAside)} · tellings ${fmtDelta(t.peerTeachings, c.peerTeachings)}`,
      `  Questions: opened ${fmtDelta(t.questions.opened, c.questions.opened)} · heldEnd ${fmtDelta(t.questions.heldAtEnd, c.questions.heldAtEnd)} · meanHeld ${fmtDelta(t.questions.meanHeld, c.questions.meanHeld)} · answered ${fmtDelta(t.questions.answered, c.questions.answered)} (worked ${t.questions.workedOut} / told ${t.questions.told}) · cold ${t.questions.cold} · hanging ${t.questions.hanging} · forgotten ${t.questions.forgotten}`,
      `  Their shoes: people ${fmtDelta(t.storyPeople.total, c.storyPeople.total)} (${t.storyPeople.perSitting}/sitting) · struck admire=${t.storyPeople.struck.admire} ordinary=${t.storyPeople.struck.ordinary} dislike=${t.storyPeople.struck.dislike}`,
    );
  } else {
    lines.push(
      `  Cohort: sittings=${t.sittings} · finished=${t.finished} · rereads=${t.rereads} (books=${t.bookRereads}/news=${t.newsRereads}) · modern=${t.modernWorks} · set_aside=${t.setAside} · tellings=${t.peerTeachings}`,
      `  Questions: opened=${t.questions.opened} · heldEnd=${t.questions.heldAtEnd} · meanHeld=${t.questions.meanHeld} · answered=${t.questions.answered} (worked=${t.questions.workedOut}/told=${t.questions.told}) · cold=${t.questions.cold} · hanging=${t.questions.hanging} · forgotten=${t.questions.forgotten}`,
      `  Their shoes: people=${t.storyPeople.total} (${t.storyPeople.perSitting}/sitting) · struck admire=${t.storyPeople.struck.admire} ordinary=${t.storyPeople.struck.ordinary} dislike=${t.storyPeople.struck.dislike}`,
    );
  }
  const topHappened = Object.entries(t.storyPeople.happened).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 6);
  if (topHappened.length > 0) {
    lines.push(`  Happened: ${topHappened.map(([k, v]) => `${k}=${v}`).join(" · ")}`);
  }
  if (reading.perThread.length > 0) {
    lines.push("  Per Thread (sit / fin / rer[b:n] / mod / aside | Q op/held/ans[w:t]/cold | people [adm:ord:dis] | tell):");
    for (const row of reading.perThread) {
      const q = row.questions;
      const p = row.storyPeople;
      lines.push(
        `    ${String(row.name).padEnd(16)} ${String(row.sittings).padStart(3)} / ${String(row.finished).padStart(2)} / ${String(row.rereads).padStart(2)}[${row.bookRereads}:${row.newsRereads}] / ${String(row.modernWorks).padStart(2)} / ${String(row.setAside).padStart(2)}`
        + ` | Q ${q.opened}/${q.heldAtEnd}(avg ${q.meanHeld})/${q.answered}[${q.workedOut}:${q.told}]/${q.cold}`
        + ` | P ${p.total}[${p.struck.admire}:${p.struck.ordinary}:${p.struck.dislike}]`
        + ` | tell ${row.peerTeachings}`,
      );
    }
  }
  return lines;
}

export function formatLivedCatchLines(livedCatch, controlCatch = null) {
  if (!livedCatch) return [];
  const t = livedCatch.totals;
  if (t.experiences === 0 && controlCatch === null) return [];
  const fmtDelta = (after, before) => {
    const d = round2(after - before);
    return `${before.toFixed(2)} -> ${after.toFixed(2)} (${d > 0 ? `+${d.toFixed(2)}` : d.toFixed(2)})`;
  };
  const lines = [
    controlCatch
      ? "Lived Catch (Article XIV · summed felt_intensity, A/B control -> treatment):"
      : "Lived Catch (Article XIV · summed felt_intensity, unread=0.2):",
  ];
  if (controlCatch) {
    const c = controlCatch.totals;
    lines.push(
      `  Cohort: total ${fmtDelta(t.catchTotal, c.catchTotal)} (${t.perThreadDay.toFixed(2)}/Thread-day, ${t.experiences} exp: ${t.measured} measured, ${t.unread} unread)`
      + ` · away ${fmtDelta(t.away.catch, c.away.catch)} (${t.away.experiences} exp)`
      + ` · home ${fmtDelta(t.home.catch, c.home.catch)} (${t.home.experiences} exp)`
      + (t.other.experiences > 0 || c.other.experiences > 0 ? ` · other ${fmtDelta(t.other.catch, c.other.catch)}` : ""),
    );
  } else {
    lines.push(
      `  Cohort: total=${t.catchTotal.toFixed(2)} (${t.perThreadDay.toFixed(2)}/Thread-day, ${t.experiences} exp: ${t.measured} measured, ${t.unread} unread)`
      + ` · away=${t.away.catch.toFixed(2)} (${t.away.experiences} exp)`
      + ` · home=${t.home.catch.toFixed(2)} (${t.home.experiences} exp)`
      + (t.other.experiences > 0 ? ` · other=${t.other.catch.toFixed(2)} (${t.other.experiences} exp)` : ""),
    );
  }
  if (livedCatch.byDay.length > 0) {
    lines.push("  By day:");
    for (const d of livedCatch.byDay) {
      lines.push(
        `    ${d.day}  total=${d.catchTotal.toFixed(2).padStart(6)} (${d.perThread.toFixed(2)}/Thread)`
        + ` · away=${d.away.catch.toFixed(2).padStart(6)} (${d.away.experiences} exp)`
        + ` · home=${d.home.catch.toFixed(2).padStart(6)} (${d.home.experiences} exp)`
        + (d.other.experiences > 0 ? ` · other=${d.other.catch.toFixed(2)} (${d.other.experiences} exp)` : ""),
      );
    }
  }
  if (livedCatch.retention.lastVsPrev !== null || livedCatch.retention.day3VsDay2 !== null) {
    const parts = [];
    if (livedCatch.retention.lastVsPrev !== null) parts.push(`last/prev=${livedCatch.retention.lastVsPrev.toFixed(2)}`);
    if (livedCatch.retention.day3VsDay2 !== null) parts.push(`day3/day2=${livedCatch.retention.day3VsDay2.toFixed(2)} (target >= 0.50)`);
    lines.push(`  Retention: ${parts.join(" · ")}`);
  }
  if (livedCatch.perThread.some((row) => row.experiences > 0)) {
    lines.push("  Per Thread (total | away [exp] | home [exp] | other [exp] | meas/unrd):");
    for (const row of livedCatch.perThread) {
      lines.push(
        `    ${String(row.name).padEnd(16)} ${row.catchTotal.toFixed(2).padStart(6)}`
        + ` | away ${row.away.catch.toFixed(2).padStart(6)} [${String(row.away.experiences).padStart(2)}]`
        + ` | home ${row.home.catch.toFixed(2).padStart(6)} [${String(row.home.experiences).padStart(2)}]`
        + ` | other ${row.other.catch.toFixed(2).padStart(5)} [${String(row.other.experiences).padStart(2)}]`
        + ` | ${row.measured}/${row.unread}`,
      );
    }
  }
  return lines;
}

export function formatScorecardReport({
  scorecard,
  baseline = normalizeGoalScorecard(BASELINE_GOAL_SCORECARD),
  chainAudit = null,
  diagnostics = null,
  controlReading = null,
  controlCatch = null,
  outPath = null,
}) {
  const diff = compareScorecards(baseline, scorecard);
  const g0Delta = round2(scorecard.northStar.mean - baseline.northStar.mean);
  const cp = diagnostics?.checkpoint ?? null;
  const haltedTag = cp?.verdict === "fail"
    ? ` [HALTED day-${cp.day ?? 1} checkpoint: ${(cp.failed ?? []).join("; ")}]`
    : "";
  const lines = [
    `FIBRE GOAL SCORECARD · ${scorecard.source} (${scorecard.environment}${scorecard.gitSha ? ` · ${shortSha(scorecard.gitSha)}` : ""})${haltedTag}`,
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
    const readingLines = formatReadingClosureLines(diagnostics.reading, controlReading);
    if (readingLines.length > 0) {
      lines.push("");
      for (const line of readingLines) lines.push(line);
    }
    const catchLines = formatLivedCatchLines(diagnostics.livedCatch, controlCatch);
    if (catchLines.length > 0) {
      lines.push("");
      for (const line of catchLines) lines.push(line);
    }
    const m1Lines = formatMomentsAndM1Lines(diagnostics.m1);
    if (m1Lines.length > 0) {
      lines.push("");
      for (const line of m1Lines) lines.push(line);
    }
    if (diagnostics.economy) {
      const e = diagnostics.economy;
      lines.push(
        "",
        `Economy (G1 · ADR-0047): offers=${e.offers} (accept=${e.decisions.accept}, counter=${e.decisions.counter}, clarify=${e.decisions.clarify}, refuse=${e.decisions.refuse}) · contracts=${e.contracts} · deliverables=${e.deliverables} · verdicts accepted=${e.verdicts.accepted}/rejected=${e.verdicts.rejected} · escrows held=${e.escrows.held}/rel=${e.escrows.released}/ref=${e.escrows.refunded} · settled=${e.settledCredits} FC · balanced=${e.ledgerBalanced}`,
      );
    }
  }
  if (chainAudit) {
    lines.push("");
    for (const line of formatChainAuditLines(chainAudit)) lines.push(line);
  }
  if (outPath) {
    const adminOrigin = environmentOrigin(loadCloudflareHostsSync(), "staging", "admin");
    lines.push("", `Wrote ${outPath} (load at ${adminOrigin}/goals)`);
  }
  return lines.join("\n");
}

async function loadRehearsalDir(dirPath, hours) {
  const dir = resolve(dirPath);
  const report = JSON.parse(await readFile(join(dir, "report.json"), "utf8"));
  const lines = (await readFile(join(dir, "events.jsonl"), "utf8")).split("\n");
  const captures = lines.filter((line) => line.startsWith('{"event":"model-capture"')).map((line) => JSON.parse(line));
  const modelCalls = lines.filter((line) => line.startsWith('{"event":"model-call"')).map((line) => JSON.parse(line));
  const worldFailures = extractWorldFailures(lines);
  let socialFriction = null;
  try { socialFriction = JSON.parse(await readFile(join(dir, "social-friction.json"), "utf8")); } catch {}
  const from = hours === null
    ? report.from
    : new Date(Math.max(Date.parse(report.from), Date.parse(report.to) - hours * HOUR_MS)).toISOString();
  return { dir, report, from, to: report.to, captures, modelCalls, worldFailures, socialFriction, sqlitePath: join(dir, "world.sqlite") };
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
  const opts = { run: null, against: null, ambience: false, snapshot: null, latestRun: false, latestSnapshot: false, hours: null, out: null, json: false };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--run") opts.run = argv[++i];
    else if (arg.startsWith("--run=")) opts.run = arg.slice(6);
    else if (arg === "--against") opts.against = argv[++i];
    else if (arg.startsWith("--against=")) opts.against = arg.slice(10);
    else if (arg === "--ambience") opts.ambience = true;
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
  if (opts.hours !== null && !(opts.hours > 0)) throw new TypeError(USAGE);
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
  let controlReading = null;
  let controlCatch = null;
  if (opts.run) {
    const treat = await loadRehearsalDir(opts.run, opts.hours);
    let controlRun = null;
    if (opts.against) {
      const ctrl = await loadRehearsalDir(opts.against, opts.hours);
      controlRun = readWorldRun({ path: ctrl.sqlitePath, from: ctrl.from, to: ctrl.to, captures: ctrl.captures, modelCalls: ctrl.modelCalls, worldFailures: ctrl.worldFailures });
      const ctrlDb = new DatabaseSync(ctrl.sqlitePath, { readOnly: true });
      const ctrlStorage = { ...localWorldStateStorage(ctrl.sqlitePath, { driverId: "sqlite-goal-score-ctrl" }), schemaReady: true };
      const ctrlLived = openLivedNowInspectionStore(ctrlStorage);
      try {
        controlReading = measureReadingLife({ db: ctrlDb, living: controlRun.living, from: ctrl.from, to: ctrl.to });
        controlCatch = measureLivedCatch({ db: ctrlDb, lived: ctrlLived, living: controlRun.living, from: ctrl.from, to: ctrl.to });
      } finally {
        ctrlLived.close?.();
        ctrlDb.close();
      }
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
      worldFailures: treat.worldFailures,
      socialFriction: treat.socialFriction,
      controlRun,
      ambienceAb: opts.ambience,
      meta: treat.report,
    });
  } else {
    const sqlitePath = resolve(opts.snapshot);
    let meta = {};
    try { meta = JSON.parse(await readFile(`${sqlitePath}.json`, "utf8")); } catch {}
    const to = meta.at ?? new Date().toISOString();
    const hours = opts.hours ?? 48;
    const from = new Date(Date.parse(to) - hours * HOUR_MS).toISOString();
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
    console.log(JSON.stringify({
      ...result.payload,
      northStar: result.scorecard.northStar,
      diagnostics: {
        ...result.diagnostics,
        ...(controlReading ? { controlReading } : {}),
        ...(controlCatch ? { controlCatch } : {}),
      },
    }, null, 2));
  } else {
    console.log(formatScorecardReport({
      scorecard: result.scorecard,
      chainAudit: result.run.chainAudit,
      diagnostics: result.diagnostics,
      controlReading,
      controlCatch,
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
