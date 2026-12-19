// Dry run: one Body path, the reader (ADR-0052, P1b).
//
// Before the feeders are rewritten on one reader (P3), this asks of a real
// World snapshot, at $0:
//   1. Coverage: every record that feeds the Body about what happened to the
//      Thread itself or between it and someone becomes one happening
//      { at, channel, subject, happened, by?, tone?, witnesses?, source }.
//   2. Lossless: each happening gives back exactly what today's store methods
//      give the Body's consumers (regard acts, relational acts, talk tone,
//      teaching, interruptions, people in stories). Equal, record by record.
//   3. Stability (ADR-0050, Gemini): every happening lived first-hand has a
//      durable source and an outcome in [−1, 1] of the sign ADR-0050 §3 reads.
//
// The reader here is the prototype of World's happeningsOf (P3); it reads the
// same tables, each record once, by its own durable id.
//
//   npm run dry-run:one-body-reader -- --snapshot <world.sqlite>
import { constants } from "node:fs";
import { copyFile, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { pathToFileURL } from "node:url";
import { HAPPENINGS, TONES, happeningOutcome } from "#core/src/happening.mjs";
import { parseFlagString } from "./cohort.mjs";

const DIRECT = new Set(["met", "messaged", "witnessed"]);
const ref = (kind, threadId) => (threadId === null ? null : `${kind}:${threadId}`);

// Who it happened to and who did it, from the Thread's side.
const sides = (threadId, actorThreadId, otherThreadId) => (actorThreadId === threadId
  ? { subject: ref("thread", otherThreadId), by: "self" }
  : { subject: "self", by: ref("thread", otherThreadId) });

// The good or bad of a happening for its subject is core's happeningOutcome.
export { happeningOutcome };
const liftOf = (word) => HAPPENINGS[word]?.self?.lift;

// ---- One source at a time: to a happening, and back ----

export const SOURCES = Object.freeze({
  regard: {
    table: "thread_perceived_regard",
    sql: `SELECT r.regard_id,r.thread_id,r.person_thread_id,r.act,r.actor_thread_id,r.account,r.evidence_refs_json,r.source_ref,r.as_of,
      (SELECT COUNT(*) FROM thread_encounter_experiences e JOIN encounter_story_thread_presence p ON p.encounter_ref=e.encounter_ref
        WHERE e.experience_id=json_extract(r.evidence_refs_json,'$[0]')) AS present
      FROM thread_perceived_regard r`,
    happeningsSql: `SELECT r.happening_id AS regard_id,r.thread_id,r.party AS person_thread_id,r.happened AS act,
      CASE WHEN r.by_ref='self' THEN r.thread_id ELSE r.party END AS actor_thread_id,r.account,r.evidence_refs_json,r.source_ref,r.at AS as_of,
      (SELECT COUNT(*) FROM thread_encounter_experiences e JOIN encounter_story_thread_presence p ON p.encounter_ref=e.encounter_ref
        WHERE e.experience_id=json_extract(r.evidence_refs_json,'$[0]')) AS present
      FROM thread_happenings r WHERE r.reading='regard'`,
    toHappening: (row) => ({ threadId: row.thread_id, at: row.as_of, channel: "met",
      ...sides(row.thread_id, row.actor_thread_id, row.person_thread_id), happened: row.act,
      witnesses: Math.max(0, Number(row.present) - 2), account: row.account,
      source: `regard:${row.regard_id}`, evidence: JSON.parse(row.evidence_refs_json), sourceRef: row.source_ref }),
    // What listPerceivedRegard gives the Body, rebuilt from the happening.
    back: (h) => ({ regardId: h.source.slice(7), personThreadId: (h.subject === "self" ? h.by : h.subject).slice(7), act: h.happened,
      actorThreadId: h.by === "self" ? h.threadId : h.by.slice(7), account: h.account, evidenceRefs: h.evidence,
      sourceRef: h.sourceRef, asOf: h.at, witnesses: h.witnesses }),
    store: (stores, h) => stores.experienceStore.listPerceivedRegard(h.threadId, (h.subject === "self" ? h.by : h.subject).slice(7),
      { before: new Date(Date.parse(h.at) + 1).toISOString(), limit: 96 }).find((item) => item.regardId === h.source.slice(7)) ?? null,
  },
  ledger: {
    sql: `SELECT thread_a,thread_b,door,seq,kind,actor_thread_id,occurred_at,source_ref FROM relationship_ledger`,
    // One record, two lives: each Thread of the pair lived it.
    toHappening: (row) => [row.thread_a, row.thread_b].map((threadId) => {
      const other = threadId === row.thread_a ? row.thread_b : row.thread_a;
      return { threadId, at: row.occurred_at, channel: "met", ...sides(threadId, row.actor_thread_id, other),
        happened: row.kind, door: row.door, source: `ledger:${row.thread_a}:${row.thread_b}:${row.door}:${row.seq}` };
    }),
    back: (h) => ({ door: h.door, kind: h.happened, actorThreadId: h.by === "self" ? h.threadId : h.by.slice(7), occurredAt: h.at, source: h.source }),
    store: (stores, h) => {
      const other = (h.subject === "self" ? h.by : h.subject).slice(7);
      const acts = stores.experienceStore.listPairActs(h.threadId, other, { before: new Date(Date.parse(h.at) + 1).toISOString(), limit: 96 });
      return acts.find((act) => act.occurredAt === h.at && act.door === h.door && act.kind === h.happened) ?? null;
    },
  },
  talkTone: {
    // How time together felt (S5b reading), for whoever it was with: the
    // talks that ended in that reflection, as talksFelt pairs them.
    sql: `SELECT r.reading_id,r.thread_id,r.reading,r.source_kind,r.source_ref,r.at,r.note,p.thread_id AS other
      FROM thread_engagement_readings r
      JOIN thread_encounter_story_timeline t ON t.thread_id=r.thread_id AND t.occurred_at=r.at
      JOIN encounter_story_thread_presence p ON p.encounter_ref=t.encounter_ref AND p.thread_id<>r.thread_id
      WHERE r.source_kind<>'sitting'`,
    toHappening: (row) => (TONES.talk[row.reading] === undefined ? null : { threadId: row.thread_id, at: row.at, channel: "met",
      subject: ref("thread", row.other), by: null, happened: "time_together", tone: TONES.talk[row.reading], reading: row.reading,
      source: `reading:${row.reading_id}`, sourceKind: row.source_kind, sourceRef: row.source_ref, note: row.note }),
    back: (h) => ({ reading: h.reading, sourceKind: h.sourceKind, sourceRef: h.sourceRef, at: h.at, note: h.note, readingId: h.source.slice(8) }),
    store: (stores, h) => stores.experienceStore.listEngagementReadings(h.threadId, { since: h.at, until: new Date(Date.parse(h.at) + 1).toISOString(), limit: 96 })
      .find((item) => item.at === h.at && item.reading === h.reading && item.sourceRef === h.sourceRef) ?? null,
  },
  teaching: {
    sql: `SELECT knowledge_id,thread_id,source_ref,at FROM thread_knowledge_events
      WHERE learning='discovery' AND source_kind='heard' AND source_ref LIKE 'thread:%'`,
    toHappening: (row) => ({ threadId: row.thread_id, at: row.at, channel: "met", subject: "self", by: row.source_ref,
      happened: "received_teaching", source: `knowledge:${row.knowledge_id}` }),
    back: (h) => h.at,
    store: (stores, h) => stores.experienceStore.listPairTeaching({ hearerThreadId: h.threadId, tellerThreadId: h.by.slice(7),
      since: h.at, until: h.at, limit: 32 }).find((at) => at === h.at) ?? null,
  },
  talkedOver: {
    sql: `SELECT o.encounter_ref,o.thread_id,o.interrupted AS cut,t.occurred_at,p.thread_id AS other,p.interrupted AS theirsCut,
      (SELECT COUNT(*) FROM encounter_story_thread_presence x WHERE x.encounter_ref=o.encounter_ref) AS present
      FROM encounter_story_participation o
      JOIN thread_encounter_story_timeline t ON t.thread_id=o.thread_id AND t.encounter_ref=o.encounter_ref
      JOIN encounter_story_participation p ON p.encounter_ref=o.encounter_ref AND p.thread_id<>o.thread_id
      WHERE o.utterances>0 AND p.utterances>0 AND (o.interrupted>0 OR p.interrupted>0)`,
    toHappening: (row) => ({ threadId: row.thread_id, at: row.occurred_at, channel: "met", subject: "self", by: ref("thread", row.other),
      happened: "talked_over", count: { me: row.cut, them: row.theirsCut }, witnesses: Math.max(0, row.present - 2),
      source: `encounter:${row.encounter_ref}` }),
    back: (h) => ({ me: h.count.me, them: h.count.them, witnesses: h.witnesses }),
    store: (stores, h) => {
      const contact = stores.experienceStore.listSharedContact(h.threadId, h.by.slice(7), { before: new Date(Date.parse(h.at) + 1).toISOString(), limit: 96 })
        .find((item) => item.at === h.at && item.kind === "conversation");
      return contact ? { me: contact.interrupted.me, them: contact.interrupted.them, witnesses: contact.witnesses } : null;
    },
  },
  storyPeople: {
    sql: `SELECT sitting_id,thread_id,work_ref,who_key,who,happened,struck,read_at FROM thread_story_people`,
    happeningsSql: `SELECT source_ref AS sitting_id,thread_id,work_ref,who_key,subject_name AS who,happened,appraisal AS struck,at AS read_at
      FROM thread_happenings WHERE reading='story'`,
    toHappening: (row) => ({ threadId: row.thread_id, at: row.read_at, channel: "read", subject: `figure:${row.work_ref}:${row.who_key}`,
      subjectName: row.who, by: null, happened: row.happened, struck: row.struck, source: `sitting:${row.sitting_id}` }),
    back: (h) => {
      const [, ...rest] = h.subject.split(":");
      const whoKey = rest.pop();
      return { workRef: rest.join(":"), whoKey, who: h.subjectName, happened: h.happened, struck: h.struck, at: h.at, sittingId: h.source.slice(8) };
    },
    store: (stores, h) => stores.experienceStore.storyPeopleRead(h.threadId, { since: h.at, until: new Date(Date.parse(h.at) + 1).toISOString(), limit: 96 })
      .find((item) => item.sittingId === h.source.slice(8) && item.who === h.subjectName) ?? null,
  },
  appointments: {
    sql: `SELECT o.appointment_id,o.outcome,o.settled_at,o.absent_json FROM thread_appointment_outcomes o`,
    toHappening: () => null, // counted below; ADR-0050 Phase 3 reads them per party
  },
  humanVisits: {
    sql: `SELECT human_encounter_id,thread_id,visitor_principal,encounter_ref,occurred_at FROM thread_human_encounters`,
    toHappening: (row) => ({ threadId: row.thread_id, at: row.occurred_at, channel: "met", subject: `human:${row.visitor_principal}`,
      by: null, happened: "time_together", source: `encounter:${row.encounter_ref}` }),
  },
});

const sorted = (value) => JSON.stringify(value, Object.keys(value ?? {}).sort());

export async function readerDryRun({ snapshot, stores = null, maxChecks = 4000 }) {
  const db = new DatabaseSync(snapshot, { readOnly: true });
  const tables = new Set(db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map((row) => row.name));
  const result = { sources: {}, outcome: { direct: 0, neutralNull: 0, outOfRange: 0, noSource: 0, signMismatch: 0 }, vocabulary: {} };
  try {
    for (const [name, source] of Object.entries(SOURCES)) {
      const table = source.table ?? source.sql.match(/FROM (\w+)/u)[1];
      // Since ADR-0052 §4 regard and story people live in thread_happenings.
      const sql = !tables.has(table) && source.happeningsSql && tables.has("thread_happenings") ? source.happeningsSql : source.sql;
      if (sql === source.sql && !tables.has(table)) { result.sources[name] = { table, missing: true }; continue; }
      const rows = db.prepare(sql).all();
      const happenings = rows.flatMap((row) => [source.toHappening(row)].flat()).filter(Boolean);
      const entry = { rows: rows.length, happenings: happenings.length, checked: 0, equal: 0, notFound: 0, differences: [] };
      for (const h of happenings) {
        result.vocabulary[h.happened] = (result.vocabulary[h.happened] ?? 0) + 1;
        if (DIRECT.has(h.channel) && h.subject === "self") {
          result.outcome.direct += 1;
          if (typeof h.source !== "string" || h.source.length < 3) result.outcome.noSource += 1;
          const v = happeningOutcome(h);
          if (v === null) { result.outcome.neutralNull += 1; continue; }
          if (!(v >= -1 && v <= 1)) result.outcome.outOfRange += 1;
          if (liftOf(h.happened) !== undefined && Math.sign(v) !== Math.sign(-liftOf(h.happened))) result.outcome.signMismatch += 1;
        }
      }
      if (stores && source.back && source.store) {
        for (const h of happenings.slice(0, maxChecks)) {
          entry.checked += 1;
          const actual = source.store(stores, h);
          if (actual === null) { entry.notFound += 1; continue; }
          if (sorted(source.back(h)) === sorted(actual)) entry.equal += 1;
          else if (entry.differences.length < 3) entry.differences.push({ source: h.source, rebuilt: source.back(h), store: actual });
        }
      }
      result.sources[name] = entry;
    }
  } finally { db.close(); }
  return result;
}

async function openStores(snapshot) {
  const [{ localWorldStateStorage }, { openLivedExperienceStore }, { installWorldSchemas }, { readWorldSchemaDigest }] = await Promise.all([
    import("../shared/local-world-state.mjs"), import("#services/world-kernel/src/lived-experience-store.mjs"),
    import("#services/world-kernel/src/world-schema-installation.mjs"), import("../deployment/world-schema-digest.mjs"),
  ]);
  const dir = await mkdtemp(join(tmpdir(), "fibre-one-body-reader-"));
  const copy = join(dir, "world.sqlite");
  await copyFile(snapshot, copy, constants.COPYFILE_FICLONE);
  const root = resolve(new URL("../..", import.meta.url).pathname);
  installWorldSchemas(localWorldStateStorage(copy, { driverId: "sqlite-one-body-install" }),
    { schemaDigest: await readWorldSchemaDigest({ repoRoot: root }), installedAt: new Date().toISOString() });
  const storage = { ...localWorldStateStorage(copy, { driverId: "sqlite-one-body-reader" }), schemaReady: true };
  const experienceStore = openLivedExperienceStore(storage);
  return { copy, stores: { experienceStore }, close: async () => { experienceStore.close?.(); await rm(dir, { recursive: true, force: true }); } };
}

function print(result) {
  const lines = ["One Body path, the reader (ADR-0052 P1b)", "", "Source        rows  happenings  checked  equal  not found"];
  for (const [name, s] of Object.entries(result.sources)) {
    if (s.missing) { lines.push(`${name.padEnd(13)} (no ${s.table})`); continue; }
    lines.push(`${name.padEnd(13)} ${String(s.rows).padStart(4)}  ${String(s.happenings).padStart(10)}  ${String(s.checked).padStart(7)}  ${String(s.equal).padStart(5)}  ${String(s.notFound).padStart(9)}`);
    for (const d of s.differences) lines.push(`   differs ${d.source}: rebuilt ${JSON.stringify(d.rebuilt)} store ${JSON.stringify(d.store)}`);
  }
  const o = result.outcome;
  lines.push("", `Stability (direct, to the Thread itself): ${o.direct} happenings (${o.neutralNull} non-moving null); outcome out of [−1, 1]: ${o.outOfRange}; without a source: ${o.noSource}; sign unlike −LIFT: ${o.signMismatch}`);
  lines.push(`Words seen: ${Object.entries(result.vocabulary).sort((a, b) => b[1] - a[1]).map(([w, n]) => `${w} ${n}`).join(", ")}`);
  return lines.join("\n");
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const argv = process.argv.slice(2);
  const snapshot = parseFlagString(argv, "--snapshot", null);
  if (!snapshot) throw new Error("--snapshot <world.sqlite> is required");
  const opened = argv.includes("--no-store") ? null : await openStores(resolve(snapshot));
  try {
    const result = await readerDryRun({ snapshot: resolve(snapshot), stores: opened?.stores ?? null });
    console.log(argv.includes("--json") ? JSON.stringify(result, null, 2) : print(result));
  } finally { await opened?.close(); }
}
