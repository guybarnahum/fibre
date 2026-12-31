// Dry run: social Body signal-to-noise & battery effort (G4.1 / Chain Audit).
// Read-only over a real fast-forward run's events.jsonl + world.sqlite ($0).
//
// Measures four Chain Audit weak links on recorded live turns:
//   1. Body-line flooding (avg lines/turn, max lines/turn);
//   2. Warm-vs-pressure ratio (warm lines / pressure lines);
//   3. Positive lift/mastery/share contradiction on nothing_new turns;
//   4. Conflicting self:share ("want to tell someone") on tired-of-talk turns.
//
// Evaluates candidate Body-signal hygiene rules (suppress static PLACE.calm,
// suppress stale novelty/mastery glow on nothing_new turns, quiet self:share
// once tired or mid-conversation, and cap live-turn Body lines to the top 4
// pressure-first signals) plus ablations of each rule in turn.
//
//   npm run dry-run:social-signal -- --run <fast-forward dir> [--max-lines 4]
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const USAGE = "usage: dry-run:social-signal -- --run <fast-forward dir> [--max-lines 4]";

const LINE_CLASSES = Object.freeze([
  { kind: "battery", role: "pressure", priority: 100, rx: /Talking (?:has begun to tire|is tiring) you|You are worn out by talk/u },
  { kind: "restore", role: "pressure", priority: 95, rx: /would restore you\.|would revive you/u },
  { kind: "weary", role: "pressure", priority: 90, rx: /You have had enough of /u },
  { kind: "liked", role: "warm", priority: 89, rx: /Being with them is good for you|you would not mind seeing them again|like to see them again|want to see them again soon|gladly see more of them/u },
  { kind: "stung", role: "pressure", priority: 88, rx: /stung|slight|short on patience|under your skin|do not give you the regard|count for little|hurts|guarded|not quite at ease/u },
  { kind: "vicarious", role: "pressure", priority: 85, rx: /afraid for |heart goes out to |galls you |not sorry to see |glad for |sorry for |sting as if/u },
  { kind: "hungry", role: "pressure", priority: 80, rx: /hungry for |hungry to be out|miss company|little real company|badly want company|You miss /u },
  { kind: "share", role: "warm", priority: 60, rx: /Something has lifted you; you want to tell|Something you came across is still with you|on your mind:/u },
  { kind: "lift", role: "warm", priority: 45, rx: /Life out in the world has lit you up|Something you lived lately has lifted you/u },
  { kind: "mastery", role: "warm", priority: 40, rx: /Getting deeper into something you know|Going further in what you know/u },
  { kind: "promising", role: "warm", priority: 35, rx: /Time with them has lately been good for you/u },
  { kind: "valued", role: "warm", priority: 30, rx: /People value you more|It warms you that they took notice|good spirits|high spirits|going well for you lately|lighter today/u },
  { kind: "calm", role: "warm", priority: 10, rx: /You feel at ease with your place among these people/u },
]);

export function classifyBodyLine(line) {
  const text = String(line ?? "");
  for (const rule of LINE_CLASSES) {
    if (rule.rx.test(text)) return rule;
  }
  return { kind: "other", role: "pressure", priority: 50 };
}

export function extractLiveTurns(runDir) {
  const raw = readFileSync(join(resolve(runDir), "events.jsonl"), "utf8");
  const turns = [];
  for (const line of raw.split("\n")) {
    if (!line.startsWith('{"event":"model-capture"')) continue;
    const row = JSON.parse(line);
    if (!String(row.prompt ?? "").startsWith("social.live-turn")) continue;
    const cap = typeof row.capture === "string" ? JSON.parse(row.capture) : row.capture;
    const inp = cap?.input ?? {};
    const body = Array.isArray(inp.liveInteraction?.body) ? inp.liveInteraction.body : [];
    const spokenSoFar = Number(inp.liveInteraction?.spokenSoFar ?? 0);
    const outText = typeof cap?.output?.text === "string"
      ? cap.output.text
      : typeof cap?.output === "string"
        ? cap.output
        : "";
    const firstWord = outText.trim().split(/\s+/u)[0] ?? "";
    const reading = ["new", "some_new", "nothing_new", "none"].includes(firstWord) ? firstWord : "unknown";
    const silent = /\bSILENT\b/u.test(outText);
    const dseChars = JSON.stringify(inp.developedSelfEvidence ?? []).length;
    const totalChars = JSON.stringify(inp).length;
    const bodyChars = JSON.stringify(body).length;
    turns.push({ body, spokenSoFar, reading, silent, dseChars, totalChars, bodyChars });
  }
  return turns;
}

export function filterBodyLines(turn, arm) {
  const classified = turn.body.map((text, idx) => ({ text, idx, ...classifyBodyLine(text) }));
  const hasBattery = classified.some((c) => c.kind === "battery");
  const hasWeary = classified.some((c) => c.kind === "weary");
  const dull = turn.reading === "nothing_new" || hasWeary;

  let kept = classified.filter((c) => {
    if (arm.dropStaticCalm && c.kind === "calm") return false;
    if (arm.dropStaleLiftOnDull && dull && (c.kind === "lift" || c.kind === "mastery")) return false;
    if (arm.quietShareWhenTiredOrMidTalk && c.kind === "share" && (hasBattery || hasWeary || turn.spokenSoFar >= 2)) return false;
    return true;
  });

  if (Number.isFinite(arm.maxLines) && arm.maxLines > 0 && kept.length > arm.maxLines) {
    kept = [...kept]
      .sort((a, b) => b.priority - a.priority || a.idx - b.idx)
      .slice(0, arm.maxLines)
      .sort((a, b) => a.idx - b.idx);
  }
  return kept;
}

export function evaluateArm(turns, arm) {
  let totalLines = 0;
  let maxLines = 0;
  let warmCount = 0;
  let pressureCount = 0;
  let nothingNewTurns = 0;
  let contradictedNothingNew = 0;
  let tiredTurns = 0;
  let tiredWithShareConflict = 0;
  let tiredWithPositiveOutnumbering = 0;

  for (const turn of turns) {
    const kept = filterBodyLines(turn, arm);
    totalLines += kept.length;
    if (kept.length > maxLines) maxLines = kept.length;
    const warm = kept.filter((c) => c.role === "warm").length;
    const pressure = kept.filter((c) => c.role === "pressure").length;
    warmCount += warm;
    pressureCount += pressure;

    if (turn.reading === "nothing_new") {
      nothingNewTurns += 1;
      if (kept.some((c) => c.kind === "lift" || c.kind === "mastery")) contradictedNothingNew += 1;
    }
    const isTired = kept.some((c) => c.kind === "battery");
    if (isTired) {
      tiredTurns += 1;
      if (kept.some((c) => c.kind === "share")) tiredWithShareConflict += 1;
      if (warm > pressure) tiredWithPositiveOutnumbering += 1;
    }
  }
  const n = Math.max(1, turns.length);
  return Object.freeze({
    turns: turns.length,
    avgLines: Math.round((totalLines / n) * 100) / 100,
    maxLines,
    warmCount,
    pressureCount,
    warmToPressure: pressureCount > 0 ? Math.round((warmCount / pressureCount) * 100) / 100 : warmCount,
    nothingNewTurns,
    contradictionRate: nothingNewTurns > 0 ? Math.round((contradictedNothingNew / nothingNewTurns) * 1000) / 10 : 0,
    tiredTurns,
    tiredShareConflictRate: tiredTurns > 0 ? Math.round((tiredWithShareConflict / tiredTurns) * 1000) / 10 : 0,
    tiredOutnumberedRate: tiredTurns > 0 ? Math.round((tiredWithPositiveOutnumbering / tiredTurns) * 1000) / 10 : 0,
  });
}

function parseArgs(argv) {
  const opts = { run: null, maxLines: 4 };
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === "--run") opts.run = argv[++i];
    else if (argv[i] === "--max-lines") opts.maxLines = Number(argv[++i]);
    else throw new TypeError(USAGE);
  }
  if (!opts.run || !(opts.maxLines > 0)) throw new TypeError(USAGE);
  return opts;
}

export const SOCIAL_SIGNAL_ARMS = Object.freeze([
  Object.freeze({ name: "as built (unfiltered live-turn body)", dropStaticCalm: false, dropStaleLiftOnDull: false, quietShareWhenTiredOrMidTalk: false, maxLines: null }),
  Object.freeze({ name: "proposed (calm quiet + no stale lift on dull + share quiet when tired/mid-talk + cap 4)", dropStaticCalm: true, dropStaleLiftOnDull: true, quietShareWhenTiredOrMidTalk: true, maxLines: 4 }),
  Object.freeze({ name: "ablate: keep static PLACE.calm", dropStaticCalm: false, dropStaleLiftOnDull: true, quietShareWhenTiredOrMidTalk: true, maxLines: 4 }),
  Object.freeze({ name: "ablate: keep stale lift/mastery on dull turns", dropStaticCalm: true, dropStaleLiftOnDull: false, quietShareWhenTiredOrMidTalk: true, maxLines: 4 }),
  Object.freeze({ name: "ablate: keep self:share on tired/mid-talk turns", dropStaticCalm: true, dropStaleLiftOnDull: true, quietShareWhenTiredOrMidTalk: false, maxLines: 4 }),
  Object.freeze({ name: "ablate: no line cap (all remaining lines)", dropStaticCalm: true, dropStaleLiftOnDull: true, quietShareWhenTiredOrMidTalk: true, maxLines: null }),
]);

function main(argv) {
  const opts = parseArgs(argv);
  const turns = extractLiveTurns(opts.run);
  if (turns.length === 0) throw new Error(`no social.live-turn captures found in ${opts.run}`);
  const avgDsePct = Math.round(turns.reduce((s, t) => s + (100 * t.dseChars) / Math.max(1, t.totalChars), 0) / turns.length * 10) / 10;
  const avgBodyPct = Math.round(turns.reduce((s, t) => s + (100 * t.bodyChars) / Math.max(1, t.totalChars), 0) / turns.length * 10) / 10;
  console.log(`Social Body signal dry run · ${opts.run} · ${turns.length} live turns · prompt share: developedSelfEvidence ${avgDsePct}% vs body ${avgBodyPct}%`);
  for (const base of SOCIAL_SIGNAL_ARMS) {
    const arm = base.maxLines === 4 ? { ...base, maxLines: opts.maxLines } : base;
    const m = evaluateArm(turns, arm);
    console.log(`\n■ ${arm.name}`);
    console.log(`  lines/turn: avg ${m.avgLines} (max ${m.maxLines}) · warm ${m.warmCount} vs pressure ${m.pressureCount} (${m.warmToPressure}x)`);
    console.log(`  contradiction on nothing_new (${m.nothingNewTurns}): ${m.contradictionRate}% · tired turns (${m.tiredTurns}): share conflict ${m.tiredShareConflictRate}% · warm > pressure ${m.tiredOutnumberedRate}%`);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2));
}
