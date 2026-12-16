// Role in Fibre: Deterministic generator and freshness checker projecting the canonical
// docs/validation/goal-tree-scorecard.md into machine-readable JSON and the Admin Dashboard data module.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

import { parseDocumentFrontMatter } from "./document-integrity.mjs";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
export const SCORECARD_SOURCE_PATH = "docs/validation/goal-tree-scorecard.md";
export const SCORECARD_JSON_PATH = "docs/validation/goal-tree-scorecard.json";
export const SCORECARD_ADMIN_MODULE_PATH = "apps/admin-dashboard/generated/goal-scorecard.mjs";

const PILLAR_SHORT_NAMES = Object.freeze({
  G1: "Economy",
  G2: "Trust & Gov",
  G3: "Craft & Media",
  G4: "Social Life",
  G5: "Engine",
});

const LEAF_DEEP_LINKS = Object.freeze({
  "G1.1": "/goals?pillar=G1",
  "G1.2": "/goals?pillar=G1",
  "G1.3": "/goals?pillar=G1",
  "G2.1": "/activity",
  "G2.2": "/threads",
  "G2.3": "/goals?pillar=G2",
  "G3.1": "/society?tab=divergence",
  "G3.2": "/society?tab=divergence",
  "G3.3": "/society?tab=divergence",
  "G4.1": "/society?tab=social",
  "G4.2": "/society?tab=social",
  "G4.3": "/society?tab=social",
  "G5.1": "/lab/rehearsals",
  "G5.2": "/society?tab=swimlane",
  "G5.3": "/lab/rehearsals",
});

// Split a Markdown table row on pipes outside inline backtick spans.
function splitMarkdownRow(line) {
  const trimmed = line.trim();
  if (!trimmed.startsWith("|") || !trimmed.endsWith("|")) return null;
  const inner = trimmed.slice(1, -1);
  const cells = [];
  let current = "";
  let inCode = false;
  for (let i = 0; i < inner.length; i += 1) {
    const ch = inner[i];
    if (ch === "`") {
      inCode = !inCode;
      current += ch;
    } else if (ch === "|" && !inCode) {
      cells.push(current.trim());
      current = "";
    } else {
      current += ch;
    }
  }
  cells.push(current.trim());
  return cells;
}

function isSeparatorRow(cells) {
  return cells.every((cell) => /^:?-{3,}:?$/u.test(cell));
}

function cleanMarkdown(text) {
  return String(text ?? "")
    .replace(/\[([^\]]+)\]\([^)]+\)/gu, "$1")
    .replace(/\*\*([^*]+)\*\*/gu, "$1")
    .replace(/\*([^*]+)\*/gu, "$1")
    .replace(/`([^`]+)`/gu, "$1")
    .replace(/\s+/gu, " ")
    .trim();
}

function extractSection(markdown, headingPrefix) {
  const lines = markdown.split(/\r?\n/u);
  const start = lines.findIndex((line) => line.startsWith(headingPrefix));
  if (start < 0) {
    throw new Error(`${SCORECARD_SOURCE_PATH}: missing required section "${headingPrefix}"`);
  }
  const heading = lines[start];
  const body = [];
  for (let i = start + 1; i < lines.length; i += 1) {
    if (lines[i].startsWith("## ")) break;
    body.push(lines[i]);
  }
  return { heading, lines: body };
}

function parseTableRows(sectionLines) {
  const rows = [];
  let sawHeader = false;
  let sawSeparator = false;
  for (const line of sectionLines) {
    const cells = splitMarkdownRow(line);
    if (!cells) {
      if (sawSeparator) break;
      continue;
    }
    if (!sawHeader) {
      sawHeader = true;
      continue;
    }
    if (!sawSeparator && isSeparatorRow(cells)) {
      sawSeparator = true;
      continue;
    }
    if (sawSeparator) rows.push(cells);
  }
  return rows;
}

function parseScoreCell(cell) {
  const plain = cleanMarkdown(cell);
  const match = plain.match(/[+-]?\d+(?:\.\d+)?/u);
  if (!match) {
    throw new Error(`${SCORECARD_SOURCE_PATH}: invalid score cell "${cell}"`);
  }
  const score = Number(match[0]);
  const rehearsal = /\(R\)/u.test(plain);
  const structural = /\bstructural\b/iu.test(plain);
  const evidenceKind = score === 0 ? "untested" : (structural ? "structural" : "behavioral");
  return { score, rehearsal, evidenceKind };
}

export function parseGoalTreeScorecardMarkdown(markdown) {
  const frontMatter = parseDocumentFrontMatter(markdown);
  const asOf = frontMatter["last-reviewed"] ?? null;
  if (!asOf || !/^\d{4}-\d{2}-\d{2}$/u.test(asOf)) {
    throw new Error(`${SCORECARD_SOURCE_PATH}: front matter must define YYYY-MM-DD last-reviewed`);
  }

  const rollupSection = extractSection(markdown, "## Pillar Roll-Up");
  const shaMatch = rollupSection.heading.match(/staging\s+`?([0-9a-f]{7,40})`?/iu);
  const gitSha = shaMatch ? shaMatch[1] : null;
  const rollupRows = parseTableRows(rollupSection.lines);
  const pillars = [];
  let northStarReadout = null;
  for (const cells of rollupRows) {
    if (cells.length < 7) continue;
    const id = cleanMarkdown(cells[0]);
    const name = cleanMarkdown(cells[1]);
    if (id === "G0") {
      northStarReadout = cleanMarkdown(cells[6]);
      continue;
    }
    if (!/^G[1-9]\d*$/u.test(id)) continue;
    pillars.push({
      id,
      name,
      short: PILLAR_SHORT_NAMES[id] ?? name,
      readout: cleanMarkdown(cells[6]),
    });
  }
  if (pillars.length === 0) {
    throw new Error(`${SCORECARD_SOURCE_PATH}: Pillar Roll-Up table produced no pillars`);
  }

  const activeSection = extractSection(markdown, "## Active Push Validation Targets");
  const activeById = new Map();
  for (const cells of parseTableRows(activeSection.lines)) {
    if (cells.length < 5) continue;
    const id = cleanMarkdown(cells[0]);
    if (!/^G\d+\.\d+$/u.test(id)) continue;
    const validationCheck = cleanMarkdown(cells[3]);
    const falsificationTrigger = cleanMarkdown(cells[4]);
    activeById.set(id, {
      activePush: true,
      validationCheck,
      falsificationTrigger,
      falsified: /\bFALSIFIED\b/u.test(validationCheck),
    });
  }

  const leafSection = extractSection(markdown, "## Leaf Acceptance Table");
  const leaves = [];
  for (const cells of parseTableRows(leafSection.lines)) {
    if (cells.length < 7) continue;
    const id = cleanMarkdown(cells[0]);
    if (!/^G\d+\.\d+$/u.test(id)) continue;
    const parent = cleanMarkdown(cells[1]);
    const name = cleanMarkdown(cells[2]);
    const observed = cleanMarkdown(cells[3]);
    const formula = cleanMarkdown(cells[4]);
    const { score, rehearsal, evidenceKind } = parseScoreCell(cells[5]);
    const gap = cleanMarkdown(cells[6]);
    const active = activeById.get(id) ?? null;
    leaves.push({
      id,
      parent,
      name,
      score,
      evidenceKind,
      rehearsal,
      activePush: active !== null,
      ...(active?.falsified ? { falsified: true } : {}),
      observed,
      formula,
      ...(active ? {
        validationCheck: active.validationCheck,
        falsificationTrigger: active.falsificationTrigger,
      } : {}),
      gap,
      deepLink: LEAF_DEEP_LINKS[id] ?? `/goals?pillar=${parent}`,
    });
  }
  if (leaves.length === 0) {
    throw new Error(`${SCORECARD_SOURCE_PATH}: Leaf Acceptance Table produced no leaves`);
  }

  const headingLabel = cleanMarkdown(rollupSection.heading.replace(/^##\s*/u, ""));
  const note = northStarReadout
    ? `${headingLabel} (from ${SCORECARD_SOURCE_PATH}). ${northStarReadout}`
    : `${headingLabel} (from ${SCORECARD_SOURCE_PATH}).`;

  return {
    contract: "fibre-goal-scorecard-v0.1",
    generatedFrom: SCORECARD_SOURCE_PATH,
    asOf,
    source: "baseline",
    environment: "staging",
    gitSha,
    rehearsal: false,
    note,
    pillars,
    leaves,
  };
}

export function renderGoalScorecardJson(scorecard) {
  return `${JSON.stringify(scorecard, null, 2)}\n`;
}

export function renderGoalScorecardAdminModule(scorecard) {
  const pillars = scorecard.pillars.map((pillar) => `  Object.freeze(${JSON.stringify({
    id: pillar.id,
    name: pillar.name,
    short: pillar.short,
  })}),`);
  const leaves = scorecard.leaves.map((leaf) => `    Object.freeze(${JSON.stringify(leaf)}),`);
  return [
    `// Generated by tools/repository/sync-goal-scorecard.mjs from ${SCORECARD_SOURCE_PATH}.`,
    "// Do not edit by hand; update docs/validation/goal-tree-scorecard.md and run npm run scorecard:sync.",
    "",
    "export const PILLAR_META = Object.freeze([",
    ...pillars,
    "]);",
    "",
    "export const BASELINE_GOAL_SCORECARD = Object.freeze({",
    `  contract: ${JSON.stringify(scorecard.contract)},`,
    `  generatedFrom: ${JSON.stringify(scorecard.generatedFrom)},`,
    `  asOf: ${JSON.stringify(scorecard.asOf)},`,
    `  source: ${JSON.stringify(scorecard.source)},`,
    `  environment: ${JSON.stringify(scorecard.environment)},`,
    `  gitSha: ${JSON.stringify(scorecard.gitSha)},`,
    `  rehearsal: ${JSON.stringify(scorecard.rehearsal)},`,
    `  note: ${JSON.stringify(scorecard.note)},`,
    "  leaves: Object.freeze([",
    ...leaves,
    "  ]),",
    "});",
    "",
  ].join("\n");
}

export function expectedGoalScorecardProjections(rootDir = ROOT) {
  const markdown = readFileSync(join(rootDir, SCORECARD_SOURCE_PATH), "utf8");
  const parsed = parseGoalTreeScorecardMarkdown(markdown);
  const targets = [
    [SCORECARD_JSON_PATH, renderGoalScorecardJson(parsed)],
    [SCORECARD_ADMIN_MODULE_PATH, renderGoalScorecardAdminModule(parsed)],
  ];
  return targets.map(([relPath, expected]) => {
    const absPath = join(rootDir, relPath);
    let actual = null;
    try {
      actual = readFileSync(absPath, "utf8");
    } catch {
      actual = null;
    }
    return { path: relPath, absPath, actual, expected };
  });
}

function main() {
  const checkOnly = process.argv.includes("--check");
  const projections = expectedGoalScorecardProjections(ROOT);
  let stale = 0;
  for (const item of projections) {
    if (item.actual === item.expected) continue;
    stale += 1;
    if (checkOnly) {
      console.error(`Stale generated goal scorecard: ${item.path}`);
    } else {
      mkdirSync(dirname(item.absPath), { recursive: true });
      writeFileSync(item.absPath, item.expected);
      console.log(`Updated ${relative(ROOT, item.absPath)}.`);
    }
  }
  if (stale === 0) {
    console.log(`Generated goal scorecard projections are current (${projections.length} files).`);
  } else if (checkOnly) {
    console.error("Run npm run scorecard:sync and commit the generated scorecard files.");
    process.exit(1);
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main();
}
