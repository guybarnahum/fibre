// Role in Fibre: Shared read-only M1 gate and moments metrics for goal:score
// and world:readout. Reads World SQLite records (moments, pair warmth via
// regardOf, PROPOSE/AGREE/kept appointments, told_about hearings, and visits to
// venues learned from a friend) without writing state or duplicating SQL.
import { HAPPENINGS } from "#core/src/happening.mjs";
import { regardOf } from "#services/world-kernel/src/social-body.mjs";
import { threadLifeEpoch } from "#services/world-kernel/src/world-state-storage.mjs";

const DAY_MS = 86_400_000;
const MOMENT_WORDS = Object.freeze(
  Object.keys(HAPPENINGS).filter((word) => HAPPENINGS[word]?.self?.moment !== undefined),
);
const MOMENT_WORDS_SQL = MOMENT_WORDS.map((word) => `'${word}'`).join(",");

const round2 = (n) => Math.round(n * 100) / 100;
const round3 = (n) => Math.round(n * 1000) / 1000;

function tableExists(db, name) {
  return db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(name) !== undefined;
}

function columnExists(db, table, column) {
  if (!tableExists(db, table)) return false;
  return db.prepare(`PRAGMA table_info(${table})`).all().some((col) => col.name === column);
}

// Measure moments (per turn & per occasion), pair warmth, PROPOSE/AGREE/kept
// appointments, told_about hearings felt, and friend-learned venue visits.
export function measureMomentsAndM1({ db, experience = null, living = [], from, to, costUsd = null }) {
  const livingIds = living.map((t) => t.threadId);
  const livingSet = new Set(livingIds);
  const names = new Map(living.map((t) => [t.threadId, t.name ?? t.threadId]));
  const shortName = (id) => String(names.get(id) ?? id).split(" ")[0];
  const epochs = new Map(livingIds.map((id) => [id, threadLifeEpoch(db, id) ?? ""]));
  const floorFor = (id) => {
    const ep = epochs.get(id) ?? "";
    return ep > from ? ep : from;
  };

  // 1. Moments (reading='moment', with legacy reading='live' self-moment fallback for pre-f1fa81e captures).
  const occasionByWord = {};
  const sharedByWord = {};
  const talkByWord = {};
  let occasionMoments = 0;
  let sharedMoments = 0;
  let talkMoments = 0;
  const talksTouched = new Set();
  const momentPairs = new Set();
  const sharedByDirectedPair = new Map();

  if (tableExists(db, "thread_happenings") && MOMENT_WORDS.length > 0) {
    const rows = db.prepare(`
      SELECT thread_id, reading, party, at, happened, source_ref
      FROM thread_happenings
      WHERE (reading = 'moment'
          OR (reading = 'live' AND subject = 'self' AND by_ref IS NULL AND happened IN (${MOMENT_WORDS_SQL})))
        AND at > ? AND at <= ?
    `).all(from, to);
    const hasPresence = tableExists(db, "encounter_story_thread_presence");
    const coPresentStmt = hasPresence
      ? db.prepare("SELECT thread_id FROM encounter_story_thread_presence WHERE encounter_ref = ? AND thread_id <> ?")
      : null;
    for (const row of rows) {
      if (!livingSet.has(row.thread_id)) continue;
      if (row.at < (epochs.get(row.thread_id) ?? "")) continue;
      if (row.party === "world") {
        occasionMoments += 1;
        occasionByWord[row.happened] = (occasionByWord[row.happened] ?? 0) + 1;
        if (coPresentStmt && typeof row.source_ref === "string") {
          const others = coPresentStmt.all(row.source_ref, row.thread_id)
            .map((p) => p.thread_id)
            .filter((id) => livingSet.has(id));
          if (others.length > 0) {
            sharedMoments += 1;
            sharedByWord[row.happened] = (sharedByWord[row.happened] ?? 0) + 1;
            for (const otherId of others) {
              const dirKey = `${row.thread_id}\0${otherId}`;
              sharedByDirectedPair.set(dirKey, (sharedByDirectedPair.get(dirKey) ?? 0) + 1);
              const pair = row.thread_id < otherId ? `${row.thread_id}\0${otherId}` : `${otherId}\0${row.thread_id}`;
              momentPairs.add(pair);
            }
          }
        }
      } else {
        talkMoments += 1;
        talkByWord[row.happened] = (talkByWord[row.happened] ?? 0) + 1;
        talksTouched.add(`${row.thread_id}\0${row.party}\0${row.at}`);
        if (livingSet.has(row.party) && row.party !== row.thread_id) {
          const pair = row.thread_id < row.party ? `${row.thread_id}\0${row.party}` : `${row.party}\0${row.thread_id}`;
          momentPairs.add(pair);
        }
      }
    }
  }

  let turnReadings = 0;
  let occasionReadings = 0;
  if (tableExists(db, "thread_engagement_readings")) {
    const eRows = db.prepare(`
      SELECT thread_id, source_kind, at
      FROM thread_engagement_readings
      WHERE at > ? AND at <= ? AND source_kind IN ('turn','occasion','occasion_with_people')
    `).all(from, to);
    for (const r of eRows) {
      if (!livingSet.has(r.thread_id)) continue;
      if (r.at < (epochs.get(r.thread_id) ?? "")) continue;
      if (r.source_kind === "turn") turnReadings += 1;
      else occasionReadings += 1;
    }
  }

  // 2. Living Thread pairs that met & directional warmth via regardOf.
  const metPairs = new Set();
  for (const t of living) {
    for (const partnerId of t.partners ?? []) {
      if (!livingSet.has(partnerId) || partnerId === t.threadId) continue;
      metPairs.add(t.threadId < partnerId ? `${t.threadId}\0${partnerId}` : `${partnerId}\0${t.threadId}`);
    }
  }
  const allPairs = new Set([...metPairs, ...momentPairs]);
  const warmthRows = [];
  if (experience && typeof experience.listSharedContact === "function") {
    for (const pairKey of allPairs) {
      const [a, b] = pairKey.split("\0");
      for (const [selfId, otherId] of [[a, b], [b, a]]) {
        const reg = regardOf({ experienceStore: experience, threadId: selfId, otherThreadId: otherId, at: to });
        warmthRows.push({
          fromThreadId: selfId,
          toThreadId: otherId,
          from: shortName(selfId),
          to: shortName(otherId),
          warmth: round3(reg.warmth ?? 0),
          promise: round3(reg.promise ?? 0),
          knowing: round3(reg.knowing ?? 0),
          trust: round3(reg.trust ?? 0),
          sharedMoments: sharedByDirectedPair.get(`${selfId}\0${otherId}`) ?? 0,
        });
      }
    }
  }
  warmthRows.sort((x, y) => y.warmth - x.warmth || y.sharedMoments - x.sharedMoments || y.promise - x.promise || x.from.localeCompare(y.from));
  const warmPositive = warmthRows.filter((r) => r.warmth > 0).length;
  const maxWarmth = warmthRows.length > 0 ? Math.max(...warmthRows.map((r) => r.warmth)) : 0;
  const meanWarmth = warmthRows.length > 0
    ? round3(warmthRows.reduce((sum, r) => sum + r.warmth, 0) / warmthRows.length)
    : 0;

  // 3. PROPOSE / AGREE beats in stories + agreed / kept appointments.
  let proposeBeats = 0;
  let agreeBeats = 0;
  if (tableExists(db, "encounter_story_records")) {
    const sRows = db.prepare(`
      SELECT occurred_at, story_json FROM encounter_story_records
      WHERE occurred_at > ? AND occurred_at <= ?
    `).all(from, to);
    for (const row of sRows) {
      const beats = JSON.parse(row.story_json)?.beats ?? [];
      for (const beat of beats) {
        if (beat?.proposesMeeting === true) proposeBeats += 1;
        if (beat?.agreesToMeet === true) agreeBeats += 1;
      }
    }
  }
  let agreedAppointments = 0;
  let keptAppointments = 0;
  let brokenAppointments = 0;
  let pendingAppointments = 0;
  if (tableExists(db, "thread_appointments")) {
    const hasOutcomes = tableExists(db, "thread_appointment_outcomes");
    const aRows = db.prepare(
      hasOutcomes
        ? `SELECT a.proposer_thread_id, a.partner_thread_id, a.agreed_at, o.outcome
           FROM thread_appointments a
           LEFT JOIN thread_appointment_outcomes o ON o.appointment_id = a.appointment_id
           WHERE a.agreed_at > ? AND a.agreed_at <= ?`
        : `SELECT proposer_thread_id, partner_thread_id, agreed_at, NULL AS outcome
           FROM thread_appointments
           WHERE agreed_at > ? AND agreed_at <= ?`,
    ).all(from, to);
    for (const row of aRows) {
      if (!livingSet.has(row.proposer_thread_id) && !livingSet.has(row.partner_thread_id)) continue;
      if (row.agreed_at < floorFor(row.proposer_thread_id)) continue;
      agreedAppointments += 1;
      if (row.outcome === "kept") keptAppointments += 1;
      else if (row.outcome === "broken") brokenAppointments += 1;
      else pendingAppointments += 1;
    }
  }

  // 4. told_about hearings felt (reading='heard', epoch-clamped).
  let toldAboutTotal = 0;
  let toldAboutFelt = 0;
  if (tableExists(db, "thread_happenings")) {
    const hRows = db.prepare(`
      SELECT thread_id, at, tone, happened
      FROM thread_happenings
      WHERE reading = 'heard' AND at > ? AND at <= ?
    `).all(from, to);
    for (const row of hRows) {
      if (!livingSet.has(row.thread_id)) continue;
      if (row.at < (epochs.get(row.thread_id) ?? "")) continue;
      toldAboutTotal += 1;
      if (row.tone !== null && Number(row.tone) !== 0) toldAboutFelt += 1;
      else if (HAPPENINGS[row.happened]) toldAboutFelt += 1;
    }
  }

  // 5. Venues learned from a friend (thread_known_places provenance) & visited after learning.
  const friendLearnedItems = [];
  if (columnExists(db, "thread_known_places", "learned_from_thread_id")) {
    const hasPublic = tableExists(db, "world_public_places");
    const hasSituations = tableExists(db, "current_situation_records");
    const fRows = db.prepare(
      hasPublic
        ? `SELECT k.thread_id, k.place_ref, k.learned_from_thread_id, k.source_ref, k.learned_at,
             json_extract(p.record_json, '$.displayName') AS display_name
           FROM thread_known_places k
           LEFT JOIN world_public_places p ON p.place_ref = k.place_ref
           WHERE k.learned_from_thread_id IS NOT NULL
             AND k.learned_at > ? AND k.learned_at <= ?
           ORDER BY k.learned_at, k.thread_id, k.place_ref`
        : `SELECT thread_id, place_ref, learned_from_thread_id, source_ref, learned_at, NULL AS display_name
           FROM thread_known_places
           WHERE learned_from_thread_id IS NOT NULL
             AND learned_at > ? AND learned_at <= ?
           ORDER BY learned_at, thread_id, place_ref`,
    ).all(from, to);
    const visitCheck = hasSituations
      ? db.prepare(`
          SELECT 1 FROM current_situation_records
          WHERE thread_id = ? AND established_at >= ? AND established_at <= ?
            AND json_extract(record_json, '$.phase') = 'at_place'
            AND json_extract(record_json, '$.location.placeRef') = ?
          LIMIT 1
        `)
      : null;
    for (const row of fRows) {
      if (!livingSet.has(row.thread_id)) continue;
      if (row.learned_at < (epochs.get(row.thread_id) ?? "")) continue;
      const visited = visitCheck !== null
        && visitCheck.get(row.thread_id, row.learned_at, to, row.place_ref) !== undefined;
      friendLearnedItems.push({
        listenerThreadId: row.thread_id,
        listener: shortName(row.thread_id),
        tellerThreadId: row.learned_from_thread_id,
        teller: shortName(row.learned_from_thread_id),
        placeRef: row.place_ref,
        displayName: row.display_name ?? row.place_ref,
        sourceRef: row.source_ref,
        learnedAt: row.learned_at,
        visited,
      });
    }
  }
  const friendLearnedVisited = friendLearnedItems.filter((item) => item.visited).length;

  const windowDays = Math.max(0.25, (Date.parse(to) - Date.parse(from)) / DAY_MS);
  const costPerThreadDay = costUsd !== null && Number.isFinite(Number(costUsd)) && livingIds.length > 0
    ? round2(Number(costUsd) / (livingIds.length * windowDays))
    : null;

  const checks = {
    pairsMet: { value: metPairs.size, target: 4, pass: metPairs.size >= 4 },
    agreedAppointments: { value: agreedAppointments, target: 2, pass: agreedAppointments >= 2 },
    keptAppointments: { value: keptAppointments, target: 1, pass: keptAppointments >= 1 },
    toldAboutFelt: { value: toldAboutFelt, target: 2, pass: toldAboutFelt >= 2 },
    friendLearnedVisited: { value: friendLearnedVisited, target: 1, pass: friendLearnedVisited >= 1 },
    ...(costPerThreadDay === null ? {} : {
      costPerThreadDay: { value: costPerThreadDay, target: 0.36, pass: costPerThreadDay <= 0.36 },
    }),
  };

  return {
    moments: {
      occasions: occasionMoments,
      occasionReadings,
      perOccasion: occasionReadings > 0 ? round2(occasionMoments / occasionReadings) : null,
      occasionByWord,
      shared: sharedMoments,
      sharedByWord,
      talk: talkMoments,
      talksTouched: talksTouched.size,
      turnReadings,
      perTurn: turnReadings > 0 ? round2(talkMoments / turnReadings) : null,
      talkByWord,
    },
    warmth: {
      pairsMet: metPairs.size,
      directedPairs: warmthRows.length,
      warmPositive,
      mean: meanWarmth,
      max: maxWarmth,
      pairs: warmthRows,
    },
    appointments: {
      proposeBeats,
      agreeBeats,
      agreed: agreedAppointments,
      kept: keptAppointments,
      broken: brokenAppointments,
      pending: pendingAppointments,
    },
    toldAbout: {
      total: toldAboutTotal,
      felt: toldAboutFelt,
    },
    friendVenues: {
      learned: friendLearnedItems.length,
      visited: friendLearnedVisited,
      items: friendLearnedItems,
    },
    costPerThreadDay,
    gate: {
      passed: Object.values(checks).every((c) => c.pass),
      checks,
    },
  };
}

function fmtWordMap(counts) {
  const entries = Object.entries(counts ?? {}).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  return entries.length === 0 ? "none" : entries.map(([k, v]) => `${k}=${v}`).join(", ");
}

export function formatMomentsAndM1Lines(m1) {
  if (!m1) return [];
  const { moments, warmth, appointments, toldAbout, friendVenues, costPerThreadDay, gate } = m1;
  const occRate = moments.perOccasion === null ? "—" : `${moments.perOccasion.toFixed(2)}/occ`;
  const turnRate = moments.perTurn === null ? "—" : `${moments.perTurn.toFixed(2)}/turn`;
  const lines = [
    "Moments & M1 Social Gate:",
    `  Moments: occasions=${moments.occasions} (${occRate}; ${fmtWordMap(moments.occasionByWord)}) · shared=${moments.shared} (${fmtWordMap(moments.sharedByWord)}) · talk=${moments.talk} across ${moments.talksTouched} talks (${turnRate}; ${fmtWordMap(moments.talkByWord)})`,
    `  Warmth: pairsMet=${warmth.pairsMet} · directedWarm>0=${warmth.warmPositive}/${warmth.directedPairs} (mean=${warmth.mean.toFixed(3)}, max=${warmth.max.toFixed(3)})`,
    `  M1 gate (${gate.passed ? "PASS" : "OPEN"}): pairs=${warmth.pairsMet}/4 · PROPOSE=${appointments.proposeBeats} AGREE=${appointments.agreeBeats} agreed=${appointments.agreed}/2 kept=${appointments.kept}/1 · told_about=${toldAbout.felt}/2 · friend-learned venues=${friendVenues.visited}/${friendVenues.learned} (target >=1 visited)`
      + (costPerThreadDay === null ? "" : ` · cost=$${costPerThreadDay.toFixed(2)}/Thread-day (target <=$0.36)`),
  ];
  const topWarm = warmth.pairs.filter((p) => p.warmth !== 0 || p.promise > 0 || p.sharedMoments > 0).slice(0, 6);
  if (topWarm.length > 0) {
    lines.push(`  Top pairs: ${topWarm.map((p) => `${p.from}->${p.to} w=${p.warmth.toFixed(2)} pr=${p.promise.toFixed(2)}${p.sharedMoments > 0 ? ` sh=${p.sharedMoments}` : ""}`).join(" · ")}`);
  }
  return lines;
}
