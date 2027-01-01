// The goal-tree readout of a World copy, read-only: a staging snapshot (the
// newest by default) or a rehearsal's run. Each living Thread's day, then the
// checks the copy can answer, each with its formula, inputs and target.
// Thread-private: it reads only .fibre/ and prints to the operator.
//
//   npm run world:readout -- [--snapshot <file> | --run <dir> [--against <control run dir>]] [--hours 48]
import { readdir, readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { ambienceComparison, extractWorldFailures, printWorldRun, readWorldRun } from "./world-run-readout.mjs";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const USAGE = "usage: world:readout -- [--snapshot <file> | --run <dir> [--against <control run dir>]] [--hours 48]";

function options(argv) {
  const o = { snapshot: null, run: null, against: null, hours: 48 };
  for (let i = 0; i < argv.length; i += 2) {
    const [name, value] = [argv[i], argv[i + 1]];
    if (name === "--snapshot") o.snapshot = value;
    else if (name === "--run") o.run = value;
    else if (name === "--against") o.against = value;
    else if (name === "--hours") o.hours = Number(value);
    else throw new TypeError(USAGE);
  }
  if ((o.snapshot !== null && o.run !== null) || (o.against !== null && o.run === null) || !(o.hours > 0)) throw new TypeError(USAGE);
  return o;
}

async function main(argv) {
  const o = options(argv);
  if (o.run !== null) {
    const rehearsal = async (path) => {
      const dir = resolve(path);
      const report = JSON.parse(await readFile(join(dir, "report.json"), "utf8"));
      const eventLines = (await readFile(join(dir, "events.jsonl"), "utf8")).split("\n");
      const captures = eventLines.filter((line) => line.startsWith('{"event":"model-capture"')).map((line) => JSON.parse(line));
      const modelCalls = eventLines.filter((line) => line.startsWith('{"event":"model-call"')).map((line) => JSON.parse(line));
      const worldFailures = extractWorldFailures(eventLines);
      const from = new Date(Math.max(Date.parse(report.from), Date.parse(report.to) - o.hours * 3_600_000)).toISOString();
      return { report, from, run: readWorldRun({ path: join(dir, "world.sqlite"), from, to: report.to, captures, modelCalls, worldFailures }) };
    };
    const treatment = await rehearsal(o.run);
    console.log(`Rehearsal ${treatment.report.label} · ${treatment.from.slice(0, 16)}Z → ${treatment.report.to.slice(0, 16)}Z`);
    printWorldRun(treatment.run, { rehearsal: true });
    if (o.against !== null) {
      const control = await rehearsal(o.against);
      console.log(`\nAgainst ${control.report.label} · ${control.from.slice(0, 16)}Z → ${control.report.to.slice(0, 16)}Z`);
      for (const line of ambienceComparison(treatment.run, control.run).lines) console.log(line);
    }
    return;
  }
  const snapshots = join(ROOT, ".fibre", "snapshots");
  const path = o.snapshot !== null ? resolve(o.snapshot)
    : join(snapshots, (await readdir(snapshots)).filter((name) => name.endsWith(".sqlite")).sort().at(-1) ?? "");
  const meta = JSON.parse(await readFile(`${path}.json`, "utf8"));
  const from = new Date(Date.parse(meta.at) - o.hours * 3_600_000).toISOString();
  console.log(`World ${meta.env} at ${meta.at} (${String(meta.gitSha).slice(0, 7)}) · ${from.slice(0, 16)}Z → ${meta.at.slice(0, 16)}Z`);
  printWorldRun(readWorldRun({ path, from, to: meta.at }));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2)).catch((error) => { process.stderr.write(`World readout: ${error?.message ?? error}\n`); process.exitCode = 1; });
}
