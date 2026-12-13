// Dry run: the social battery (G4.1 tired-ending; FF-B2A, Dec 5). Live turns
// were taken "a little" tired of talk nine times in ten, silence did not rise
// with tiredness, and "worn out" was almost never felt. Before any change to
// how cognition is told, this asks whether the Body itself has the range: what
// a rehearsal's lived talk does to each Thread's battery, through the World's
// own exposure costs and recovery and the core's own felt urges, and what one
// candidate change would do. Read-only over a copy of a rehearsal's World.
//
// The battery (social-body.mjs): each turn of talk costs in proportion to how
// unknown the other is, plus the harm they might do; it recovers with a
// 90-minute half-life. In eight people who meet daily, everyone is known and
// trusted, so a turn with anyone costs almost nothing. The candidate: a turn
// of talk is effort in itself, a species cost owed to anyone (`--effort`, as a
// share of a turn with a trusted stranger), which familiarity does not remove.
//
// Open loop: the run's own conversations replayed as they happened. Closed
// loop: the same conversations, but a Body that feels talk tiring may end it,
// turn by turn, likelier the more tired (the cognition stand-in's one free
// weight, `--leave`: how far a mind acts on the felt line is not known yet);
// a talk one of them ends is shorter for everyone in it, and what is not
// spoken does not drain anyone later. Felt words are the World's
// (feltSocialBody); genes act only in the core.
//
//   npm run dry-run:social-battery -- --run <fast-forward dir> [--effort 0.5] [--leave 0.3] [--seeds 20]
import { copyFileSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { normalizeOrganismPolicy } from "#core/src/organism-policy.mjs";
import { evaluateIntrinsicRegulation } from "#core/src/intrinsic-regulation.mjs";
import { localWorldStateStorage } from "../shared/local-world-state.mjs";
import { parseJsonc } from "../deployment/cloudflare-operator.mjs";
import { readWorldSchemaDigest } from "../deployment/world-schema-digest.mjs";
import { installWorldSchemas } from "#services/world-kernel/src/world-schema-installation.mjs";
import { openWorldStore } from "#services/world-kernel/src/persistence.mjs";
import { openLivedExperienceStore } from "#services/world-kernel/src/lived-experience-store.mjs";
import { exposureCost, regardOf, socialDepletion } from "#services/world-kernel/src/social-body.mjs";
import { feltSocialBody } from "#services/world-kernel/src/interoceptive-cognition.mjs";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const USAGE = "usage: dry-run:social-battery -- --run <fast-forward dir> [--effort 0.5] [--leave 0.3] [--seeds 20]";
const WINDOW_MS = 12 * 3_600_000;
const STEP_MS = 15 * 60_000;

// Which band of the World's words a felt battery is in (interoceptive-cognition.mjs):
// 0 not felt, 1 a little, 2 tiring, 3 worn out.
export function bandOf(lines) {
  const line = lines.find((text) => /tire you|tiring you|worn out by talk/u.test(text)) ?? null;
  return line === null ? 0 : /worn out/u.test(line) ? 3 : /tiring you/u.test(line) ? 2 : 1;
}

// A turn's cost under an arm: the World's own, or with a species effort owed
// to anyone (a share of what a turn with a trusted stranger costs).
export function turnCost({ regard, kind, effort }) {
  return exposureCost({ ...regard, kind }) + effort * exposureCost({ knowing: 0, staleness: 0, trust: 1, kind });
}

// The cognition stand-in: the chance a Body ends the talk at this turn, by
// how tired of talk it feels.
export const leaveChance = (band, weight) => (band < 2 ? 0 : Math.min(1, weight * (band - 1)));

// A small seeded generator, so arms and seeds are reproducible.
export function seeded(seed) {
  let state = seed >>> 0 || 1;
  return () => { state ^= state << 13; state ^= state >>> 17; state ^= state << 5; return (state >>> 0) / 4_294_967_296; };
}

// The run's conversations, each once, with who spoke in it and how known and
// trusted each found the other then; and each Thread's messages.
export function livedTalk({ threads, experience, from, to }) {
  const talks = new Map(), messages = [];
  for (const { threadId } of threads) {
    const seen = new Set();
    for (let ms = from - WINDOW_MS; ms < to; ms += 3 * 3_600_000) {
      for (const item of experience.listSocialExposures(threadId, { since: new Date(ms).toISOString(),
        until: new Date(Math.min(to, ms + 3 * 3_600_000)).toISOString(), limit: 32 })) {
        if (seen.has(item.ref)) continue;
        seen.add(item.ref);
        const regard = regardOf({ experienceStore: experience, threadId, otherThreadId: item.otherThreadId, at: item.at });
        if (item.kind === "message") { messages.push({ threadId, at: item.at, regard }); continue; }
        const talk = talks.get(item.ref) ?? { ref: item.ref, at: item.at, turns: item.turns, people: [] };
        talk.people.push({ threadId, regard });
        talks.set(item.ref, talk);
      }
    }
  }
  return { talks: [...talks.values()].sort((a, b) => a.at.localeCompare(b.at)), messages };
}

function options(argv) {
  const o = { run: null, effort: 0.5, leave: 0.3, seeds: 20 };
  for (let i = 0; i < argv.length; i += 2) {
    if (argv[i] === "--run") o.run = argv[i + 1];
    else if (argv[i] === "--effort") o.effort = Number(argv[i + 1]);
    else if (argv[i] === "--leave") o.leave = Number(argv[i + 1]);
    else if (argv[i] === "--seeds") o.seeds = Number(argv[i + 1]);
    else throw new TypeError(USAGE);
  }
  if (o.run === null || !(o.effort >= 0) || !(o.leave >= 0 && o.leave <= 1) || !(o.seeds >= 1)) throw new TypeError(USAGE);
  return o;
}

async function main(argv) {
  const o = options(argv);
  const dir = resolve(o.run);
  const report = JSON.parse(readFileSync(join(dir, "report.json"), "utf8"));
  const scratch = mkdtempSync(join(tmpdir(), "fibre-battery-"));
  try {
    const path = join(scratch, "world.sqlite");
    copyFileSync(join(dir, "world.sqlite"), path);
    installWorldSchemas(localWorldStateStorage(path, { driverId: "sqlite-dry-run-install" }),
      { schemaDigest: await readWorldSchemaDigest({ repoRoot: ROOT }), installedAt: report.to ?? report.from });
    const storage = { ...localWorldStateStorage(path, { driverId: "sqlite-dry-run" }), schemaReady: true };
    const world = openWorldStore(storage), experience = openLivedExperienceStore(storage);
    const wrangler = parseJsonc(readFileSync(join(ROOT, "infra/deployments/world-kernel/cloudflare/wrangler.jsonc"), "utf8"));
    const organismPolicy = normalizeOrganismPolicy(JSON.parse(report.policy ?? wrangler.vars.FIBRE_ORGANISM_POLICY));
    const from = Date.parse(report.from), to = Date.parse(report.to);
    const threads = report.threads.map(({ threadId, name }) => ({ threadId, name: String(name).split(" ")[0],
      thread: world.getThread(threadId, { required: false }) })).filter((item) => item.thread !== null);
    const { talks, messages } = livedTalk({ threads, experience, from, to });
    experience.close(); world.close();

    // How a Body feels a battery level: the core's felt urge, in the World's words.
    const feltCache = new Map();
    const felt = (thread, depletion, asOf) => {
      const key = `${thread.threadId}:${Math.round(depletion * 200)}`;
      if (!feltCache.has(key)) {
        const frame = evaluateIntrinsicRegulation({ perceptFrame: { asOf, evidenceRefs: ["dry-run:battery"],
          socialEnergy: { depletion, evidenceRefs: ["dry-run:battery"] } },
          runtimeBaselines: thread.genome?.runtimeBaselines ?? {}, urgeProjection: thread.genome?.urgeProjection ?? null, organismPolicy });
        const drive = frame.drives.find((item) => item.family === "social_energy") ?? null;
        feltCache.set(key, { band: bandOf(feltSocialBody(frame)), pressure: drive?.pressure ?? 0, direction: drive?.inheritedDirection ?? "—" });
      }
      return feltCache.get(key);
    };

    // One arm: each Thread's drain events, the conversation as lived (or as a
    // tired Body cut it short), and its battery sampled through the run.
    const live = ({ effort, strangers = false, leave = null, random = null }) => {
      const events = new Map(threads.map(({ threadId }) => [threadId, []]));
      const cost = (regard, kind) => turnCost({ regard: strangers ? { knowing: 0, staleness: 0, trust: 0 } : regard, kind, effort });
      const levelAt = (threadId, ms) => socialDepletion(events.get(threadId).filter((item) => Date.parse(item.at) <= ms && Date.parse(item.at) > ms - WINDOW_MS),
        { asOf: new Date(ms).toISOString() });
      const byId = new Map(threads.map((item) => [item.threadId, item]));
      const pending = [...messages.map((item) => ({ ...item, message: true })), ...talks].sort((a, b) => a.at.localeCompare(b.at));
      const ends = [];
      for (const item of pending) {
        if (item.message) { events.get(item.threadId).push({ at: item.at, turns: 1, cost: cost(item.regard, "message") }); continue; }
        const ms = Date.parse(item.at);
        const people = item.people.filter((person) => byId.has(person.threadId))
          .map((person) => ({ ...person, start: levelAt(person.threadId, ms), each: cost(person.regard, "conversation") }));
        let spoken = item.turns, endedTired = false;
        if (leave !== null) {
          for (let turn = 1; turn <= item.turns && !endedTired; turn += 1) {
            for (const person of people) {
              const { band } = felt(byId.get(person.threadId).thread, Math.min(1, person.start + turn * person.each), item.at);
              if (random() < leaveChance(band, leave)) { spoken = turn; endedTired = true; break; }
            }
          }
        }
        for (const person of people) events.get(person.threadId).push({ at: item.at, turns: spoken, cost: person.each });
        if (ms >= from) ends.push({ people: people.map((person) => person.threadId), lived: item.turns, spoken, endedTired,
          bands: people.map((person) => felt(byId.get(person.threadId).thread, Math.min(1, person.start + spoken * person.each), item.at).band) });
      }
      const perThread = new Map(threads.map(({ threadId, thread }) => {
        const counts = [0, 0, 0, 0];
        let peak = 0, direction = "—";
        for (let ms = from; ms <= to; ms += STEP_MS) {
          const state = felt(thread, levelAt(threadId, ms), new Date(ms).toISOString());
          counts[state.band] += 1; peak = Math.max(peak, state.pressure); direction = state.direction;
        }
        const mine = ends.filter((end) => end.people.includes(threadId));
        return [threadId, { counts, peak, direction, talks: mine.length, turns: mine.reduce((a, b) => a + b.spoken, 0),
          lived: mine.reduce((a, b) => a + b.lived, 0), tired: mine.filter((end) => end.bands[end.people.indexOf(threadId)] >= 2).length,
          endedTired: mine.filter((end) => end.endedTired).length }];
      }));
      return { perThread, ends };
    };

    const arms = [
      ["as built, open loop", () => live({ effort: 0 })],
      [`effort ${o.effort}, open loop`, () => live({ effort: o.effort })],
      ["ablate familiarity (all strangers), open loop", () => live({ effort: 0, strangers: true })],
      [`effort ${o.effort}, closed loop (leave ${o.leave})`, (seed) => live({ effort: o.effort, leave: o.leave, random: seeded(seed) })],
      [`as built, closed loop (leave ${o.leave})`, (seed) => live({ effort: 0, leave: o.leave, random: seeded(seed) })],
      ["ablate the felt line (effort, nobody leaves)", () => live({ effort: o.effort, leave: 0, random: seeded(1) })],
    ];
    console.log(`Social battery dry run · ${report.label} · ${report.from.slice(0, 16)}Z → ${report.to.slice(0, 16)}Z · ${talks.length} conversations · samples every 15 min`);
    console.log("Per Thread: time felt not / a little / tiring / worn out · peak felt pressure · conversations ending tiring+ · turns spoken of turns lived\n");
    const results = arms.map(([name, run]) => {
      const closed = name.includes("closed loop");
      const runs = Array.from({ length: closed ? o.seeds : 1 }, (_, i) => run(i + 1));
      const mean = (pick) => runs.reduce((a, r) => a + pick(r), 0) / runs.length;
      const per = new Map(threads.map(({ threadId }) => {
        const first = runs[0].perThread.get(threadId);
        return [threadId, { direction: first.direction, peak: mean((r) => r.perThread.get(threadId).peak),
          counts: [0, 1, 2, 3].map((b) => mean((r) => r.perThread.get(threadId).counts[b])),
          talks: first.talks, tired: mean((r) => r.perThread.get(threadId).tired), endedTired: mean((r) => r.perThread.get(threadId).endedTired),
          turns: mean((r) => r.perThread.get(threadId).turns), lived: first.lived }];
      }));
      return { name, per };
    });
    for (const { threadId, name } of threads) {
      console.log(`■ ${name}`);
      for (const { name: armName, per } of results) {
        const row = per.get(threadId), total = row.counts.reduce((a, b) => a + b, 0);
        console.log(`    ${armName}: ${row.counts.map((n) => `${Math.round(100 * n / total)}%`).join("/")} · peak ${row.peak.toFixed(2)}`
          + ` · ${row.tired.toFixed(1)}/${row.talks} · turns ${Math.round(row.turns)}/${row.lived}${row.endedTired ? ` · ended tired ${row.endedTired.toFixed(1)}` : ""}`);
      }
    }
    console.log("\n--- By inherited way of restoring (the core's direction) ---");
    for (const { name, per } of results) {
      const by = new Map();
      for (const row of per.values()) {
        const g = by.get(row.direction) ?? { tiring: 0, total: 0, turns: 0, lived: 0 };
        g.tiring += row.counts[2] + row.counts[3]; g.total += row.counts.reduce((a, b) => a + b, 0); g.turns += row.turns; g.lived += row.lived;
        by.set(row.direction, g);
      }
      const all = [...per.values()];
      console.log(`  ${name}: ${[...by].map(([direction, g]) => `${direction} tiring+ ${Math.round(100 * g.tiring / g.total)}%, talk kept ${Math.round(100 * g.turns / g.lived)}%`).join(" · ")}`
        + ` · conversations ending tiring+ ${all.reduce((a, r) => a + r.tired, 0).toFixed(0)}`);
    }
  } finally { rmSync(scratch, { recursive: true, force: true }); }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2)).catch((error) => { process.stderr.write(`Social battery dry run: ${error?.message ?? error}\n`); process.exitCode = 1; });
}
