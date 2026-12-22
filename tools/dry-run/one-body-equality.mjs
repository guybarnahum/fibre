// Dry run: one Body path, the equality gate (ADR-0052 P3).
//
// P3 rewrites the Body's feeders on one vocabulary and one reader and must
// leave every Body exactly as it was. This writes what the feeders give, for
// the snapshot cohort at every step of a window, so two trees (before and
// after a P3 slice) can be compared record by record:
//   - where it feels it stands among people (selfStanding);
//   - how it regards each other Thread of the cohort (regardOf);
//   - its Body toward all of them at once (bodyTowardPeople: trust, bonds,
//     standing, stings, the drives the regulation core makes of them);
//   - what its talks did to its mood (talkMoodMoments);
//   - those in stories still with it, and what they did to its mood.
//
//   node tools/dry-run/one-body-equality.mjs --snapshot <S> --lived-since <d> --lived-until <d> [--city <c>] [--step-hours 6] --out <file.json>
//   node tools/dry-run/one-body-equality.mjs --fixture --out <file.json>   (stories and hearsay the snapshot lacks)
//   node tools/dry-run/one-body-equality.mjs --compare <before.json> <after.json>
import { constants } from "node:fs";
import { copyFile, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { loadDryRunCohort, parseFlagNumber, parseFlagString } from "./cohort.mjs";

const HOUR = 3_600_000;
const digest = (value) => createHash("sha256").update(JSON.stringify(value)).digest("hex").slice(0, 16);

export async function openWorld(snapshot) {
  const root = resolve(new URL("../..", import.meta.url).pathname);
  const [{ localWorldStateStorage }, { openWorldStore }, { openLivedExperienceStore }, { openAutobiographicalMemoryStore },
    { installWorldSchemas }, { readWorldSchemaDigest }, { openLivedNowStore }] = await Promise.all([
    import("../shared/local-world-state.mjs"), import("#services/world-kernel/src/persistence.mjs"),
    import("#services/world-kernel/src/lived-experience-store.mjs"), import("#services/world-kernel/src/autobiographical-memory-store.mjs"),
    import("#services/world-kernel/src/world-schema-installation.mjs"), import("../deployment/world-schema-digest.mjs"),
    import("#services/world-kernel/src/lived-now-store.mjs"),
  ]);
  const { openIdentityStore } = await import("#services/world-kernel/src/identity-store.mjs");
  const dir = await mkdtemp(join(tmpdir(), "fibre-one-body-equality-"));
  const copy = join(dir, "world.sqlite");
  await copyFile(snapshot, copy, constants.COPYFILE_FICLONE);
  installWorldSchemas(localWorldStateStorage(copy, { driverId: "sqlite-one-body-equality-install" }),
    { schemaDigest: await readWorldSchemaDigest({ repoRoot: root }), installedAt: "2026-12-14T00:00:00.000Z" });
  const storage = { ...localWorldStateStorage(copy, { driverId: "sqlite-one-body-equality" }), schemaReady: true };
  const stores = { worldStore: openWorldStore(storage), experienceStore: openLivedExperienceStore(storage),
    memoryStore: openAutobiographicalMemoryStore(storage), livedNowStore: openLivedNowStore(storage), identityStore: openIdentityStore(storage) };
  const { DatabaseSync } = await import("node:sqlite");
  const db = new DatabaseSync(copy, { readOnly: true });
  const situations = db.prepare("SELECT thread_id,established_at,record_json FROM current_situation_records ORDER BY established_at")
    .all().map((row) => ({ threadId: row.thread_id, at: row.established_at, situation: JSON.parse(row.record_json) }));
  db.close();
  // The situation a Thread was living at a moment: its latest established before it.
  stores.situationAt = (threadId, at) => situations.filter((item) => item.threadId === threadId && item.at <= at).at(-1)?.situation ?? null;
  return { stores, copy, close: async () => { for (const store of Object.values(stores)) store.close?.(); await rm(dir, { recursive: true, force: true }); } };
}

export async function bodyRecords({ snapshot, threadIds, since, until, stepHours = 6 }) {
  const { socialBodyLoci, bodyTowardPeople, livedRegulationForLivedHistory } = await import("#services/world-kernel/src/lived-now-regulation.mjs");
  const { regardOf, selfStanding, talkMoodMoments } = await import("#services/world-kernel/src/social-body.mjs");
  const { othersInMind, vicariousMoodMoments } = await import("#services/world-kernel/src/vicarious.mjs");
  const { stores, close } = await openWorld(snapshot);
  const records = {};
  try {
    const threads = threadIds.map((id) => stores.worldStore.getThread(id));
    for (let t = Date.parse(since); t <= Date.parse(until); t += stepHours * HOUR) {
      const at = new Date(t).toISOString();
      for (const thread of threads) {
        const loci = socialBodyLoci(thread);
        const key = `${thread.threadId}@${at}`;
        const others = threads.filter((other) => other.threadId !== thread.threadId);
        records[`${key}:self`] = selfStanding({ experienceStore: stores.experienceStore, threadId: thread.threadId, at, standingLocus: loci.standing });
        for (const other of others) {
          records[`${key}:regard:${other.threadId}`] = regardOf({ experienceStore: stores.experienceStore, threadId: thread.threadId,
            otherThreadId: other.threadId, at, trustLocus: loci.trust, standingLocus: loci.standing, attachmentLocus: loci.attachment });
        }
        const toward = bodyTowardPeople({ thread, experienceStore: stores.experienceStore, memoryStore: stores.memoryStore, asOf: at,
          people: others.slice(0, 4).map((other) => ({ threadId: other.threadId, present: true, evidenceRef: `cohort:${other.threadId}` })) });
        records[`${key}:toward`] = toward === null ? null : { drives: toward.drives, intrinsicAffect: toward.intrinsicAffect };
        const situation = stores.situationAt(thread.threadId, at);
        if (situation !== null) {
          const frame = livedRegulationForLivedHistory({ thread, livedNowStore: stores.livedNowStore, currentSituation: situation,
            experienceStore: stores.experienceStore, memoryStore: stores.memoryStore, asOf: at,
            perceivedPeople: others.slice(0, 4).map((other) => ({ threadId: other.threadId, present: true, evidenceRef: `cohort:${other.threadId}` })) });
          records[`${key}:frame`] = frame === null ? null : { drives: frame.drives, intrinsicAffect: frame.intrinsicAffect };
        }
        records[`${key}:talkMood`] = talkMoodMoments({ experienceStore: stores.experienceStore, threadId: thread.threadId, at });
        records[`${key}:othersInMind`] = othersInMind({ experienceStore: stores.experienceStore, threadId: thread.threadId, at, attachmentLocus: loci.attachment });
        records[`${key}:vicariousMood`] = vicariousMoodMoments({ experienceStore: stores.experienceStore, threadId: thread.threadId, at, attachmentLocus: loci.attachment });
      }
    }
  } finally { await close(); }
  return Object.fromEntries(Object.entries(records).map(([key, value]) => [key, { digest: digest(value), value }]));
}

// A synthetic World with what the snapshot lacks (people in stories, things
// heard), lived over three weeks, so the their-shoes feeders are compared on
// real store reads too: fates opened and settled, fresh doings, hearsay.
export async function fixtureRecords({ stepHours = 3, seed = "one-body-equality", heard = true } = {}) {
  const { readFileSync } = await import("node:fs");
  const { mulberry32 } = await import("./cohort.mjs");
  const { openWorldStore } = await import("#services/world-kernel/src/persistence.mjs");
  const { openLivedExperienceStore } = await import("#services/world-kernel/src/lived-experience-store.mjs");
  const { installedWorldStateStorage } = await import("#services/world-kernel/test/support/world-state-storage-fixture.mjs");
  const { othersInMind, vicariousMoodMoments } = await import("#services/world-kernel/src/vicarious.mjs");
  const dir = await mkdtemp(join(tmpdir(), "fibre-one-body-fixture-"));
  const records = {};
  try {
    const storage = installedWorldStateStorage(join(dir, "world.sqlite"));
    const world = openWorldStore(storage), exp = openLivedExperienceStore(storage);
    const seedThread = JSON.parse(readFileSync(new URL("../../fixtures/threads/mina.thread.json", import.meta.url), "utf8"));
    const self = structuredClone(seedThread); self.threadId = "thr_fixture_self"; self.provenance.lastEventId = "evt_fixture_self";
    world.seedThread(self);
    const random = mulberry32(seed);
    const pick = (items) => items[Math.floor(random() * items.length)];
    const WORDS = ["credited", "corrected", "humiliated_publicly", "left_out", "lost_someone", "parted_from_loved", "reunited_with_loved",
      "in_danger", "in_danger", "safe_again", "achieved", "failed", "nothing_much"];
    const WHO = ["Moses", "Aaron", "Miriam", "Pharaoh", "Joseph"];
    const start = Date.parse("2026-11-01T08:00:00.000Z");
    for (let day = 0; day < 21; day += 1) {
      const at = new Date(start + day * 24 * HOUR + Math.floor(random() * 10) * HOUR).toISOString();
      if (random() < 0.8) {
        const workRef = pick(["book:exodus", "book:genesis", "book:josephus"]);
        const who = [...new Set([pick(WHO), pick(WHO)])];
        exp.recordStoryPeople({ threadId: self.threadId, workRef, sittingId: `sit_fx_${day}`, at,
          people: who.map((name) => ({ who: name, wants: "to live", fears: "the end", happened: pick(WORDS), struck: pick(["admire", "ordinary", "dislike"]) })) });
      }
      if (random() < 0.5 && heard) {
        exp.recordHeardEncounter({ threadId: self.threadId, entity: pick(["figure:marta_bekele", "figure:the_baker", "human:person_neighbour01"]),
          tellerThreadId: self.threadId, at: new Date(Date.parse(at) + HOUR).toISOString(), tone: Math.round((random() * 2 - 1) * 10) / 10,
          happened: pick(WORDS.filter((word) => word !== "nothing_much")), sourceRef: `enc_fx_${day}` });
      }
    }
    for (let t = start; t <= start + 24 * 24 * HOUR; t += stepHours * HOUR) {
      const at = new Date(t).toISOString();
      records[`fixture@${at}:othersInMind`] = othersInMind({ experienceStore: exp, threadId: self.threadId, at });
      records[`fixture@${at}:vicariousMood`] = vicariousMoodMoments({ experienceStore: exp, threadId: self.threadId, at });
    }
    exp.close?.(); world.close?.();
  } finally { await rm(dir, { recursive: true, force: true }); }
  return Object.fromEntries(Object.entries(records).map(([key, value]) => [key, { digest: digest(value), value }]));
}

export function compareRecords(before, after) {
  const keys = new Set([...Object.keys(before), ...Object.keys(after)]);
  const differ = [...keys].filter((key) => before[key]?.digest !== after[key]?.digest);
  const byKind = {};
  for (const key of keys) {
    const name = key.slice(key.indexOf("@")).split(":").find((part, index) => index > 0 && /^[a-zA-Z]+$/u.test(part)) ?? "other";
    byKind[name] ??= { records: 0, differ: 0 };
    byKind[name].records += 1;
    if (differ.includes(key)) byKind[name].differ += 1;
  }
  return { records: keys.size, differ: differ.length, byKind, first: differ.slice(0, 3).map((key) => ({ key, before: before[key]?.value, after: after[key]?.value })) };
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const argv = process.argv.slice(2);
  if (argv[0] === "--compare") {
    const [before, after] = await Promise.all(argv.slice(1, 3).map(async (path) => JSON.parse(await readFile(path, "utf8"))));
    const result = compareRecords(before, after);
    console.log(JSON.stringify({ records: result.records, differ: result.differ, byKind: result.byKind }, null, 1));
    if (result.differ > 0) console.log(JSON.stringify(result.first, null, 1).slice(0, 4000));
    process.exitCode = result.differ === 0 ? 0 : 1;
  } else if (argv.includes("--fixture")) {
    const records = await fixtureRecords({ stepHours: parseFlagNumber(argv, "--step-hours", 3), heard: !argv.includes("--no-heard") });
    await writeFile(parseFlagString(argv, "--out", "one-body-fixture.json"), JSON.stringify(records));
    const felt = Object.values(records).filter((item) => Array.isArray(item.value) && item.value.length > 0).length;
    console.log(`${Object.keys(records).length} fixture records, ${felt} with something felt`);
  } else {
    const snapshot = resolve(parseFlagString(argv, "--snapshot", ""));
    const cohort = loadDryRunCohort({ argv, quiet: true });
    const records = await bodyRecords({ snapshot, threadIds: cohort.threads.map((member) => member.id),
      since: parseFlagString(argv, "--lived-since", null), until: parseFlagString(argv, "--lived-until", null),
      stepHours: parseFlagNumber(argv, "--step-hours", 6) });
    await writeFile(parseFlagString(argv, "--out", "one-body-equality.json"), JSON.stringify(records));
    console.log(`${Object.keys(records).length} records for ${cohort.threads.length} Threads`);
  }
}
