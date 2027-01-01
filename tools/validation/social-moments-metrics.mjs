// Role in Fibre: Shared read-only M1 gate and moments metrics for goal:score
// and world:readout. Reads World SQLite records (moments, pair warmth via
// regardOf, PROPOSE/AGREE/kept appointments, told_about hearings, and visits to
// venues learned from a friend) without writing state or duplicating SQL.
import { HAPPENINGS } from "#core/src/happening.mjs";
import { bodyTowardPeople } from "#services/world-kernel/src/lived-now-regulation.mjs";
import { likedOf, regardOf } from "#services/world-kernel/src/social-body.mjs";
import { threadLifeEpoch } from "#services/world-kernel/src/world-state-storage.mjs";

const DAY_MS = 86_400_000;
const MOMENT_WORDS = Object.freeze(
  Object.keys(HAPPENINGS).filter((word) => HAPPENINGS[word]?.self?.moment !== undefined),
);
const MOMENT_WORDS_SQL = MOMENT_WORDS.map((word) => `'${word}'`).join(",");

const round2 = (n) => (Math.round(n * 100) / 100) || 0;
const round3 = (n) => (Math.round(n * 1000) / 1000) || 0;

function tableExists(db, name) {
  return db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(name) !== undefined;
}

function columnExists(db, table, column) {
  if (!tableExists(db, table)) return false;
  return db.prepare(`PRAGMA table_info(${table})`).all().some((col) => col.name === column);
}

// Measure moments (per turn & per occasion), pair warmth, PROPOSE/AGREE/kept
// appointments, told_about hearings felt, and friend-learned venue visits.
export function measureMomentsAndM1({ db, experience = null, lived = null, living = [], from, to, costUsd = null }) {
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

  // 3. PROPOSE / AGREE beats in stories + message proposals + agreed / kept appointments.
  // For each proposal and agreement, measure the actor's warmth and Body liking
  // pull toward the partner at that exact time, and count cold proposals
  // (warmth < 0.1) separately so Body-led proposals are distinguishable from
  // model habit.
  const COLD_WARMTH_THRESHOLD = 0.1;
  const threadRowStmt = lived && columnExists(db, "threads", "state_json")
    ? db.prepare("SELECT state_json FROM threads WHERE thread_id = ?")
    : null;
  const threadCache = new Map();
  const threadStateFor = (threadId) => {
    if (!threadId || !threadRowStmt) return null;
    if (threadCache.has(threadId)) return threadCache.get(threadId);
    const row = threadRowStmt.get(threadId);
    const parsed = row ? JSON.parse(row.state_json) : null;
    threadCache.set(threadId, parsed);
    return parsed;
  };
  const sitAtStmt = lived && columnExists(db, "current_situation_records", "record_json")
    ? db.prepare(`SELECT situation_id, thread_id, established_at, record_json
        FROM current_situation_records
        WHERE thread_id = ? AND established_at <= ?
        ORDER BY established_at DESC, situation_id DESC LIMIT 1`)
    : null;
  const situationAt = (threadId, atIso) => {
    if (!threadId || !sitAtStmt) return null;
    const row = sitAtStmt.get(threadId, atIso);
    if (!row) return null;
    const parsed = JSON.parse(row.record_json);
    return {
      evidenceRefs: [],
      ...parsed,
      situationId: parsed.situationId ?? row.situation_id,
      threadId: parsed.threadId ?? row.thread_id,
      establishedAt: parsed.establishedAt ?? row.established_at,
    };
  };
  const warmthAndPullAt = (actorId, partnerId, atIso, { present = false } = {}) => {
    if (!experience || typeof experience.listSharedContact !== "function" || !actorId || !partnerId || actorId === partnerId) {
      return { warmth: 0, pull: 0 };
    }
    const reg = regardOf({ experienceStore: experience, threadId: actorId, otherThreadId: partnerId, at: atIso });
    const warmth = round3(reg.warmth ?? 0);
    const thread = threadStateFor(actorId);
    if (thread && lived) {
      const currentSituation = present ? null : situationAt(actorId, atIso);
      const frame = bodyTowardPeople({
        thread,
        people: [{ threadId: partnerId, present, evidenceRef: currentSituation?.situationId ?? "metric" }],
        experienceStore: experience,
        livedNowStore: lived,
        asOf: atIso,
        currentSituation,
      });
      const drive = frame?.drives?.find((item) => item.liked && item.targetRef === `person:${partnerId}`) ?? null;
      if (drive) {
        const raw = present ? (drive.progressError ?? 0) : (drive.felt === false ? 0 : (drive.pressure ?? 0));
        return { warmth, pull: round3(raw) };
      }
      return { warmth, pull: 0 };
    }
    const liked = likedOf([{ person: { threadId: partnerId, present, evidenceRef: "metric" }, regard: reg }]).liked?.[0] ?? null;
    const pull = liked ? round3(Math.min(1, liked.warmth / 0.3)) : 0;
    return { warmth, pull };
  };
  let proposeBeats = 0;
  let agreeBeats = 0;
  let coldProposals = 0;
  let liveProposeBeats = 0;
  let messageProposalsAdmitted = 0;
  let messageProposalsIntended = 0;
  let messageProposalsDropped = 0;
  const proposalDropReasons = {};
  const proposalEvents = [];
  const agreementEvents = [];
  if (tableExists(db, "encounter_story_records")) {
    const hasPresence = tableExists(db, "encounter_story_thread_presence");
    const presenceStmt = hasPresence
      ? db.prepare("SELECT thread_id FROM encounter_story_thread_presence WHERE encounter_ref = ?")
      : null;
    const sRows = db.prepare(`
      SELECT encounter_id, occurred_at, story_json FROM encounter_story_records
      WHERE occurred_at > ? AND occurred_at <= ?
    `).all(from, to);
    for (const row of sRows) {
      const beats = JSON.parse(row.story_json)?.beats ?? [];
      const participants = new Set(beats.map((b) => b?.actorThreadId).filter(Boolean));
      if (presenceStmt) {
        for (const p of presenceStmt.all(row.encounter_id)) participants.add(p.thread_id);
      }
      const partnerOf = (actorId) => [...participants].find((id) => id !== actorId) ?? null;
      for (const beat of beats) {
        if (beat?.proposesMeeting === true) {
          proposeBeats += 1;
          liveProposeBeats += 1;
          const actorId = beat.actorThreadId ?? null;
          const partnerId = partnerOf(actorId);
          const { warmth, pull } = warmthAndPullAt(actorId, partnerId, row.occurred_at, { present: true });
          if (warmth < COLD_WARMTH_THRESHOLD) coldProposals += 1;
          proposalEvents.push({
            channel: "live",
            actorThreadId: actorId,
            partnerThreadId: partnerId,
            actor: actorId ? shortName(actorId) : "?",
            partner: partnerId ? shortName(partnerId) : "?",
            at: row.occurred_at,
            warmth,
            pull,
          });
        }
        if (beat?.agreesToMeet === true) {
          agreeBeats += 1;
          const actorId = beat.actorThreadId ?? null;
          const partnerId = partnerOf(actorId);
          const { warmth, pull } = warmthAndPullAt(actorId, partnerId, row.occurred_at, { present: true });
          agreementEvents.push({
            channel: "live",
            actorThreadId: actorId,
            partnerThreadId: partnerId,
            actor: actorId ? shortName(actorId) : "?",
            partner: partnerId ? shortName(partnerId) : "?",
            at: row.occurred_at,
            warmth,
            pull,
          });
        }
      }
    }
  }
  if (tableExists(db, "thread_meeting_proposals")) {
    const pRows = db.prepare(`
      SELECT proposer_thread_id, partner_thread_id, proposed_at, agreed_at
      FROM thread_meeting_proposals
      WHERE (proposed_at > ? AND proposed_at <= ?) OR (agreed_at IS NOT NULL AND agreed_at > ? AND agreed_at <= ?)
    `).all(from, to, from, to);
    for (const row of pRows) {
      if (!livingSet.has(row.proposer_thread_id) && !livingSet.has(row.partner_thread_id)) continue;
      if (row.proposed_at > from && row.proposed_at <= to && row.proposed_at >= floorFor(row.proposer_thread_id)) {
        proposeBeats += 1;
        messageProposalsAdmitted += 1;
        const { warmth, pull } = warmthAndPullAt(row.proposer_thread_id, row.partner_thread_id, row.proposed_at, { present: false });
        if (warmth < COLD_WARMTH_THRESHOLD) coldProposals += 1;
        proposalEvents.push({
          channel: "message",
          actorThreadId: row.proposer_thread_id,
          partnerThreadId: row.partner_thread_id,
          actor: shortName(row.proposer_thread_id),
          partner: shortName(row.partner_thread_id),
          at: row.proposed_at,
          warmth,
          pull,
        });
      }
      if (row.agreed_at && row.agreed_at > from && row.agreed_at <= to && row.agreed_at >= floorFor(row.partner_thread_id)) {
        agreeBeats += 1;
        const { warmth, pull } = warmthAndPullAt(row.partner_thread_id, row.proposer_thread_id, row.agreed_at, { present: false });
        agreementEvents.push({
          channel: "message",
          actorThreadId: row.partner_thread_id,
          partnerThreadId: row.proposer_thread_id,
          actor: shortName(row.partner_thread_id),
          partner: shortName(row.proposer_thread_id),
          at: row.agreed_at,
          warmth,
          pull,
        });
      }
    }
  }
  // Count intended vs admitted vs dropped message proposals and drop reasons
  // directly from durable contact attempt stages (no capture-file parsing needed).
  if (tableExists(db, "thread_contact_attempts") && tableExists(db, "thread_contact_attempt_stages")) {
    const hasMsgs = tableExists(db, "thread_contact_messages");
    const hasProps = tableExists(db, "thread_meeting_proposals");
    const exprRows = db.prepare(`
      SELECT a.contact_attempt_id, a.thread_id, expr.recorded_at, expr.payload_json AS expr_json,
        comp.payload_json AS comp_json
        ${hasMsgs ? ", m.message_id" : ", NULL AS message_id"}
      FROM thread_contact_attempts a
      JOIN thread_contact_attempt_stages expr
        ON expr.contact_attempt_id = a.contact_attempt_id AND expr.stage = 'expression'
      LEFT JOIN thread_contact_attempt_stages comp
        ON comp.contact_attempt_id = a.contact_attempt_id AND comp.stage = 'complete'
      ${hasMsgs ? "LEFT JOIN thread_contact_messages m ON m.contact_attempt_id = a.contact_attempt_id" : ""}
      WHERE expr.recorded_at > ? AND expr.recorded_at <= ?
        AND json_extract(expr.payload_json, '$.meetingIntent') = 'propose'
    `).all(from, to);
    const hasPropStmt = hasProps
      ? db.prepare("SELECT 1 FROM thread_meeting_proposals WHERE message_id = ? LIMIT 1")
      : null;
    for (const row of exprRows) {
      if (!livingSet.has(row.thread_id)) continue;
      if (row.recorded_at < floorFor(row.thread_id)) continue;
      messageProposalsIntended += 1;
      const admitted = row.message_id !== null && row.message_id !== undefined
        && hasPropStmt !== null && hasPropStmt.get(row.message_id) !== undefined;
      if (!admitted) {
        messageProposalsDropped += 1;
        const comp = row.comp_json ? JSON.parse(row.comp_json) : null;
        const reason = String(comp?.proposalDropReason ?? "unresolved");
        proposalDropReasons[reason] = (proposalDropReasons[reason] ?? 0) + 1;
      }
    }
  }
  const proposalsIntended = liveProposeBeats + Math.max(messageProposalsIntended, messageProposalsAdmitted + messageProposalsDropped);
  const proposalsAdmitted = liveProposeBeats + messageProposalsAdmitted;
  const proposalsDropped = Math.max(0, messageProposalsDropped);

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

  // 6. Contact decisions by opener (reflection vs body) and Body-opened funnel
  // (messaged, proposed, agreed, kept_private).
  const emptyBucket = () => ({ opened: 0, messaged: 0, proposed: 0, agreed: 0, keptPrivate: 0 });
  const contactBuckets = { reflection: emptyBucket(), body: emptyBucket() };
  const contactDecisionItems = [];
  if (tableExists(db, "thread_contact_attempts") && tableExists(db, "thread_contact_attempt_stages")) {
    const hasOpenedBy = columnExists(db, "thread_contact_attempts", "opened_by");
    const hasMsgs = tableExists(db, "thread_contact_messages");
    const hasProps = tableExists(db, "thread_meeting_proposals");
    const rows = db.prepare(`
      SELECT a.contact_attempt_id, a.thread_id,
        ${hasOpenedBy ? "a.opened_by" : "'reflection'"} AS opened_by,
        s.recorded_at, s.payload_json
        ${hasMsgs ? ", m.message_id" : ", NULL AS message_id"}
      FROM thread_contact_attempts a
      JOIN thread_contact_attempt_stages s
        ON s.contact_attempt_id = a.contact_attempt_id AND s.stage = 'decision'
      ${hasMsgs ? "LEFT JOIN thread_contact_messages m ON m.contact_attempt_id = a.contact_attempt_id" : ""}
      WHERE s.recorded_at > ? AND s.recorded_at <= ?
      ORDER BY s.recorded_at, a.contact_attempt_id
    `).all(from, to);
    const propByMsgStmt = hasProps
      ? db.prepare("SELECT agreed_at FROM thread_meeting_proposals WHERE message_id = ? LIMIT 1")
      : null;
    const agreedByMsgStmt = hasProps
      ? db.prepare("SELECT 1 FROM thread_meeting_proposals WHERE agreed_message_id = ? LIMIT 1")
      : null;
    for (const row of rows) {
      if (!livingSet.has(row.thread_id)) continue;
      if (row.recorded_at < floorFor(row.thread_id)) continue;
      const payload = JSON.parse(row.payload_json);
      const opened = (row.opened_by === "body" || payload?.openedBy === "body") ? "body" : "reflection";
      const decision = String(payload?.decision ?? "unknown");
      const messaged = row.message_id !== null && row.message_id !== undefined;
      const propRow = messaged && propByMsgStmt ? propByMsgStmt.get(row.message_id) : undefined;
      const proposed = propRow !== undefined;
      const agreedViaReply = messaged && agreedByMsgStmt ? agreedByMsgStmt.get(row.message_id) !== undefined : false;
      const agreed = Boolean(propRow?.agreed_at) || agreedViaReply;
      const bucket = contactBuckets[opened];
      bucket.opened += 1;
      if (decision === "keep_private") bucket.keptPrivate += 1;
      if (messaged) bucket.messaged += 1;
      if (proposed) bucket.proposed += 1;
      if (agreed) bucket.agreed += 1;
      contactDecisionItems.push({
        contactAttemptId: row.contact_attempt_id,
        threadId: row.thread_id,
        actor: shortName(row.thread_id),
        opened,
        decision,
        recipientPartyId: payload?.recipientPartyId ?? null,
        messaged,
        proposed,
        agreed,
        at: row.recorded_at,
      });
    }
  }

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

  // 5b. Message inbox physics: unread, waited-asleep, re-offered, and
  // noticed-late counts over Thread-to-Thread messages sent in the run window.
  const inbox = { sent: 0, noticed: 0, unread: 0, waiting: 0, expired: 0, waitedAsleep: 0, reoffered: 0, noticedLate: 0 };
  if (
    tableExists(db, "thread_contact_receptions")
    && tableExists(db, "thread_contact_messages")
    && columnExists(db, "thread_contact_receptions", "reoffered_count")
  ) {
    const hasAsleep = columnExists(db, "thread_contact_receptions", "asleep_deferred_count");
    const inboxRows = db.prepare(`
      SELECT r.completed_at, r.blocked_reason, r.reoffered_count,
        ${hasAsleep ? "r.asleep_deferred_count" : "0 AS asleep_deferred_count"},
        r.noticed_at
      FROM thread_contact_receptions r
      JOIN thread_contact_messages m ON m.message_id = r.message_id
      WHERE m.sent_at > ? AND m.sent_at <= ?
    `).all(from, to);
    for (const row of inboxRows) {
      inbox.sent += 1;
      const reoffered = Number(row.reoffered_count ?? 0) > 0;
      const waitedAsleep = Number(row.asleep_deferred_count ?? 0) > 0;
      if (waitedAsleep) inbox.waitedAsleep += 1;
      if (reoffered) inbox.reoffered += 1;
      if (row.noticed_at) {
        inbox.noticed += 1;
        if (reoffered) inbox.noticedLate += 1;
      } else {
        inbox.unread += 1;
        if (row.completed_at === null && row.blocked_reason === null) inbox.waiting += 1;
        else inbox.expired += 1;
      }
    }
  }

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
      coldProposals,
      intended: proposalsIntended,
      admitted: proposalsAdmitted,
      dropped: proposalsDropped,
      dropReasons: proposalDropReasons,
      proposals: proposalEvents,
      agreements: agreementEvents,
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
    contactDecisions: {
      reflection: contactBuckets.reflection,
      body: contactBuckets.body,
      items: contactDecisionItems,
    },
    inbox,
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
  const { moments, warmth, appointments, toldAbout, friendVenues, contactDecisions, inbox, costPerThreadDay, gate } = m1;
  const occRate = moments.perOccasion === null ? "—" : `${moments.perOccasion.toFixed(2)}/occ`;
  const turnRate = moments.perTurn === null ? "—" : `${moments.perTurn.toFixed(2)}/turn`;
  const lines = [
    "Moments & M1 Social Gate:",
    `  Moments: occasions=${moments.occasions} (${occRate}; ${fmtWordMap(moments.occasionByWord)}) · shared=${moments.shared} (${fmtWordMap(moments.sharedByWord)}) · talk=${moments.talk} across ${moments.talksTouched} talks (${turnRate}; ${fmtWordMap(moments.talkByWord)})`,
    `  Warmth: pairsMet=${warmth.pairsMet} · directedWarm>0=${warmth.warmPositive}/${warmth.directedPairs} (mean=${warmth.mean.toFixed(3)}, max=${warmth.max.toFixed(3)})`,
    `  M1 gate (${gate.passed ? "PASS" : "OPEN"}): pairs=${warmth.pairsMet}/4 · PROPOSE=${appointments.proposeBeats}${appointments.proposeBeats > 0 ? ` (cold=${appointments.coldProposals ?? 0})` : ""} AGREE=${appointments.agreeBeats} agreed=${appointments.agreed}/2 kept=${appointments.kept}/1 · told_about=${toldAbout.felt}/2 · friend-learned venues=${friendVenues.visited}/${friendVenues.learned} (target >=1 visited)`
      + (costPerThreadDay === null ? "" : ` · cost=$${costPerThreadDay.toFixed(2)}/Thread-day (target <=$0.36)`),
  ];
  if ((appointments.intended ?? 0) > 0 || (appointments.dropped ?? 0) > 0) {
    const reasons = fmtWordMap(appointments.dropReasons);
    lines.push(
      `  Proposals: intended=${appointments.intended ?? appointments.proposeBeats} admitted=${appointments.admitted ?? appointments.proposeBeats} dropped=${appointments.dropped ?? 0}`
      + ((appointments.dropped ?? 0) > 0 ? ` (${reasons})` : ""),
    );
  }
  const propList = appointments.proposals ?? [];
  const agreeList = appointments.agreements ?? [];
  if (propList.length > 0 || agreeList.length > 0) {
    const parts = [];
    if (propList.length > 0) {
      parts.push(`propose=[${propList.slice(0, 6).map((p) => `${p.actor}->${p.partner}(${p.channel},w=${p.warmth.toFixed(2)},pull=${p.pull.toFixed(2)})`).join(", ")}]`);
    }
    if (agreeList.length > 0) {
      parts.push(`agree=[${agreeList.slice(0, 6).map((a) => `${a.actor}->${a.partner}(${a.channel},w=${a.warmth.toFixed(2)},pull=${a.pull.toFixed(2)})`).join(", ")}]`);
    }
    lines.push(`  Proposal warmth: ${parts.join(" · ")}`);
  }
  const cdRef = contactDecisions?.reflection;
  const cdBody = contactDecisions?.body;
  if ((cdRef?.opened ?? 0) + (cdBody?.opened ?? 0) > 0) {
    lines.push(
      `  Contact decisions: reflection=${cdRef.opened} (msg=${cdRef.messaged}, prop=${cdRef.proposed}, agr=${cdRef.agreed}, priv=${cdRef.keptPrivate})`
      + ` · body=${cdBody.opened} (msg=${cdBody.messaged}, prop=${cdBody.proposed}, agr=${cdBody.agreed}, priv=${cdBody.keptPrivate})`,
    );
  }
  if ((inbox?.sent ?? 0) > 0) {
    lines.push(
      `  Message inbox: sent=${inbox.sent} noticed=${inbox.noticed} (noticed-late=${inbox.noticedLate})`
      + ` · waited-asleep=${inbox.waitedAsleep ?? 0} · re-offered=${inbox.reoffered} · unread=${inbox.unread}`
      + (inbox.unread > 0 ? ` (waiting=${inbox.waiting}, expired=${inbox.expired})` : ""),
    );
  }
  const topWarm = warmth.pairs.filter((p) => p.warmth !== 0 || p.promise > 0 || p.sharedMoments > 0).slice(0, 6);
  if (topWarm.length > 0) {
    lines.push(`  Top pairs: ${topWarm.map((p) => `${p.from}->${p.to} w=${p.warmth.toFixed(2)} pr=${p.promise.toFixed(2)}${p.sharedMoments > 0 ? ` sh=${p.sharedMoments}` : ""}`).join(" · ")}`);
  }
  return lines;
}
