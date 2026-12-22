// Role in Fibre: Environmental arrival/stay/ambient-scene opportunity queues,
// place-ambience history, and World follow-up continuation store methods
// extracted from `lived-experience-opportunities-store.mjs`.
import {
  assertId,
  assertIsoTimestamp,
  assertNonEmpty,
  assertPlainObject,
  canonicalJson,
} from "./persistence-common.mjs";
import { translateStorageError } from "./persistence-sqlite.mjs";
import { clampSinceToEpoch, threadLifeEpoch, worldTableExists } from "./world-state-storage.mjs";

function environmentOpportunityTable(kind) {
  if (kind === "arrival") return "world_environment_opportunities";
  if (kind === "stay") return "world_environment_stay_opportunities";
  if (kind === "scene") return "world_ambient_scene_frontier";
  throw new TypeError("World environmental opportunity kind must be arrival, stay, or scene");
}

export function createEnvironmentOpportunitiesStoreMethods(database, store) {
  return {
    enqueueEnvironmentalOpportunity({ threadId, situationId, dueAt, kind = "arrival" }) {
      assertId("World opportunity threadId", threadId);
      assertId("World opportunity situationId", situationId);
      assertIsoTimestamp("World opportunity dueAt", dueAt);
      if (kind !== "arrival" && kind !== "stay") {
        throw new TypeError("World environmental opportunity kind must be arrival or stay");
      }
      const table = environmentOpportunityTable(kind);
      const inserted = database.prepare(`
        INSERT OR IGNORE INTO ${table}(situation_id,thread_id,due_at)
        VALUES(?,?,?)
      `).run(situationId, threadId, dueAt).changes === 1;
      return Object.freeze({ threadId, situationId, dueAt, kind, inserted });
    },

    enqueueSceneAmbientOpportunity({ sceneRef, threadId, situationId, dueAt }) {
      assertId("World ambient scene", sceneRef);
      assertId("World ambient Thread", threadId);
      assertId("World ambient situation", situationId);
      assertIsoTimestamp("World ambient consideration", dueAt);
      const inserted = database.prepare(`
        INSERT INTO world_ambient_scene_frontier(scene_ref,thread_id,situation_id,due_at)
        VALUES(?,?,?,?)
        ON CONFLICT(scene_ref) DO UPDATE SET
          thread_id=excluded.thread_id,situation_id=excluded.situation_id,
          due_at=excluded.due_at,decision_json=NULL,
          result_encounter_ref=NULL,completed_at=NULL
        WHERE world_ambient_scene_frontier.completed_at IS NOT NULL
          AND excluded.due_at>world_ambient_scene_frontier.due_at
      `).run(sceneRef, threadId, situationId, dueAt).changes === 1;
      return Object.freeze({ sceneRef, threadId, situationId, dueAt, inserted });
    },

    inspectEnvironmentalOpportunities(threadId, { limit = 12 } = {}) {
      assertId("World opportunity Thread", threadId);
      if (!Number.isSafeInteger(limit) || limit < 1 || limit > 40) {
        throw new TypeError("World opportunity inspection limit must be 1-40");
      }
      return database.prepare(`
        SELECT * FROM (
          SELECT 'arrival' AS kind,situation_id,due_at,decision_json,result_encounter_ref,completed_at
          FROM world_environment_opportunities WHERE thread_id=?
          UNION ALL
          SELECT 'stay' AS kind,situation_id,due_at,decision_json,result_encounter_ref,completed_at
          FROM world_environment_stay_opportunities WHERE thread_id=?
          UNION ALL
          SELECT 'scene' AS kind,situation_id,due_at,decision_json,result_encounter_ref,completed_at
          FROM world_ambient_scene_frontier WHERE thread_id=?
        ) ORDER BY due_at DESC,situation_id DESC LIMIT ?
      `).all(threadId, threadId, threadId, limit).map((row) => Object.freeze({
        kind: row.kind,
        situationId: row.situation_id,
        dueAt: row.due_at,
        outcome: row.decision_json === null ? "pending" : JSON.parse(row.decision_json).outcome,
        encounterId: row.result_encounter_ref,
        completedAt: row.completed_at,
      }));
    },

    nextEnvironmentalOpportunityAt() {
      return database.prepare(`
        SELECT due_at FROM (
          SELECT thread_id,due_at FROM world_environment_opportunities WHERE completed_at IS NULL
          UNION ALL
          SELECT thread_id,due_at FROM world_environment_stay_opportunities WHERE completed_at IS NULL
          UNION ALL
          SELECT thread_id,due_at FROM world_ambient_scene_frontier WHERE completed_at IS NULL
        ) o WHERE NOT EXISTS (SELECT 1 FROM thread_life_rest life_rest WHERE life_rest.thread_id=o.thread_id)
        ORDER BY due_at LIMIT 1
      `).get()?.due_at ?? null;
    },

    listDueEnvironmentalOpportunities({ at, limit = 1 }) {
      assertIsoTimestamp("World opportunity at", at);
      if (!Number.isSafeInteger(limit) || limit < 1 || limit > 4) {
        throw new TypeError("World opportunity limit must be 1-4");
      }
      return database.prepare(`
        SELECT * FROM (
          SELECT 'arrival' AS kind,NULL AS scene_ref,thread_id,situation_id,due_at,decision_json
          FROM world_environment_opportunities
          WHERE completed_at IS NULL AND due_at<=?
          UNION ALL
          SELECT 'stay' AS kind,NULL AS scene_ref,thread_id,situation_id,due_at,decision_json
          FROM world_environment_stay_opportunities
          WHERE completed_at IS NULL AND due_at<=?
          UNION ALL
          SELECT 'scene' AS kind,scene_ref,thread_id,situation_id,due_at,decision_json
          FROM world_ambient_scene_frontier
          WHERE completed_at IS NULL AND due_at<=?
        ) o WHERE NOT EXISTS (SELECT 1 FROM thread_life_rest life_rest WHERE life_rest.thread_id=o.thread_id)
        ORDER BY due_at,situation_id LIMIT ?
      `).all(at, at, at, limit).map((row) => Object.freeze({
        kind: row.kind,
        sceneRef: row.scene_ref,
        threadId: row.thread_id,
        situationId: row.situation_id,
        dueAt: row.due_at,
        decision: row.decision_json === null ? null : JSON.parse(row.decision_json),
      }));
    },

    recordEnvironmentalOpportunityDecision({ situationId, sceneRef = null, decision, kind = "arrival" }) {
      assertId("World opportunity situationId", situationId);
      const table = environmentOpportunityTable(kind);
      const key = kind === "scene" ? sceneRef : situationId;
      if (kind === "scene") assertId("World ambient scene", key);
      if (!["no_change", "changed", "not_observable"].includes(decision?.outcome)
        || typeof decision.occurredAt !== "string"
        || (decision.outcome === "changed") !==
          (typeof decision.occurrenceText === "string" && decision.occurrenceText.trim().length > 0)
        || !Array.isArray(decision.presence)
        || (decision.outcome === "changed") !== (decision.presence.length > 0)
        || decision.presence.length > 2) {
        throw new TypeError("World initial event decision is invalid");
      }
      assertIsoTimestamp("World initial occurredAt", decision.occurredAt);
      for (const item of decision.presence) {
        assertId("World potential observer", item.threadId);
        assertId("World observer situation", item.situationId);
      }
      if (new Set(decision.presence.map((item) => item.threadId)).size !== decision.presence.length) {
        throw new TypeError("World initial observers must be distinct");
      }
      const body = canonicalJson(decision);
      try {
        database.prepare(`
          UPDATE ${table} SET decision_json=?
          WHERE ${kind === "scene" ? "scene_ref" : "situation_id"}=? AND decision_json IS NULL AND completed_at IS NULL
        `).run(body, key);
        const recorded = database.prepare(`
          SELECT decision_json FROM ${table} WHERE ${kind === "scene" ? "scene_ref" : "situation_id"}=?
        `).get(key);
        if (recorded?.decision_json !== body) throw new TypeError("World initial decision conflicts");
        return Object.freeze(JSON.parse(body));
      } catch (error) { throw translateStorageError(error); }
    },

    // The ambience the World described of a place, kept for each Thread
    // present then (World events v3).
    recordAmbience({ at, placeRef, ambience, present }) {
      assertIsoTimestamp("ambience at", at);
      assertNonEmpty("ambience place", placeRef);
      assertPlainObject("ambience", ambience);
      if (!Array.isArray(present) || present.length > 8) throw new TypeError("ambience presence must be bounded");
      if (!worldTableExists(database, "world_ambience_records")) return;
      const insert = database.prepare(`INSERT OR IGNORE INTO world_ambience_records(thread_id,at,place_ref,situation_id,ambience_json)
        VALUES (?,?,?,?,?)`);
      for (const { threadId, situationId } of present) {
        assertId("ambience Thread", threadId);
        assertId("ambience situation", situationId);
        insert.run(threadId, at, placeRef, situationId, canonicalJson(ambience));
      }
    },

    // The ambience of the places this Thread was in, newest first.
    listAmbience(threadId, { since, until, limit = 24 } = {}) {
      assertId("ambience threadId", threadId);
      assertIsoTimestamp("ambience since", since);
      assertIsoTimestamp("ambience until", until);
      if (!Number.isSafeInteger(limit) || limit < 1 || limit > 48) throw new TypeError("ambience must be bounded");
      if (!worldTableExists(database, "world_ambience_records")) return Object.freeze([]);
      const floor = clampSinceToEpoch(since, threadLifeEpoch(database, threadId));
      if (floor > until) return Object.freeze([]);
      return Object.freeze(database.prepare(`SELECT at,place_ref AS placeRef,situation_id AS situationId,ambience_json
        FROM world_ambience_records WHERE thread_id=? AND at>=? AND at<=? ORDER BY at DESC LIMIT ?`)
        .all(threadId, floor, until, limit).map(({ ambience_json, ...row }) => Object.freeze({ ...row, ...JSON.parse(ambience_json) })));
    },

    // The ambience World described of one place while this Thread was there,
    // newest first (defaulting to the last week unless `since` is given).
    listAmbienceAt(threadId, placeRef, { since = null, until, limit = 12 } = {}) {
      assertId("ambience threadId", threadId);
      assertNonEmpty("ambience place", placeRef);
      if (since !== null) assertIsoTimestamp("ambience since", since);
      assertIsoTimestamp("ambience until", until);
      if (!Number.isSafeInteger(limit) || limit < 1 || limit > 48) throw new TypeError("ambience must be bounded");
      if (!worldTableExists(database, "world_ambience_records")) return Object.freeze([]);
      const baseFloor = since ?? new Date(Date.parse(until) - 7 * 86_400_000).toISOString();
      const floor = clampSinceToEpoch(baseFloor, threadLifeEpoch(database, threadId));
      if (floor > until) return Object.freeze([]);
      return Object.freeze(database.prepare(`SELECT at,place_ref AS placeRef,situation_id AS situationId,ambience_json
        FROM world_ambience_records WHERE thread_id=? AND place_ref=? AND at>=? AND at<=? ORDER BY at DESC LIMIT ?`)
        .all(threadId, placeRef, floor, until, limit)
        .map(({ ambience_json, ...row }) => Object.freeze({ ...row, ...JSON.parse(ambience_json) })));
    },

    completeEnvironmentalOpportunity({ situationId, sceneRef = null, resultEncounterRef = null, completedAt, kind = "arrival" }) {
      assertId("World opportunity situationId", situationId);
      const table = environmentOpportunityTable(kind);
      const key = kind === "scene" ? sceneRef : situationId;
      if (kind === "scene") assertId("World ambient scene", key);
      if (resultEncounterRef !== null) assertId("World initial result", resultEncounterRef);
      assertIsoTimestamp("World initial completedAt", completedAt);
      try {
        const row = database.prepare(`
          SELECT decision_json,result_encounter_ref,completed_at
          FROM ${table} WHERE ${kind === "scene" ? "scene_ref" : "situation_id"}=?
        `).get(key);
        if (!row?.decision_json) throw new TypeError("World initial decision not recorded");
        const decision = JSON.parse(row.decision_json);
        if ((decision.outcome === "changed") !== (resultEncounterRef !== null)) {
          throw new TypeError("World initial result conflicts with decision");
        }
        if (row.completed_at !== null) {
          if (row.result_encounter_ref !== resultEncounterRef) {
            throw new TypeError("World initial completion conflicts");
          }
          return;
        }
        database.prepare(`
          UPDATE ${table} SET result_encounter_ref=?,completed_at=?
          WHERE ${kind === "scene" ? "scene_ref" : "situation_id"}=? AND completed_at IS NULL
        `).run(resultEncounterRef, completedAt, key);
      } catch (error) { throw translateStorageError(error); }
    },

    getThreadEnvironmentalStory({ threadId, situationId, occurredAt }) {
      assertId("environmental story Thread", threadId);
      assertId("environmental story situation", situationId);
      assertIsoTimestamp("environmental story time", occurredAt);
      const row = database.prepare(`
        SELECT e.encounter_id FROM encounter_story_records e
        JOIN encounter_story_thread_presence p ON p.encounter_ref=e.encounter_id
        WHERE e.occurred_at=? AND p.thread_id=? AND p.situation_id=?
          AND json_array_length(json_extract(e.story_json,'$.beats'))=1
          AND json_extract(e.story_json,'$.beats[0].kind')='occurrence'
          AND json_extract(e.story_json,'$.beats[0].actorThreadId') IS NULL
          AND (SELECT COUNT(*) FROM encounter_story_thread_presence other
            WHERE other.encounter_ref=e.encounter_id)=1
        ORDER BY e.encounter_id LIMIT 1
      `).get(occurredAt, threadId, situationId);
      return row === undefined ? null : store.getEncounterStory(row.encounter_id);
    },

    getSharedEnvironmentalStory({ occurredAt, placeRef }) {
      assertIsoTimestamp("shared occurrence occurredAt", occurredAt);
      assertId("shared occurrence placeRef", placeRef);
      const row = database.prepare(`
        SELECT encounter_id FROM encounter_story_records
        WHERE occurred_at=?
          AND json_array_length(json_extract(story_json,'$.beats'))=1
          AND json_extract(story_json,'$.beats[0].kind')='occurrence'
          AND json_extract(story_json,'$.beats[0].actorThreadId') IS NULL
          AND EXISTS (
            SELECT 1 FROM json_each(visualization_source_refs_json)
            WHERE value=?
          )
        ORDER BY encounter_id LIMIT 1
      `).get(occurredAt, placeRef);
      return row === undefined ? null : store.getEncounterStory(row.encounter_id);
    },

    inspectEnvironmentalFollowup(sourceEncounterRef) {
      assertId("World follow-up source", sourceEncounterRef);
      const row = database.prepare(`
        SELECT place_ref,due_at,decision_json,result_encounter_ref,completed_at
        FROM world_environment_followups WHERE source_encounter_ref=?
      `).get(sourceEncounterRef);
      if (row === undefined) return null;
      return Object.freeze({
        sourceEncounterRef,
        placeRef: row.place_ref,
        dueAt: row.due_at,
        outcome: row.decision_json === null ? "pending" : JSON.parse(row.decision_json).outcome,
        completedAt: row.completed_at,
        continuation: row.result_encounter_ref === null
          ? null : store.getEncounterStory(row.result_encounter_ref),
      });
    },

    nextEnvironmentalFollowupAt() {
      const row = database.prepare(`
        SELECT due_at FROM world_environment_followups
        WHERE completed_at IS NULL ORDER BY due_at LIMIT 1
      `).get();
      return row?.due_at ?? null;
    },

    listDueEnvironmentalFollowups({ at, limit = 2 }) {
      assertIsoTimestamp("World follow-up at", at);
      if (!Number.isSafeInteger(limit) || limit < 1 || limit > 8) {
        throw new TypeError("World follow-up limit must be 1-8");
      }
      return database.prepare(`
        SELECT source_encounter_ref,place_ref,due_at,decision_json
        FROM world_environment_followups
        WHERE completed_at IS NULL AND due_at<=?
        ORDER BY due_at,source_encounter_ref LIMIT ?
      `).all(at, limit).map((row) => Object.freeze({
        sourceEncounterRef: row.source_encounter_ref,
        placeRef: row.place_ref,
        dueAt: row.due_at,
        decision: row.decision_json === null ? null : JSON.parse(row.decision_json),
      }));
    },

    recordEnvironmentalFollowupDecision({ sourceEncounterRef, decision }) {
      assertId("World follow-up source", sourceEncounterRef);
      if (!["not_observable", "no_change", "changed", "unobserved"].includes(decision?.outcome)) {
        throw new TypeError("World follow-up outcome is invalid");
      }
      if ((decision.outcome === "changed") !== (
        typeof decision.occurrenceText === "string" && decision.occurrenceText.trim() !== ""
      )) {
        throw new TypeError("World follow-up occurrence is inconsistent");
      }
      if (!Array.isArray(decision.potentialObservers) || decision.potentialObservers.length > 4
        || (decision.outcome === "changed" && decision.potentialObservers.length === 0)
        || (decision.outcome !== "changed" && decision.potentialObservers.length !== 0)) {
        throw new TypeError("World change requires potential observers");
      }
      const ids = new Set();
      for (const observer of decision.potentialObservers) {
        assertId("World observer Thread", observer.threadId);
        assertId("World observer situation", observer.situationId);
        if (ids.has(observer.threadId)) throw new TypeError("World observer is duplicated");
        ids.add(observer.threadId);
      }
      const body = canonicalJson({
        outcome: decision.outcome,
        occurrenceText: decision.outcome === "changed" ? decision.occurrenceText.trim() : null,
        potentialObservers: decision.potentialObservers,
      });
      try {
        database.prepare(`
          UPDATE world_environment_followups SET decision_json=?
          WHERE source_encounter_ref=? AND decision_json IS NULL AND completed_at IS NULL
        `).run(body, sourceEncounterRef);
        const row = database.prepare(`
          SELECT decision_json FROM world_environment_followups WHERE source_encounter_ref=?
        `).get(sourceEncounterRef);
        if (row === undefined || row.decision_json !== body) {
          throw new TypeError("World follow-up decision conflicts");
        }
        return Object.freeze(JSON.parse(body));
      } catch (error) { throw translateStorageError(error); }
    },

    // superseded: it was to change the scene, but the place and minute already
    // hold another happening; it completes with no result of its own.
    completeEnvironmentalFollowup({ sourceEncounterRef, resultEncounterRef = null, superseded = false, completedAt }) {
      assertId("World follow-up source", sourceEncounterRef);
      if (resultEncounterRef !== null) assertId("World follow-up result", resultEncounterRef);
      assertIsoTimestamp("World follow-up completedAt", completedAt);
      try {
        const row = database.prepare(`
          SELECT decision_json,result_encounter_ref,completed_at FROM world_environment_followups
          WHERE source_encounter_ref=?
        `).get(sourceEncounterRef);
        if (row === undefined || row.decision_json === null) {
          throw new TypeError("World follow-up must be decided before completion");
        }
        const decision = JSON.parse(row.decision_json);
        if (superseded ? decision.outcome !== "changed" || resultEncounterRef !== null
          : (decision.outcome === "changed") !== (resultEncounterRef !== null)) {
          throw new TypeError("World follow-up result contradicts decision");
        }
        if (row.completed_at !== null) {
          if (row.result_encounter_ref !== resultEncounterRef) {
            throw new TypeError("World follow-up completion conflicts");
          }
          return Object.freeze({ sourceEncounterRef, resultEncounterRef, completedAt: row.completed_at });
        }
        database.prepare(`
          UPDATE world_environment_followups SET result_encounter_ref=?,completed_at=?
          WHERE source_encounter_ref=? AND completed_at IS NULL
        `).run(resultEncounterRef, completedAt, sourceEncounterRef);
        return Object.freeze({ sourceEncounterRef, resultEncounterRef, completedAt });
      } catch (error) { throw translateStorageError(error); }
    },
  };
}
