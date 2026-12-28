// Role in Fibre: a $0 backfill for childhood labs drawn before members
// carried their childhood record (P2b): replays each candidate's own lived
// episodes through the same childhood social life the Birth Center used
// (createChildhoodSocialLife), so every household member gains the
// childhoodHistory a new lab would have (years together, moments, regard,
// acts). Nothing is authored or derived: the record is exactly what the
// episodes already say. Members that already carry one are left alone.
//
//   node tools/population-lab/childhood-history-backfill.mjs --lab <genesis-lab dir>
import { readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { createChildhoodSocialLife } from "#services/birth-center/src/childhood-bonds.mjs";
import { DEFAULT_ORGANISM_POLICY } from "#core/src/organism-policy.mjs";

// One candidate with its members' childhood record, replayed from its episodes.
export function withChildhoodHistory(candidate, { organismPolicy = DEFAULT_ORGANISM_POLICY } = {}) {
  const members = candidate?.household?.members ?? [];
  // A record without felt (backfilled before Dec 28's warmth fix) is replayed again.
  const complete = (member) => member.childhoodHistory !== undefined && member.childhoodHistory?.felt !== undefined;
  if (members.length === 0 || members.every(complete)) return candidate;
  const social = createChildhoodSocialLife({ members, birthDate: candidate.civil.birthDate, genome: {}, organismPolicy });
  for (const episode of [...(candidate.episodes ?? [])].sort((a, b) => String(a.at).localeCompare(String(b.at)))) {
    social.live({ at: episode.at, episodeRef: episode.episodeId, present: episode.people ?? [], happenings: episode.happenings ?? [] });
  }
  return { ...candidate, household: { ...candidate.household, members: members.map((member) => complete(member) ? member
    : { ...member, childhoodHistory: social.historyOf(member.name, { until: candidate.reGenesisAt }) }) } };
}

async function main(argv) {
  const i = argv.indexOf("--lab");
  if (i < 0) throw new Error("usage: childhood-history-backfill --lab <genesis-lab dir>");
  const file = join(resolve(argv[i + 1]), "candidates.json");
  const raw = JSON.parse(await readFile(file, "utf8"));
  const list = Array.isArray(raw) ? raw : raw.candidates;
  const done = list.map((candidate) => withChildhoodHistory(candidate));
  await writeFile(file, `${JSON.stringify(Array.isArray(raw) ? done : { ...raw, candidates: done }, null, 2)}\n`);
  const counts = done.map((c) => (c.household?.members ?? []).filter((m) => m.childhoodHistory).length);
  console.log(`childhood records: ${done.length} candidates, ${counts.reduce((a, b) => a + b, 0)} members (${counts.join(", ")})`);
}

if (process.argv[1] && import.meta.url === new URL(`file://${resolve(process.argv[1])}`).href) {
  main(process.argv.slice(2)).catch((error) => { console.error(error.message); process.exitCode = 1; });
}
