// Role in Fibre: decision records for LivedExperienceStore (Living Loop,
// decision-record-schema.mjs): record a decision, link the World records its
// choice led to, and list a Thread's decisions in a situation (habit reads
// them). Thread-private; re-genesis epochs clamp reads without deleting.
import { assertId, assertIsoTimestamp, assertNonEmpty, assertPlainObject, canonicalJson, sha256 } from "./persistence-common.mjs";
import { threadLifeEpoch, worldTableExists } from "./world-state-storage.mjs";

const TIERS = new Set(["habit", "light", "full"]);
const STATUSES = new Set(["decided", "open", "let_go", "closed"]);
const bounded = (label, value, max) => {
  if (value === null || value === undefined) return null;
  const text = String(value).trim();
  if (text.length === 0 || text.length > max) throw new TypeError(`${label} must be 1-${max} characters`);
  return text;
};
const fromRow = (row) => Object.freeze({ decisionId: row.decision_id, threadId: row.thread_id, callKind: row.call_kind, situationKey: row.situation_key,
  subjectRef: row.subject_ref ?? null,
  at: row.at, tier: row.tier, options: Object.freeze(JSON.parse(row.options_json)), voices: Object.freeze(JSON.parse(row.voices_json)),
  choice: row.choice, why: row.why, status: row.status, recordedAt: row.recorded_at,
  outcomeRefs: Object.freeze(row.outcomes ? row.outcomes.split("\u001f") : []) });

export function createDecisionStoreMethods(database) {
  return {
    // One decision: the options it had (id and where each came from), the
    // voices it heard, what it chose and why, in its own words.
    recordDecision({ threadId, callKind, situationKey, subjectRef = null, at, tier, options, voices, choice = null, why = null, status = "decided", recordedAt = at }) {
      assertId("decision threadId", threadId);
      assertNonEmpty("decision callKind", callKind);
      assertNonEmpty("decision situationKey", situationKey);
      assertIsoTimestamp("decision at", at);
      assertIsoTimestamp("decision recordedAt", recordedAt);
      if (!TIERS.has(tier)) throw new TypeError(`decision tier must be one of ${[...TIERS].join(", ")}`);
      if (!STATUSES.has(status)) throw new TypeError(`decision status must be one of ${[...STATUSES].join(", ")}`);
      if (!Array.isArray(options) || options.length === 0 || options.some((o) => typeof o?.id !== "string" || o.id.length === 0)) {
        throw new TypeError("decision options must be a non-empty list with ids");
      }
      assertPlainObject("decision voices", voices);
      const chosen = bounded("decision choice", choice, 80);
      if (status === "decided" && chosen === null) throw new TypeError("a decided decision names its choice");
      if (chosen !== null && !options.some((o) => o.id === chosen)) throw new TypeError("a decision chooses one of its options");
      const subject = bounded("decision subjectRef", subjectRef, 200);
      const record = { threadId, callKind: callKind.trim(), situationKey: situationKey.trim(), subjectRef: subject, at, tier, options, voices, choice: chosen,
        why: bounded("decision why", why, 600), status };
      const decisionId = `decision_${sha256(canonicalJson(record)).slice(0, 32)}`;
      const inserted = database.prepare(`
        INSERT INTO thread_decision_records(decision_id,thread_id,call_kind,situation_key,subject_ref,at,tier,options_json,voices_json,choice,why,status,recorded_at)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(decision_id) DO NOTHING
      `).run(decisionId, threadId, record.callKind, record.situationKey, subject, at, tier, canonicalJson(options), canonicalJson(voices), chosen, record.why, status, recordedAt).changes === 1;
      return Object.freeze({ decisionId, inserted });
    },

    // A World record the enacted choice led to (a stop, a contract, a meeting).
    linkDecisionOutcome({ decisionId, outcomeRef, at, recordedAt = at }) {
      assertNonEmpty("decision outcome decisionId", decisionId);
      assertIsoTimestamp("decision outcome at", at);
      const ref = bounded("decision outcomeRef", outcomeRef, 200);
      const inserted = database.prepare(`
        INSERT INTO thread_decision_outcomes(decision_id,outcome_ref,at,recorded_at) VALUES (?,?,?,?)
        ON CONFLICT(decision_id,outcome_ref) DO NOTHING
      `).run(decisionId, ref, at, recordedAt).changes === 1;
      return Object.freeze({ decisionId, outcomeRef: ref, inserted });
    },

    // The outcome of a decision about a World subject (an offer, a contract),
    // linked to the Thread's latest decision about it, inside the World Kernel.
    linkOutcomeBySubject(threadId, subjectRef, { outcomeRef, at, recordedAt = at }) {
      assertId("decision outcome threadId", threadId);
      const subject = bounded("decision subjectRef", subjectRef, 200);
      if (!worldTableExists(database, "thread_decision_records")) return Object.freeze({ decisionId: null, inserted: false });
      const epoch = threadLifeEpoch(database, threadId) ?? "";
      const row = database.prepare(`SELECT decision_id FROM thread_decision_records WHERE thread_id=? AND subject_ref=? AND recorded_at>=?
        ORDER BY at DESC, decision_id DESC LIMIT 1`).get(threadId, subject, epoch);
      if (!row) return Object.freeze({ decisionId: null, inserted: false });
      return this.linkDecisionOutcome({ decisionId: row.decision_id, outcomeRef, at, recordedAt });
    },

    // A Thread's decisions, newest first, in one situation or all; set aside
    // before its latest life epoch.
    listDecisions(threadId, { situationKey = null, before = null, limit = 50 } = {}) {
      assertId("decisions threadId", threadId);
      if (before !== null) assertIsoTimestamp("decisions before", before);
      if (!Number.isSafeInteger(limit) || limit < 1 || limit > 500) throw new TypeError("decisions limit must be 1-500");
      if (!worldTableExists(database, "thread_decision_records")) return Object.freeze([]);
      const epoch = threadLifeEpoch(database, threadId) ?? "";
      return Object.freeze(database.prepare(`
        SELECT d.*, (SELECT group_concat(o.outcome_ref, char(31)) FROM thread_decision_outcomes o WHERE o.decision_id=d.decision_id) AS outcomes
        FROM thread_decision_records d
        WHERE d.thread_id=? AND d.recorded_at>=? AND (? IS NULL OR d.situation_key=?) AND (? IS NULL OR d.at<?)
        ORDER BY d.at DESC, d.decision_id DESC LIMIT ?
      `).all(threadId, epoch, situationKey, situationKey, before, before, limit).map(fromRow));
    },
  };
}
