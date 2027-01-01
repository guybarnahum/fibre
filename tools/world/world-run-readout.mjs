// What each living Thread did over a stretch of a World's time, read from the
// World's own records: the moments it lived and where, whom it met, what the
// World showed it and what it noticed, and what it wrote and kept. Counts for
// an operator comparing two rehearsals; the records themselves are the story.
// The same reading serves a staging snapshot (world:readout) and a rehearsal.
import { DatabaseSync } from "node:sqlite";
import { spearmanRho } from "../dry-run/cohort.mjs";
import { localWorldStateStorage } from "../shared/local-world-state.mjs";
import { openLivedNowInspectionStore } from "#services/world-kernel/src/lived-now-store.mjs";
import { openLivedExperienceInspectionStore } from "#services/world-kernel/src/lived-experience-store.mjs";
import { threadLifeEpoch } from "#services/world-kernel/src/world-state-storage.mjs";
import { repeatedGround } from "#services/world-kernel/src/repeated-ground.mjs";
import { closeness, decodeMeaning } from "#services/world-kernel/src/meaning-vectors.mjs";
import { unboundContext } from "#services/world-kernel/src/live-world-place.mjs";
import { evaluateIntrinsicRegulation } from "#core/src/intrinsic-regulation.mjs";
import { DEFAULT_ORGANISM_POLICY } from "#core/src/organism-policy.mjs";
import { ASKED_IN_FULL, standInsFor } from "#integrations/ai/reasoning/stand-ins.mjs";
import { formatMomentsAndM1Lines, measureMomentsAndM1 } from "../validation/social-moments-metrics.mjs";

// The urges whose differences a rehearsal of place and company should show.
const URGES = ["sensory_load", "social_contact", "social_energy"];
const HOUR_MS = 3_600_000, DAY_MS = 86_400_000;
// World's own bands (world-arrival-perception.mjs, exchange-meaning.mjs): a
// book under OTHER_THAN to the named ground is felt as "Something other than"
// it; a talk under ON_GROUND is off that ground.
const OTHER_THAN = 0.45, ON_GROUND = 0.65;

// G3.1 carryover (goal-tree scorecard; Tuesday Dec 1): when a Thread full of
// its named ground was offered books felt as "Something other than" it, did
// what it took up and talked about next leave that ground?
//  - A felt glance: one whose books World measured by meaning, which it does
//    only while that fullness is felt and the ground named.
//  - Its ground: where the Thread's exchanges clustered then, as World finds
//    it (repeatedGround; the named one is kept within 0.85 of it).
//  - After it: the book it took up there, and its exchanges in the next 24 h,
//    each counted once, for the latest felt glance before it.
//  - Carryover: the share of those acts under ON_GROUND to that ground. The
//    same share in the 24 h before each such glance is its baseline.
export function carryoverOf({ db, experience, threadId, from, to }) {
  const meaning = db.prepare("SELECT vector FROM exchange_meanings WHERE exchange_ref=?");
  const vectorOf = (ref) => { const row = meaning.get(ref); return row ? decodeMeaning(row.vector) : null; };
  const glances = db.prepare(`SELECT occurred_at AS at, items_json, focus FROM thread_glances
    WHERE thread_id=? AND occurred_at>? AND occurred_at<=? ORDER BY occurred_at`).all(threadId, from, to)
    .map((row) => { const items = JSON.parse(row.items_json);
      return { at: row.at, items, focus: row.focus,
        books: items.filter((item) => item.kind === "book").map((item) => ({ ref: item.ref, vector: vectorOf(`book:${item.ref}`) })) }; })
    .filter((glance) => glance.books.some((book) => book.vector !== null))
    .map((glance) => ({ ...glance, ground: repeatedGround({ experienceStore: experience, threadId, at: glance.at }) }))
    .filter((glance) => glance.ground !== null)
    .map((glance) => ({ ...glance, other: glance.books.some((book) => book.vector !== null && closeness(book.vector, glance.ground.vector) < OTHER_THAN) }));
  const acts = [];
  for (const glance of glances) {
    const chosen = glance.focus === null ? null : glance.items[glance.focus];
    const book = chosen?.kind === "book" ? glance.books.find((item) => item.ref === chosen.ref) : null;
    if (book?.vector) acts.push({ at: glance.at, vector: book.vector });
  }
  const exchanges = [];
  for (let until = to; ;) {
    const page = experience.listRecentExchangeTexts(threadId, { since: from, until, limit: 24 });
    const fresh = page.filter((item) => !exchanges.some((seen) => seen.ref === item.ref));
    exchanges.push(...fresh);
    if (fresh.length === 0 || page.length < 24) break;
    until = page.at(-1).at;
  }
  let unmeasured = 0;
  for (const exchange of exchanges) {
    const vector = vectorOf(exchange.ref);
    if (vector === null) unmeasured += 1; else acts.push({ at: exchange.at, vector });
  }
  const after = [0, 0], before = [0, 0];
  const count = (tally, act, glance) => { tally[1] += 1; if (closeness(act.vector, glance.ground.vector) < ON_GROUND) tally[0] += 1; };
  for (const act of acts) {
    const last = glances.findLast((glance) => glance.at <= act.at && Date.parse(act.at) - Date.parse(glance.at) <= DAY_MS);
    if (last?.other) count(after, act, last);
    const next = glances.find((glance) => glance.at > act.at && Date.parse(glance.at) - Date.parse(act.at) <= DAY_MS);
    if (next?.other) count(before, act, next);
  }
  return { feltGlances: glances.length, otherGlances: glances.filter((glance) => glance.other).length, after, before, unmeasured };
}

// G3.2 (scorecard): where its own account says its days are spent, whether
// that is a real place, whether it went there in the last seven days, and
// whether it reconsidered (the learning-place gap, Nov 29).
export function livelihoodOf({ db, lived, threadId, to, offers = new Map() }) {
  const floor = threadLifeEpoch(db, threadId) ?? "";
  const row = db.prepare(`SELECT revision, formed_by, as_of, livelihood_json FROM thread_livelihood
    WHERE thread_id=? AND as_of>=? ORDER BY revision DESC LIMIT 1`).get(threadId, floor);
  if (row === undefined) return null;
  const livelihood = JSON.parse(row.livelihood_json);
  const place = livelihood.placeRef ? lived.getWorldPlace(threadId, livelihood.placeRef, { required: false }) : null;
  const visits = livelihood.placeRef === null ? 0 : db.prepare(`SELECT COUNT(*) AS n FROM current_situation_records
    WHERE thread_id=? AND established_at>? AND established_at<=? AND json_extract(record_json,'$.phase')='at_place'
      AND json_extract(record_json,'$.location.placeRef')=?`)
    .get(threadId, new Date(Date.parse(to) - 7 * DAY_MS).toISOString(), to, livelihood.placeRef).n;
  return { place: place?.displayName ?? livelihood.place ?? null, real: livelihood.placeRef !== null && !unboundContext(place),
    reconsidered: row.formed_by === "consolidation", revision: row.revision, visits7d: visits, offered: offers.get(threadId) ?? null };
}

// G5.1 (scorecard; Thursday's ambience A/B): where each Thread's waking hours
// went, by the crowd World described there. Hours at a public venue, at one
// World called busy or crowded, among some people or more, and at its most
// visited venue; waking hours at home. Each situation lasts until the next.
const BUSY = new Set(["busy", "crowded"]), SOME = new Set(["some", "busy", "crowded"]);
export function placeHoursOf({ db, lived, threadId, from, to }) {
  const situations = db.prepare(`SELECT situation_id, established_at, record_json FROM current_situation_records
    WHERE thread_id=? AND established_at<=? ORDER BY established_at`).all(threadId, to)
    .filter((row, index, all) => index + 1 >= all.length || all[index + 1].established_at > from);
  const crowd = db.prepare(`SELECT json_extract(ambience_json,'$.crowding') AS crowding FROM world_ambience_records
    WHERE thread_id=? AND situation_id=? ORDER BY at DESC LIMIT 1`);
  const hours = { awake: 0, home: 0, public: 0, busy: 0, amongSome: 0, described: 0 }, byVenue = new Map();
  situations.forEach((row, index) => {
    const situation = JSON.parse(row.record_json);
    const start = Math.max(Date.parse(from), Date.parse(row.established_at));
    const end = Math.min(Date.parse(to), index + 1 < situations.length ? Date.parse(situations[index + 1].established_at) : Date.parse(to));
    if (end <= start || situation.phase !== "at_place" || situation.wakefulness === "asleep") return;
    const h = (end - start) / 3_600_000, ref = situation.location.placeRef;
    hours.awake += h;
    if ((lived.getWorldPlace(threadId, ref, { required: false })?.physicalVenue ?? null) === null) { hours.home += h; return; }
    hours.public += h;
    byVenue.set(ref, (byVenue.get(ref) ?? 0) + h);
    const described = crowd.get(threadId, row.situation_id)?.crowding ?? null;
    if (described === null) return;
    hours.described += h;
    if (BUSY.has(described)) hours.busy += h;
    if (SOME.has(described)) hours.amongSome += h;
  });
  return { ...hours, topVenue: Math.max(0, ...byVenue.values()), venues: byVenue.size };
}

// How hard a busy, lively, bright room presses this Body, through the core:
// the inherited sensory gain as the Body expresses it (no gene is read here).
const AMBIENT_POLICY = { ...DEFAULT_ORGANISM_POLICY, enabledFamilies: [...DEFAULT_ORGANISM_POLICY.enabledFamilies, "sensory_load"] };
export function busyRoomPress(thread) {
  return evaluateIntrinsicRegulation({ organismPolicy: AMBIENT_POLICY, urgeProjection: thread.genome?.urgeProjection ?? null,
    perceptFrame: { asOf: "2026-11-30T12:00:00.000Z", evidenceRefs: ["reference:busy-room"],
      environment: { soundLoad: 0.65, crowding: 0.7, lightLevel: 0.8 } } })
    .drives.find((item) => item.family === "sensory_load")?.pressure ?? 0;
}
const CROWD_SENSITIVE = new Set(["space", "reduced_motion"]);

// The places each Thread had on offer when it formed or reconsidered its
// livelihood, from a rehearsal's captured requests.
export function livelihoodOffers(captures) {
  const offers = new Map();
  for (const event of captures) {
    if (!String(event.prompt).startsWith("experience.livelihood-formation")) continue;
    const input = JSON.parse(event.capture).input;
    offers.set(input.thread.threadId, (input.places ?? []).map((place) => place.name ?? place.placeRef));
  }
  return offers;
}

export function readWorldRun({ path, from, to, captures = [], modelCalls = [], worldFailures = [] }) {
  const db = new DatabaseSync(path, { readOnly: true });
  const storage = { ...localWorldStateStorage(path, { driverId: "sqlite-world-readout" }), schemaReady: true };
  const lived = openLivedNowInspectionStore(storage), experience = openLivedExperienceInspectionStore(storage);
  const offers = livelihoodOffers(captures);
  try {
    const living = db.prepare(`SELECT f.thread_id, t.state_json FROM current_situation_frontier f
      JOIN threads t ON t.thread_id=f.thread_id
      WHERE f.thread_id NOT IN (SELECT thread_id FROM thread_life_rest) ORDER BY f.thread_id`).all();
    const inRange = (sql) => db.prepare(sql);
    const moments = inRange(`SELECT record_json FROM current_situation_records WHERE thread_id=? AND established_at>? AND established_at<=?`);
    const stories = inRange(`SELECT s.story_json FROM thread_encounter_story_timeline t JOIN encounter_story_records s
      ON s.encounter_id=t.encounter_ref WHERE t.thread_id=? AND t.occurred_at>? AND t.occurred_at<=?`);
    const noticed = inRange(`SELECT COUNT(*) AS n FROM thread_encounter_attention WHERE thread_id=? AND outcome='noticed' AND occurred_at>? AND occurred_at<=?`);
    const journal = inRange(`SELECT (
      (SELECT COUNT(*) FROM thread_experience_consolidation_journal_entries WHERE thread_id=? AND written_at>? AND written_at<=?)
      + (SELECT COUNT(*) FROM thread_encounter_journal_entries WHERE thread_id=? AND written_at>? AND written_at<=?)
    ) AS n`);
    const memories = inRange(`SELECT COUNT(DISTINCT memory_id) AS n FROM autobiographical_memory_records WHERE thread_id=? AND recorded_at>? AND recorded_at<=?`);
    const readings = inRange(`SELECT COUNT(*) AS n FROM thread_readings WHERE thread_id=? AND last_read_at>? AND last_read_at<=?`);
    // How the World's social chances came out: taken, missed because someone
    // had left, expired (a staging pass takes real time; review, Nov 28).
    const socialChances = Object.fromEntries(db.prepare(`SELECT COALESCE(outcome,'pending') AS outcome, COUNT(*) AS n
      FROM world_social_opportunities WHERE due_at>? AND due_at<=? GROUP BY 1 ORDER BY 2 DESC`).all(from, to)
      .map((row) => [row.outcome, row.n]));
    const names = new Map(db.prepare("SELECT thread_id, json_extract(state_json,'$.identity.name') AS name FROM threads").all()
      .map((row) => [row.thread_id, row.name ?? row.thread_id]));
    const livedExperiences = [];
    if (db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='thread_encounter_experiences'").get() !== undefined) {
      const hasIntensity = db.prepare("PRAGMA table_info(thread_encounter_experiences)")
        .all().some((column) => column.name === "felt_intensity");
      if (hasIntensity) {
        const expStmt = db.prepare(`SELECT occurred_at AS occurredAt, felt_intensity AS feltIntensity
          FROM thread_encounter_experiences
          WHERE thread_id=? AND occurred_at>? AND occurred_at<=? AND occurred_at>=?`);
        for (const { thread_id: threadId } of living) {
          const epoch = threadLifeEpoch(db, threadId) ?? "";
          for (const row of expStmt.all(threadId, from, to, epoch)) {
            livedExperiences.push({ threadId, occurredAt: row.occurredAt, feltIntensity: row.feltIntensity ?? null });
          }
        }
      }
    }
    const chainAudit = captures.length > 0 || worldFailures.length > 0
      ? auditCapturedRun(captures, { modelCalls, worldFailures, livedExperiences })
      : null;
    const livingRows = living.map(({ thread_id: threadId, state_json: state }) => {
      const thread = JSON.parse(state);
      const urges = URGES.map((family) => `${family} ${(thread.genome?.urgeProjection ?? [])
        .find((item) => item.family === family)?.orientation ?? "—"}`).join(" · ");
      const situations = moments.all(threadId, from, to).map((row) => JSON.parse(row.record_json));
      const places = new Set(), home = situations.filter((situation) => {
        const ref = situation.location?.kind === "place" ? situation.location.placeRef : null;
        if (ref === null) return false;
        places.add(ref);
        return (lived.getWorldPlace(threadId, ref, { required: false })?.physicalVenue ?? null) === null;
      }).length;
      const told = stories.all(threadId, from, to).map((row) => JSON.parse(row.story_json));
      const others = told.map((story) => [...new Set((story.beats ?? []).map((beat) => beat.actorThreadId)
        .filter((id) => id !== null && id !== undefined && id !== threadId))]);
      return {
        threadId, name: names.get(threadId), urges,
        moments: situations.length, places: places.size, atHome: home,
        encounters: told.length, withOthers: others.filter((ids) => ids.length > 0).length,
        met: [...new Set(others.flat())].map((id) => String(names.get(id)).split(" ")[0]),
        happenings: told.filter((story) => (story.beats ?? []).some((beat) => beat.kind === "occurrence" && beat.actorThreadId === null)).length,
        noticed: noticed.get(threadId, from, to).n, journal: journal.get(threadId, from, to, threadId, from, to).n, memories: memories.get(threadId, from, to).n,
        readings: readings.get(threadId, from, to).n,
        sensory: (thread.genome?.urgeProjection ?? []).find((item) => item.family === "sensory_load")?.orientation ?? null,
        contactWant: (thread.genome?.urgeProjection ?? []).find((item) => item.family === "social_contact")?.orientation ?? null,
        busyRoomPress: Math.round(busyRoomPress(thread) * 1000) / 1000,
        hours: placeHoursOf({ db, lived, threadId, from, to }),
        partners: [...new Set(others.flat())],
        carryover: carryoverOf({ db, experience, threadId, from, to }),
        livelihood: livelihoodOf({ db, lived, threadId, to, offers }),
      };
    });
    const m1 = measureMomentsAndM1({ db, experience, lived, living: livingRows, from, to });
    return { from, to, socialChances, chainAudit, m1, living: livingRows };
  } finally { experience.close?.(); lived.close?.(); db.close(); }
}

const share = ([part, of]) => of === 0 ? "—" : `${Math.round((100 * part) / of)}% (${part}/${of})`;
const sum = (tallies) => tallies.reduce(([a, b], [c, d]) => [a + c, b + d], [0, 0]);

// The goal-tree checks a run can answer, each with its formula, inputs and
// target (docs/validation/goal-tree-scorecard.md). A rehearsal's are (R).
export function worldRunChecks(run, { rehearsal = false } = {}) {
  const r = rehearsal ? " (R)" : "";
  const after = sum(run.living.map((thread) => thread.carryover.after));
  const before = sum(run.living.map((thread) => thread.carryover.before));
  const lives = run.living.map((thread) => thread.livelihood).filter(Boolean);
  const real = lives.filter((life) => life.real).length, visited = lives.filter((life) => life.real && life.visits7d > 0).length;
  return [
    `G3.1 carryover${r}: acts within 24 h after a "Something other than" glance that are off its ground (closeness < ${ON_GROUND}) / all such acts`
      + ` = ${share(after)}; target ≥ 35%, falsified < 30%. Baseline, 24 h before those glances: ${share(before)}`
      + ` (${run.living.reduce((n, t) => n + t.carryover.otherGlances, 0)} such glances; ${run.living.reduce((n, t) => n + t.carryover.unmeasured, 0)} exchanges unmeasured, left out)`,
    `G3.2 livelihood${r}: ${real}/${lives.length} name a real place (target ${lives.length}/${lives.length}; any unbound falsifies);`
      + ` ${visited}/${lives.length} went there in the last 7 days (target ≥ 1 visit each; ≥ 6 never visiting falsifies);`
      + ` ${lives.filter((life) => life.reconsidered).length} reconsidered`,
  ];
}

const pct = (part, of) => of > 0 ? part / of : null;
const pp = (x) => x === null ? "—" : `${x >= 0 ? "+" : ""}${(100 * x).toFixed(1)} pp`;
const crowdSensitive = (thread) => CROWD_SENSITIVE.has(thread.sensory);
// Encounters between a crowd-sensitive Thread and one that is not.
const crossTemperament = (run) => run.living.filter(crowdSensitive).reduce((n, thread) =>
  n + thread.partners.filter((id) => run.living.some((other) => other.threadId === id && !crowdSensitive(other))).length, 0);

// G5.1 between two arms (treatment against control), Thread by Thread:
// the shift in the share of waking hours at busy public venues.
export function ambienceComparison(treatment, control, { rehearsal = true } = {}) {
  const r = rehearsal ? " (R)" : "";
  const paired = treatment.living.map((thread) => ({ thread, control: control.living.find((c) => c.threadId === thread.threadId) }))
    .filter(({ control: c }) => c !== undefined);
  const busy = (t) => pct(t.hours.busy, t.hours.awake);
  const rows = paired.map(({ thread, control: c }) => ({ name: thread.name, sensitive: crowdSensitive(thread),
    ambient: thread.contactWant === "ambient_company", press: thread.busyRoomPress,
    shift: busy(thread) === null || busy(c) === null ? null : busy(thread) - busy(c),
    home: pct(thread.hours.home, thread.hours.awake), amongSome: thread.hours.amongSome - c.hours.amongSome,
    top: pct(thread.hours.topVenue, thread.hours.public) }));
  const mean = (xs) => xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null;
  const sensitive = mean(rows.filter((row) => row.sensitive && row.shift !== null).map((row) => row.shift));
  const others = mean(rows.filter((row) => !row.sensitive && row.shift !== null).map((row) => row.shift));
  const ranked = rows.filter((row) => row.shift !== null);
  const rho = ranked.length >= 3 ? spearmanRho(ranked.map((row) => row.press), ranked.map((row) => row.shift)) : null;
  const cross = [crossTemperament(treatment), crossTemperament(control)];
  return { rows, lines: [
    ...rows.map((row) => `  ${row.name}${row.sensitive ? " (crowd-sensitive)" : ""}${row.ambient ? " (eased by people around)" : ""}:`
      + ` busy-venue share ${pp(row.shift)} · busy-room press ${row.press} · home ${row.home === null ? "—" : `${Math.round(100 * row.home)}%`}`
      + ` · hours among people ${row.amongSome >= 0 ? "+" : ""}${row.amongSome.toFixed(1)} · top venue ${row.top === null ? "—" : `${Math.round(100 * row.top)}%`}`),
    `G5.1 primary${r}: mean shift in busy-venue share, crowd-sensitive (space, reduced_motion) ${pp(sensitive)} (target ≤ −5 pp),`
      + ` others ${pp(others)} (target within ±2 pp); ρ(busy-room press, shift) = ${rho === null ? "—" : rho.toFixed(2)} over ${ranked.length} (target ≤ −0.5; falsified > −0.2)`,
    `G5.1 guardrails${r}: encounters across temperaments ${cross[0]} vs ${cross[1]} (drop ≤ 25%);`
      + ` home share ≤ 70% for every Thread (${rows.filter((row) => row.home !== null && row.home > 0.7).map((row) => row.name).join(", ") || "all within"});`
      + ` hours near people without talk, for those eased by people around, are the "hours among people" column`,
  ] };
}

const OPAQUE_ID_RX = /\b(?:[a-z][a-z0-9]{1,11}_)?[0-9a-f]{20,64}\b/gu;
// Matches both 3-word headers (social.live-turn v21+: reading regard moment ACTION)
// and legacy 2-word headers (v20 and earlier: reading regard ACTION).
const LIVE_TURN_RX = /^\s*(\S+)\s+(\S+)(?:\s+(\S+))?\s+(SAY|INTRODUCE|PROPOSE|AGREE|ACT|PAUSE|SILENT|LEAVE)\b/u;
const WARM_LINE_RX = /good spirits|high spirits|going well|at ease|value you|warm|lit you up|satisfaction|lifted|good to see|joy|lighter today|good for you|see them again/iu;
const PRESSURE_LINE_RX = /tire|worn out|had enough|hungry|wary|hurt|stung|grated|soured|short on patience|under your skin|little here|not give you|alone would restore|without having to talk/iu;
const DISENGAGE_LINE_RX = /tire|worn out|had enough|wary|hurt|stung|short on patience|under your skin|alone would restore|without having to talk/iu;
const POSITIVE_NOVELTY_LINE_RX = /lit you up|has lifted you|deeply satisfying/iu;
const TIRED_TALK_RX = /begun to tire you|tiring you|worn out by talk/iu;
const FLAT_REGARDS = new Set(["ordinary", "none", "other"]);
const MOVED_INTENSITY = 0.35;
const FLAT_INTENSITY = 0.25;

const round1 = (n) => (Math.round(n * 10) / 10) || 0;
const round2 = (n) => (Math.round(n * 100) / 100) || 0;
const pct100 = (part, total) => (total > 0 ? round1((100 * part) / total) : 0);

const FAILURE_PREFIXES = [
  '{"event":"world-reconciliation-failed"',
  '{"event":"lived-boundary-failed"',
  '{"event":"body-drive-fault"',
];

export function extractWorldFailures(eventLines = []) {
  const out = [];
  for (const line of eventLines) {
    if (!FAILURE_PREFIXES.some((prefix) => line.startsWith(prefix))) continue;
    try { out.push(JSON.parse(line)); } catch {}
  }
  return out;
}

function findNegativeZeroPaths(value, prefix = "", out = [], limit = 8) {
  if (out.length >= limit || value === null || value === undefined) return out;
  if (typeof value === "number") {
    if (Object.is(value, -0)) out.push(prefix || "<root>");
    return out;
  }
  if (typeof value !== "object") return out;
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length && out.length < limit; i += 1) {
      findNegativeZeroPaths(value[i], `${prefix}[${i}]`, out, limit);
    }
    return out;
  }
  for (const [k, v] of Object.entries(value)) {
    if (out.length >= limit) break;
    findNegativeZeroPaths(v, prefix ? `${prefix}.${k}` : k, out, limit);
  }
  return out;
}

function normalizeDriveKey(drive) {
  const ref = String(drive.targetRef ?? "");
  if (ref.startsWith("person:")) return `${drive.family}:person:*`;
  if (ref.startsWith("place:") || ref.startsWith("wpl_") || ref.startsWith("per:")) return `${drive.family}:place:*`;
  if (ref.startsWith("work:")) return `${drive.family}:work:*`;
  return `${drive.family}:${ref}`;
}

function parseLiveTurn(output) {
  const raw = typeof output === "string" ? output : (typeof output?.text === "string" ? output.text : "");
  const m = LIVE_TURN_RX.exec(raw);
  return m
    ? { novelty: m[1], regard: m[2], moment: m[3] ?? "none", action: m[4] }
    : { novelty: "other", regard: "other", moment: "none", action: "OTHER" };
}

// Runtime-chain weak-link audit over captured rehearsal events (Body levels,
// felt lines, prompt payload signal-to-noise on what the model actually saw
// via standInsFor(input).input, decision collapse, and Felt -> Action lift).
// Reads Body levels and felt lines only, never genes.
// Under Constitution Article XIV ("The catch, not the search"), Stimulus
// starvation and lift-line contradictions are judged by measured felt
// intensity (livedExperiences or per-turn feltIntensity), never purely by
// nothing_new: a moving talk with someone familiar is not starved.
export function auditCapturedRun(captures = [], { modelCalls = [], worldFailures = [], applyStandIns = true, livedExperiences = null } = {}) {
  const tokenByJob = new Map(), payloadByJob = new Map(), drives = new Map();
  const liveTurns = [], socialInitiation = new Map();
  const negativeZeroPaths = new Set();
  let messageProposals = 0, messageAgreements = 0;
  const glanceFocus = { person: 0, book: 0, nullFocus: 0, other: 0 };
  const liveBodyCounts = new Map();
  let liveBodyLineSum = 0, liveBodyMin = Infinity, liveBodyMax = 0, liveWarmHits = 0, livePressureHits = 0;

  for (const call of modelCalls) {
    const job = String(call.prompt ?? call.kind ?? "unknown").split("@")[0];
    const rec = tokenByJob.get(job) ?? { calls: 0, inputTokens: 0, cachedTokens: 0 };
    rec.calls += 1;
    rec.inputTokens += Number(call.inputTokens ?? 0);
    rec.cachedTokens += Number(call.cachedInputTokens ?? 0);
    tokenByJob.set(job, rec);
  }

  for (const event of captures) {
    const job = String(event.prompt ?? event.kind ?? "unknown").split("@")[0];
    const cap = typeof event.capture === "string" ? JSON.parse(event.capture) : (event.capture ?? {});
    const input = cap.input ?? {};
    if (typeof event.capture !== "string" && negativeZeroPaths.size < 8) {
      for (const pathFound of findNegativeZeroPaths(input, job, [], 8 - negativeZeroPaths.size)) {
        negativeZeroPaths.add(pathFound);
      }
    }
    const inFullByDesign = ASKED_IN_FULL.includes(job);
    const seenInput = applyStandIns && !inFullByDesign ? standInsFor(input).input : input;
    const text = JSON.stringify(seenInput);
    const opaqueMatches = text.match(OPAQUE_ID_RX) ?? [];
    const opaqueChars = opaqueMatches.reduce((a, b) => a + b.length, 0);
    const bodyCand = seenInput?.liveInteraction?.body ?? seenInput?.body ?? seenInput?.concern?.externalContext?.body
      ?? seenInput?.concern?.externalContext?.interoception ?? seenInput?.interoception ?? null;
    const bodyChars = bodyCand ? JSON.stringify(bodyCand).length : 0;
    let topKey = null, topLen = 0;
    if (seenInput && typeof seenInput === "object" && !Array.isArray(seenInput)) {
      for (const [k, v] of Object.entries(seenInput)) {
        const len = JSON.stringify(v ?? "").length;
        if (len > topLen) { topLen = len; topKey = k; }
      }
    }
    const pRec = payloadByJob.get(job) ?? { captures: 0, inputChars: 0, opaqueChars: 0, bodyChars: 0, topKeys: new Map(), topShareSum: 0 };
    pRec.captures += 1;
    pRec.inputChars += text.length;
    pRec.opaqueChars += opaqueChars;
    pRec.bodyChars += bodyChars;
    if (topKey) pRec.topKeys.set(topKey, (pRec.topKeys.get(topKey) ?? 0) + 1);
    pRec.topShareSum += pct100(topLen, text.length);
    payloadByJob.set(job, pRec);

    const frameDrives = input.interoception?.drives ?? input.concern?.externalContext?.interoception?.drives ?? [];
    if (Array.isArray(frameDrives)) {
      for (const drive of frameDrives) {
        const key = normalizeDriveKey(drive);
        const st = drives.get(key) ?? { count: 0, sum: 0, max: 0, ge60: 0, ge95: 0, attained: 0 };
        const p = Number(drive.pressure ?? 0);
        st.count += 1; st.sum += p;
        if (p > st.max) st.max = p;
        if (p >= 0.6) st.ge60 += 1;
        if (p >= 0.95) st.ge95 += 1;
        if (drive.attained) st.attained += 1;
        drives.set(key, st);
      }
    }

    if (job === "encounter.glance") {
      const list = Array.isArray(input.glance) ? input.glance : (input.glance?.items ?? []);
      const focus = cap.output?.focus;
      if (focus === null || focus === undefined) glanceFocus.nullFocus += 1;
      else if (list[focus]?.kind === "person") glanceFocus.person += 1;
      else if (list[focus]?.kind === "book") glanceFocus.book += 1;
      else glanceFocus.other += 1;
    }

    if (job === "social.live-turn") {
      const parsed = parseLiveTurn(cap.output);
      const bodyLines = Array.isArray(input.liveInteraction?.body)
        ? input.liveInteraction.body.filter((s) => typeof s === "string") : [];
      liveBodyLineSum += bodyLines.length;
      if (bodyLines.length < liveBodyMin) liveBodyMin = bodyLines.length;
      if (bodyLines.length > liveBodyMax) liveBodyMax = bodyLines.length;
      let hasPositiveNovelty = false;
      for (const line of bodyLines) {
        liveBodyCounts.set(line, (liveBodyCounts.get(line) ?? 0) + 1);
        if (WARM_LINE_RX.test(line)) liveWarmHits += 1;
        if (PRESSURE_LINE_RX.test(line)) livePressureHits += 1;
        if (POSITIVE_NOVELTY_LINE_RX.test(line)) hasPositiveNovelty = true;
      }
      const rawIntensity = cap.feltIntensity ?? input.liveInteraction?.feltIntensity ?? null;
      const feltIntensity = rawIntensity !== null && rawIntensity !== undefined && Number.isFinite(Number(rawIntensity))
        ? Number(rawIntensity) : null;
      liveTurns.push({
        ...parsed, bodyLines, hasPositiveNovelty, feltIntensity,
        flat: parsed.novelty === "nothing_new" && FLAT_REGARDS.has(parsed.regard),
        silent: parsed.action === "SILENT" || parsed.action === "LEAVE",
        quiet: parsed.action === "SILENT" || parsed.action === "PAUSE" || parsed.action === "LEAVE",
        tiredOfTalk: bodyLines.some((l) => TIRED_TALK_RX.test(l)),
      });
    }

    if (job === "contact.message") {
      const intent = String(cap.output?.meetingIntent ?? "none");
      if (intent === "propose") messageProposals += 1;
      else if (intent === "agree") messageAgreements += 1;
    }

    if (job.startsWith("interior.social-initiation")) {
      const dist = socialInitiation.get(job) ?? {};
      const act = String(cap.output?.result?.act ?? "unknown");
      dist[act] = (dist[act] ?? 0) + 1;
      socialInitiation.set(job, dist);
    }
  }

  const liveNovelty = {}, liveActions = {}, liveRegard = {}, liveMoments = {};
  for (const t of liveTurns) {
    liveNovelty[t.novelty] = (liveNovelty[t.novelty] ?? 0) + 1;
    liveActions[t.action] = (liveActions[t.action] ?? 0) + 1;
    liveRegard[t.regard] = (liveRegard[t.regard] ?? 0) + 1;
    if (t.moment && t.moment !== "none") liveMoments[t.moment] = (liveMoments[t.moment] ?? 0) + 1;
  }

  const driveSummary = [...drives.entries()].map(([drive, st]) => ({
    drive, count: st.count, mean: round2(st.sum / st.count), max: round2(st.max),
    pctGe60: pct100(st.ge60, st.count), pctGe95: pct100(st.ge95, st.count), pctAttained: pct100(st.attained, st.count),
  })).sort((a, b) => b.count - a.count);

  const promptJobs = [...new Set([...tokenByJob.keys(), ...payloadByJob.keys()])].map((job) => {
    const tok = tokenByJob.get(job) ?? { calls: 0, inputTokens: 0, cachedTokens: 0 };
    const pay = payloadByJob.get(job) ?? { captures: 0, inputChars: 0, opaqueChars: 0, bodyChars: 0, topKeys: new Map(), topShareSum: 0 };
    const topKey = [...pay.topKeys.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
    return {
      job, calls: tok.calls || pay.captures,
      askedInFull: ASKED_IN_FULL.includes(job),
      avgInputTokens: tok.calls > 0 ? Math.round(tok.inputTokens / tok.calls) : Math.round((pay.inputChars / Math.max(1, pay.captures)) / 4),
      cachedPct: pct100(tok.cachedTokens, tok.inputTokens),
      opaqueIdPct: pct100(pay.opaqueChars, pay.inputChars),
      bodySharePct: pct100(pay.bodyChars, pay.inputChars),
      largestBlock: topKey,
      largestBlockPct: pay.captures > 0 ? round1(pay.topShareSum / pay.captures) : 0,
    };
  }).sort((a, b) => (b.calls * b.avgInputTokens) - (a.calls * a.avgInputTokens));

  const coupling = [];
  if (liveTurns.length >= 20) {
    const tired = liveTurns.filter((t) => t.tiredOfTalk), fresh = liveTurns.filter((t) => !t.tiredOfTalk);
    if (tired.length >= 15 && fresh.length >= 5) {
      const w = pct100(tired.filter((t) => t.silent).length, tired.length);
      const wo = pct100(fresh.filter((t) => t.silent).length, fresh.length);
      coupling.push({ line: "[any tiredness of talk -> SILENT]", presentN: tired.length, absentN: fresh.length, quietWithPct: w, quietWithoutPct: wo, liftPp: round1(w - wo) });
    }
    for (const [line, count] of [...liveBodyCounts.entries()].sort((a, b) => b[1] - a[1])) {
      if (count < 15 || !DISENGAGE_LINE_RX.test(line)) continue;
      let wq = 0, woq = 0, wn = 0, won = 0;
      for (const t of liveTurns) {
        if (t.bodyLines.includes(line)) { wn += 1; if (t.quiet) wq += 1; }
        else { won += 1; if (t.quiet) woq += 1; }
      }
      if (won < 5) continue;
      const w = pct100(wq, wn), wo = pct100(woq, won);
      coupling.push({ line, presentN: wn, absentN: won, quietWithPct: w, quietWithoutPct: wo, liftPp: round1(w - wo) });
    }
  }

  const measuredIntensities = [];
  if (Array.isArray(livedExperiences)) {
    for (const item of livedExperiences) {
      if (item?.feltIntensity !== null && item?.feltIntensity !== undefined && Number.isFinite(Number(item.feltIntensity))) {
        measuredIntensities.push(Number(item.feltIntensity));
      }
    }
  }
  if (measuredIntensities.length === 0) {
    for (const turn of liveTurns) {
      if (turn.feltIntensity !== null) measuredIntensities.push(turn.feltIntensity);
    }
  }
  const livedCatch = measuredIntensities.length > 0
    ? {
      measured: measuredIntensities.length,
      meanIntensity: round2(measuredIntensities.reduce((a, b) => a + b, 0) / measuredIntensities.length),
      movedPct: pct100(measuredIntensities.filter((v) => v >= MOVED_INTENSITY).length, measuredIntensities.length),
    }
    : null;
  const runMoved = livedCatch !== null
    ? (livedCatch.meanIntensity >= FLAT_INTENSITY || livedCatch.movedPct >= 20)
    : null;

  const findings = [];
  if (livedCatch !== null) {
    if (livedCatch.measured >= 5 && !runMoved) {
      findings.push({
        severity: "RED",
        classification: "Starved",
        link: "Stimulus",
        message: `Lived experiences moved the Body weakly (mean felt intensity ${livedCatch.meanIntensity}, ${livedCatch.movedPct}% >= ${MOVED_INTENSITY} across ${livedCatch.measured} measured experiences).`,
      });
    }
  } else {
    const flatTurns = liveTurns.filter((t) => t.flat).length;
    const flatPct = pct100(flatTurns, liveTurns.length);
    if (flatPct >= 75 && liveTurns.length >= 20) {
      findings.push({
        severity: "RED",
        classification: "Starved",
        link: "Stimulus",
        message: `${flatPct}% of live turns (${flatTurns}/${liveTurns.length}) were flat (nothing_new with ordinary/no regard; no felt-intensity records).`,
      });
    }
  }
  for (const d of driveSummary) {
    if (d.count >= 20 && d.max < 0.6 && d.pctAttained < 90) {
      findings.push({ severity: "RED", classification: "Inert", link: "Body range", message: `${d.drive} never reached >=0.60 across ${d.count} frames (mean=${d.mean}, max=${d.max}).` });
    } else if (d.count >= 20 && d.pctGe95 >= 40) {
      findings.push({ severity: "RED", classification: "Pinned", link: "Body range", message: `${d.drive} pinned >=0.95 for ${d.pctGe95}% of ${d.count} frames (mean=${d.mean}).` });
    } else if (d.count >= 20 && d.pctAttained >= 95 && d.mean < 0.05) {
      findings.push({ severity: "YELLOW", classification: "Inert", link: "Body range", message: `${d.drive} permanently attained (${d.pctAttained}% of ${d.count} frames, mean=${d.mean}).` });
    }
  }
  const avgBodyLines = liveTurns.length > 0 ? round1(liveBodyLineSum / liveTurns.length) : 0;
  if (avgBodyLines > 5 && liveTurns.length >= 20) {
    const ratio = livePressureHits > 0 ? round2(liveWarmHits / livePressureHits) : Infinity;
    findings.push({ severity: "RED", classification: "Flooded", link: "Interoception", message: `social.live-turn avg ${avgBodyLines} Body lines/turn (max=${liveBodyMax}); warm (${liveWarmHits}) vs pressure (${livePressureHits}) = ${ratio}x.` });
  }
  if (liveTurns.length >= 20) {
    const unbackedLift = liveTurns.filter((t) => {
      if (!t.hasPositiveNovelty) return false;
      if (t.feltIntensity !== null) return t.feltIntensity < FLAT_INTENSITY;
      if (runMoved !== null) return !runMoved;
      return t.flat;
    }).length;
    if (unbackedLift > 0) {
      const denom = runMoved !== null ? liveTurns.length : Math.max(1, liveTurns.filter((t) => t.flat).length);
      const shareUnbacked = pct100(unbackedLift, denom);
      if (shareUnbacked >= 25) {
        findings.push({
          severity: "RED",
          classification: "Contradiction",
          link: "Interoception",
          message: livedCatch !== null
            ? `Positive lift/mastery lines fired on ${unbackedLift}/${denom} (${shareUnbacked}%) of turns while felt intensity stayed flat (mean ${livedCatch.meanIntensity}).`
            : `Positive lift/mastery lines fired on ${unbackedLift}/${denom} (${shareUnbacked}%) of flat nothing_new turns.`,
        });
      }
    }
  }
  for (const j of promptJobs) {
    if (!j.askedInFull && j.opaqueIdPct >= 10 && j.calls >= 10) {
      findings.push({ severity: "RED", classification: "Bloated", link: "Prompt S/N", message: `${j.job} spends ${j.opaqueIdPct}% of input chars on opaque hex IDs (${j.calls} calls).` });
    }
    if (j.job === "social.live-turn" && j.largestBlockPct >= 55 && j.calls >= 10) {
      findings.push({ severity: "YELLOW", classification: "Bloated", link: "Prompt S/N", message: `social.live-turn spends ${j.largestBlockPct}% of input on ${j.largestBlock} while body is ${j.bodySharePct}%.` });
    }
  }
  if (liveTurns.length >= 20 && pct100(liveRegard.held_ground ?? 0, liveTurns.length) < 2) {
    const liveProp = liveActions.PROPOSE ?? 0;
    const liveAgr = liveActions.AGREE ?? 0;
    findings.push({
      severity: "RED",
      classification: "Collapsed",
      link: "Decisions",
      message: `social.live-turn held_ground ${liveRegard.held_ground ?? 0}/${liveTurns.length} (${pct100(liveRegard.held_ground ?? 0, liveTurns.length)}%); PROPOSE=${liveProp + messageProposals} (live=${liveProp}, message=${messageProposals}) AGREE=${liveAgr + messageAgreements} (live=${liveAgr}, message=${messageAgreements}).`,
    });
  }
  const glanceTotal = glanceFocus.person + glanceFocus.book + glanceFocus.nullFocus + glanceFocus.other;
  if (glanceTotal >= 20 && glanceFocus.nullFocus === 0) {
    findings.push({ severity: "YELLOW", classification: "Collapsed", link: "Decisions", message: `encounter.glance passed by everything (focus=null) 0/${glanceTotal} times (0%).` });
  }
  for (const [job, dist] of socialInitiation.entries()) {
    const total = Object.values(dist).reduce((a, b) => a + b, 0);
    if (total < 15) continue;
    const [topAct, topN] = Object.entries(dist).sort((a, b) => b[1] - a[1])[0];
    if (pct100(topN, total) >= 85) {
      findings.push({ severity: "YELLOW", classification: "Collapsed", link: "Decisions", message: `${job} collapsed onto ${topAct} (${topN}/${total} = ${pct100(topN, total)}%).` });
    }
  }
  for (const c of coupling) {
    if (c.liftPp <= 0) {
      findings.push({ severity: "RED", classification: "Context-only", link: "Felt->Action", message: `"${c.line}" quiet/silent lift ${c.liftPp} pp (${c.quietWithPct}% felt n=${c.presentN} vs ${c.quietWithoutPct}% absent n=${c.absentN}).` });
    }
  }
  if (worldFailures.length > 0 || negativeZeroPaths.size > 0) {
    let recon = 0, boundary = 0, blocked = 0, faults = 0;
    const byReason = new Map();
    for (const item of worldFailures) {
      if (item.event === "world-reconciliation-failed") recon += 1;
      else if (item.event === "lived-boundary-failed") { boundary += 1; if (item.blocked === true) blocked += 1; }
      else if (item.event === "body-drive-fault") faults += 1;
      const reason = item.event === "body-drive-fault"
        ? `${item.family ?? "?"}:${item.targetRef ?? "?"} [${(item.fields ?? []).join(",")}]`
        : String(item.message ?? item.errorName ?? item.event ?? "unknown").slice(0, 140);
      byReason.set(reason, (byReason.get(reason) ?? 0) + 1);
    }
    const counts = [];
    if (recon > 0) counts.push(`${recon} reconciliation`);
    if (boundary > 0) counts.push(`${boundary} boundary (${blocked} blocked)`);
    if (faults > 0) counts.push(`${faults} body-drive-fault`);
    if (negativeZeroPaths.size > 0) counts.push(`${negativeZeroPaths.size} -0 field(s): ${[...negativeZeroPaths].join(", ")}`);
    const topReasons = [...byReason.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3)
      .map(([msg, n]) => `${msg}${n > 1 ? ` ×${n}` : ""}`).join("; ");
    findings.push({
      severity: "RED",
      classification: "Failed",
      link: "World failures",
      message: `${counts.join(", ")}${topReasons ? `: ${topReasons}` : ""}.`,
    });
  }

  return {
    liveTurns: liveTurns.length, glances: glanceTotal, avgBodyLines, livedCatch,
    liveActions, liveMoments, messageProposals, messageAgreements, worldFailures: worldFailures.length,
    redCount: findings.filter((f) => f.severity === "RED").length,
    yellowCount: findings.filter((f) => f.severity === "YELLOW").length,
    findings, promptJobs, coupling, drives: driveSummary,
  };
}

export function formatChainAuditLines(audit) {
  if (!audit) return [];
  const catchPart = audit.livedCatch
    ? `, mean felt ${audit.livedCatch.meanIntensity} (${audit.livedCatch.movedPct}% >= ${MOVED_INTENSITY})`
    : "";
  const lines = [
    `Chain audit: ${audit.redCount} RED, ${audit.yellowCount} YELLOW (${audit.liveTurns} live turns, avg ${audit.avgBodyLines} Body lines/turn, ${audit.glances} glances${catchPart})`,
  ];
  for (const f of audit.findings) {
    lines.push(`  [${f.severity.padEnd(6)}] [${f.classification.padEnd(13)}] ${f.link.padEnd(13)} ${f.message}`);
  }
  const topHex = audit.promptJobs.filter((j) => !j.askedInFull && j.opaqueIdPct >= 10).slice(0, 5);
  if (topHex.length > 0) {
    lines.push(`  top hex-ID jobs: ${topHex.map((j) => `${j.job} ${j.opaqueIdPct}%`).join(" · ")}`);
  }
  if (audit.coupling.length > 0) {
    lines.push(`  felt->quiet lift: ${audit.coupling.slice(0, 4).map((c) => `${c.liftPp >= 0 ? "+" : ""}${c.liftPp} pp (${c.line.slice(0, 42)})`).join(" · ")}`);
  }
  return lines;
}

export function printWorldRun(run, { rehearsal = false, print = console.log } = {}) {
  for (const thread of run.living) {
    const life = thread.livelihood;
    print(`  ${thread.name}: ${thread.moments} moments in ${thread.places} places (${thread.atHome} at home) · `
      + `${thread.encounters} encounters, ${thread.withOthers} with others (${thread.met.join(", ") || "no one"}) · `
      + `${thread.happenings} World happenings · noticed ${thread.noticed} · read ${thread.readings} books · ${thread.journal} journal entries, ${thread.memories} memories`);
    print(`    carryover ${share(thread.carryover.after)} after ${thread.carryover.otherGlances} "other" glances (before ${share(thread.carryover.before)})`
      + ` · livelihood ${life === null ? "none" : `${life.place ?? "no place"} (${life.real ? "real" : "NOT REAL"}, ${life.visits7d} visits in 7 d${life.reconsidered ? `, reconsidered r${life.revision}` : ""})`}`
      + `${life?.offered ? ` · offered: ${life.offered.join("; ") || "nothing"}` : ""}`);
  }
  for (const check of worldRunChecks(run, { rehearsal })) print(check);
  if (run.m1) {
    for (const line of formatMomentsAndM1Lines(run.m1)) print(line);
  }
  if (run.chainAudit) {
    for (const line of formatChainAuditLines(run.chainAudit)) print(line);
  }
}
