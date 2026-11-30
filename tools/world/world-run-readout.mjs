// What each living Thread did over a stretch of a World's time, read from the
// World's own records: the moments it lived and where, whom it met, what the
// World showed it and what it noticed, and what it wrote and kept. Counts for
// an operator comparing two rehearsals; the records themselves are the story.
// The same reading serves a staging snapshot (world:readout) and a rehearsal.
import { DatabaseSync } from "node:sqlite";
import { localWorldStateStorage } from "../shared/local-world-state.mjs";
import { openLivedNowInspectionStore } from "../../services/world-kernel/src/lived-now-store.mjs";
import { openLivedExperienceInspectionStore } from "../../services/world-kernel/src/lived-experience-store.mjs";
import { repeatedGround } from "../../services/world-kernel/src/repeated-ground.mjs";
import { closeness, decodeMeaning } from "../../services/world-kernel/src/meaning-vectors.mjs";
import { unboundContext } from "../../services/world-kernel/src/live-world-place.mjs";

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
  const row = db.prepare(`SELECT revision, formed_by, as_of, livelihood_json FROM thread_livelihood
    WHERE thread_id=? ORDER BY revision DESC LIMIT 1`).get(threadId);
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

export function readWorldRun({ path, from, to, captures = [] }) {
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
    const journal = inRange(`SELECT COUNT(*) AS n FROM thread_encounter_journal_entries WHERE thread_id=? AND written_at>? AND written_at<=?`);
    const memories = inRange(`SELECT COUNT(DISTINCT memory_id) AS n FROM autobiographical_memory_records WHERE thread_id=? AND recorded_at>? AND recorded_at<=?`);
    const readings = inRange(`SELECT COUNT(*) AS n FROM thread_readings WHERE thread_id=? AND last_read_at>? AND last_read_at<=?`);
    // How the World's social chances came out: taken, missed because someone
    // had left, expired (a staging pass takes real time; review, Nov 28).
    const socialChances = Object.fromEntries(db.prepare(`SELECT COALESCE(outcome,'pending') AS outcome, COUNT(*) AS n
      FROM world_social_opportunities WHERE due_at>? AND due_at<=? GROUP BY 1 ORDER BY 2 DESC`).all(from, to)
      .map((row) => [row.outcome, row.n]));
    const names = new Map(db.prepare("SELECT thread_id, json_extract(state_json,'$.identity.name') AS name FROM threads").all()
      .map((row) => [row.thread_id, row.name ?? row.thread_id]));
    return { from, to, socialChances, living: living.map(({ thread_id: threadId, state_json: state }) => {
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
        noticed: noticed.get(threadId, from, to).n, journal: journal.get(threadId, from, to).n, memories: memories.get(threadId, from, to).n,
        readings: readings.get(threadId, from, to).n,
        carryover: carryoverOf({ db, experience, threadId, from, to }),
        livelihood: livelihoodOf({ db, lived, threadId, to, offers }),
      };
    }) };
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
}
