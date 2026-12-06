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
// Open loop: the run's own conversations are replayed as they happened; a
// Body that tired sooner would have talked less. Felt words are the World's
// (feltSocialBody); genes act only in the core.
//
//   npm run dry-run:social-battery -- --run <fast-forward dir> [--effort 0.5]
import { copyFileSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { normalizeOrganismPolicy } from "#core/src/organism-policy.mjs";
import { evaluateIntrinsicRegulation } from "#core/src/intrinsic-regulation.mjs";
import { localWorldStateStorage } from "../shared/local-world-state.mjs";
import { parseJsonc } from "../deployment/cloudflare-operator.mjs";
import { readWorldSchemaDigest } from "../deployment/world-schema-digest.mjs";
import { installWorldSchemas } from "../../services/world-kernel/src/world-schema-installation.mjs";
import { openWorldStore } from "../../services/world-kernel/src/persistence.mjs";
import { openLivedExperienceStore } from "../../services/world-kernel/src/lived-experience-store.mjs";
import { exposureCost, regardOf, socialDepletion } from "../../services/world-kernel/src/social-body.mjs";
import { feltSocialBody } from "../../services/world-kernel/src/interoceptive-cognition.mjs";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const USAGE = "usage: dry-run:social-battery -- --run <fast-forward dir> [--effort 0.5]";
const WINDOW_MS = 12 * 3_600_000;
const STEP_MS = 15 * 60_000;
const BANDS = ["not felt", "a little", "tiring", "worn out"];

// Which band of the World's words a felt battery is in (interoceptive-cognition.mjs).
export function bandOf(lines) {
  const line = lines.find((text) => /tire you|tiring you|worn out by talk/u.test(text)) ?? null;
  return line === null ? 0 : /worn out/u.test(line) ? 3 : /tiring you/u.test(line) ? 2 : 1;
}

// A turn's cost under an arm: the World's own, or with a species effort owed
// to anyone (a share of what a turn with a trusted stranger costs).
export function turnCost({ regard, kind, effort }) {
  return exposureCost({ ...regard, kind }) + effort * exposureCost({ knowing: 0, staleness: 0, trust: 1, kind });
}

function options(argv) {
  const o = { run: null, effort: 0.5 };
  for (let i = 0; i < argv.length; i += 2) {
    if (argv[i] === "--run") o.run = argv[i + 1];
    else if (argv[i] === "--effort") o.effort = Number(argv[i + 1]);
    else throw new TypeError(USAGE);
  }
  if (o.run === null || !(o.effort >= 0)) throw new TypeError(USAGE);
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
      { schemaDigest: await readWorldSchemaDigest({ repoRoot: ROOT }) });
    const storage = { ...localWorldStateStorage(path, { driverId: "sqlite-dry-run" }), schemaReady: true };
    const world = openWorldStore(storage), experience = openLivedExperienceStore(storage);
    const wrangler = parseJsonc(readFileSync(join(ROOT, "infra/deployments/world-kernel/cloudflare/wrangler.jsonc"), "utf8"));
    const organismPolicy = normalizeOrganismPolicy(JSON.parse(report.policy ?? wrangler.vars.FIBRE_ORGANISM_POLICY));
    const from = Date.parse(report.from), to = Date.parse(report.to);
    const arms = [["as built", { effort: 0, strangers: false }], [`effort ${o.effort}`, { effort: o.effort, strangers: false }],
      ["ablate familiarity (all strangers)", { effort: 0, strangers: true }]];
    console.log(`Social battery dry run · ${report.label} · ${report.from.slice(0, 16)}Z → ${report.to.slice(0, 16)}Z · samples every 15 min`);
    console.log("Share of time felt: not felt / a little / tiring / worn out · peak felt pressure · conversations ending tiring or worse\n");
    const summary = new Map(arms.map(([name]) => [name, { byDirection: new Map(), ends: [0, 0] }]));
    for (const { threadId, name } of report.threads) {
      const thread = world.getThread(threadId, { required: false });
      if (thread === null) continue;
      // The run's lived talk, each with how known and trusted the other was then.
      const exposures = [], seen = new Set();
      for (let ms = from - WINDOW_MS; ms < to; ms += 3 * 3_600_000) {
        for (const item of experience.listSocialExposures(threadId, { since: new Date(ms).toISOString(),
          until: new Date(Math.min(to, ms + 3 * 3_600_000)).toISOString(), limit: 32 })) {
          if (seen.has(item.ref)) continue;
          seen.add(item.ref);
          exposures.push({ ...item, regard: regardOf({ experienceStore: experience, threadId, otherThreadId: item.otherThreadId, at: item.at }) });
        }
      }
      const felt = (depletion, asOf) => {
        const frame = evaluateIntrinsicRegulation({ perceptFrame: { asOf, evidenceRefs: ["dry-run:battery"],
          socialEnergy: { depletion, evidenceRefs: ["dry-run:battery"] } },
          runtimeBaselines: thread.genome?.runtimeBaselines ?? {}, urgeProjection: thread.genome?.urgeProjection ?? null, organismPolicy });
        const drive = frame.drives.find((item) => item.family === "social_energy") ?? null;
        return { band: bandOf(feltSocialBody(frame)), pressure: drive?.pressure ?? 0, direction: drive?.inheritedDirection ?? "—" };
      };
      const cells = [];
      for (const [armName, arm] of arms) {
        const events = exposures.map((item) => ({ at: item.at, turns: item.turns,
          cost: turnCost({ regard: arm.strangers ? { knowing: 0, staleness: 0, trust: 0 } : item.regard, kind: item.kind, effort: arm.effort }) }));
        const levelAt = (ms) => socialDepletion(events.filter((item) => Date.parse(item.at) <= ms && Date.parse(item.at) > ms - WINDOW_MS),
          { asOf: new Date(ms).toISOString() });
        const counts = [0, 0, 0, 0];
        let peak = 0, direction = "—";
        for (let ms = from; ms <= to; ms += STEP_MS) {
          const state = felt(levelAt(ms), new Date(ms).toISOString());
          counts[state.band] += 1; peak = Math.max(peak, state.pressure); direction = state.direction;
        }
        // At each conversation's end the battery is where the talk left it.
        const ends = exposures.filter((item) => item.kind === "conversation" && Date.parse(item.at) >= from)
          .map((item) => felt(levelAt(Date.parse(item.at)), item.at).band);
        const tired = ends.filter((band) => band >= 2).length;
        const total = counts.reduce((a, b) => a + b, 0);
        cells.push(`${armName}: ${counts.map((n) => `${Math.round(100 * n / total)}%`).join("/")} · peak ${peak.toFixed(2)} · ${tired}/${ends.length}`);
        const s = summary.get(armName);
        s.ends[0] += tired; s.ends[1] += ends.length;
        const row = s.byDirection.get(direction) ?? { tiring: 0, total: 0, peaks: [] };
        row.tiring += counts[2] + counts[3]; row.total += total; row.peaks.push(peak);
        s.byDirection.set(direction, row);
      }
      const lived = exposures.filter((item) => Date.parse(item.at) >= from);
      console.log(`■ ${String(name).split(" ")[0]} (${lived.length} exposures, ${lived.reduce((a, b) => a + b.turns, 0)} turns)`);
      for (const cell of cells) console.log(`    ${cell}`);
    }
    console.log("\n--- By inherited way of restoring (the core's direction) ---");
    for (const [armName, s] of summary) {
      console.log(`  ${armName}: ${[...s.byDirection].map(([direction, row]) => `${direction} tiring+ ${Math.round(100 * row.tiring / row.total)}% (peak ${Math.max(...row.peaks).toFixed(2)})`).join(" · ")}`
        + ` · conversations ending tiring+ ${s.ends[0]}/${s.ends[1]}`);
    }
    experience.close(); world.close();
  } finally { rmSync(scratch, { recursive: true, force: true }); }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2)).catch((error) => { process.stderr.write(`Social battery dry run: ${error?.message ?? error}\n`); process.exitCode = 1; });
}
