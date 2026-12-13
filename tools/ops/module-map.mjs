// Role in Fibre: Repository module role & quality census generator.
// Scans every active runtime module under core/, services/, infra/, and
// integrations/, classifies it along Fibre's organism chain (World -> Body ->
// Encounters -> Memory -> Agency -> Presentation -> Infra), reports line counts,
// Role-in-Fibre header coverage, and flags monoliths or missing headers.
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOTS = ["core/src", "services", "infra", "integrations"];

function walk(dir, out = []) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (["test", "tests", "node_modules", "generated", "public"].includes(entry.name)) continue;
      walk(full, out);
    } else if (entry.isFile() && /\.(mjs|ts)$/.test(entry.name) && !entry.name.endsWith(".test.mjs")) {
      out.push(full);
    }
  }
  return out;
}

function classifyRole(filePath) {
  const base = path.basename(filePath);
  if (filePath.startsWith("core/src/")) return "1. Body, Genome & Species Core";
  if (filePath.startsWith("infra/")) return "7. Infrastructure & Deployments";
  if (filePath.startsWith("integrations/")) return "8. External Integrations & Library";
  if (filePath.startsWith("services/birth-center/") || filePath.startsWith("services/population-lab/")) {
    return "5. Birth, Lineage & Genesis";
  }
  if (filePath.startsWith("services/fibre-identity-authority/")) return "5. Birth, Lineage & Genesis";
  if (
    filePath.startsWith("services/work-market/")
    || filePath.startsWith("services/banking/")
    || filePath.startsWith("services/payments/")
  ) {
    return "4. Memory, Development & Work";
  }
  if (filePath.startsWith("services/thread-presentation/") || filePath.startsWith("services/asset-generator/")) {
    return "6. Presentation, Media & Public Seam";
  }
  if (/(regulation|interocept|social-body|body-level|vicarious|salience|perceived-regard|symbolic-genome|genome-expression)/.test(base)) {
    return "1. Body, Genome & Species Core";
  }
  if (/(lived-now|world-occurrence|world-environment|world-arrival|world-social|world-reconciliation|world-place|live-world|place|appointment|thread-life-rest)/.test(base)) {
    return "2. World, Places & Lived Time";
  }
  if (/(encounter|glance|reading|book|library|disclosure|relationship|spoken-name|visitor|meeting|commons|contact)/.test(base)) {
    return "3. Encounters, Social & Cultural Life";
  }
  if (/(consolidation|memory|semantic-state|journal|interest|livelihood|knowledge|engagement|repeated-ground|exchange-meaning|inside-fibre-work|credit)/.test(base)) {
    return "4. Memory, Development & Work";
  }
  if (/(interior-cognition|cognition-prompts|lived-plan)/.test(base)) {
    return "3. Encounters, Social & Cultural Life";
  }
  if (/(genesis|identity|embodiment|civil-registry|situated|appearance|portrait|visual-age)/.test(base)) {
    return "5. Birth, Lineage & Genesis";
  }
  if (/(presentation|thread-directory|activity)/.test(base)) {
    return "6. Presentation, Media & Public Seam";
  }
  return "7. Infrastructure & Deployments";
}

function extractSummary(text) {
  const lines = text.split("\n");
  const commentLines = [];
  for (const line of lines) {
    const trimmed = line.trim();
    if (trimmed === "") {
      if (commentLines.length > 0) break;
      continue;
    }
    if (trimmed.startsWith("//")) {
      const stripped = trimmed.replace(/^\/\/\s*/, "");
      if (/^@ts-(?:check|nocheck)\b/.test(stripped)) continue;
      commentLines.push(stripped);
      if (commentLines.length >= 2) break;
    } else {
      break;
    }
  }
  return commentLines.length > 0 ? commentLines.join(" ").replace(/^Role in Fibre:\s*/i, "") : null;
}

export function buildModuleCensus(rootDir = process.cwd()) {
  const files = [];
  for (const rel of ROOTS) {
    walk(path.join(rootDir, rel), files);
  }
  const modules = files.sort().map((absPath) => {
    const rel = path.relative(rootDir, absPath).replaceAll("\\", "/");
    const txt = readFileSync(absPath, "utf8");
    const lines = txt.split("\n").length;
    const summary = extractSummary(txt);
    const flags = [];
    if (lines >= 800) flags.push("MONOLITH");
    else if (lines >= 500) flags.push("LARGE");
    if (!summary) flags.push("NO_HEADER");
    return {
      path: rel,
      stage: classifyRole(rel),
      lines,
      hasHeader: Boolean(summary),
      summary,
      flags,
    };
  });

  const byStage = new Map();
  for (const mod of modules) {
    if (!byStage.has(mod.stage)) byStage.set(mod.stage, []);
    byStage.get(mod.stage).push(mod);
  }
  return {
    totalFiles: modules.length,
    totalLines: modules.reduce((s, m) => s + m.lines, 0),
    withHeaders: modules.filter((m) => m.hasHeader).length,
    monoliths: modules.filter((m) => m.flags.includes("MONOLITH")),
    stages: [...byStage.entries()].sort(([a], [b]) => a.localeCompare(b)),
    modules,
  };
}

function renderMarkdown(census) {
  const pct = ((census.withHeaders / Math.max(1, census.totalFiles)) * 100).toFixed(1);
  const out = [
    "---",
    "id: architecture-module-map",
    "status: accepted",
    "last-reviewed: 2026-12-12",
    "canonical: true",
    "---",
    "",
    "# Fibre Runtime Module Map",
    "",
    "Generated by `npm run ops:module-map -- --write`. Maps every active runtime module to its place in Fibre's organism loop (`World -> Body + Genome -> Encounters & Agency -> Memory & Work -> Presentation -> Infra`) and tracks module size and `// Role in Fibre:` header coverage.",
    "",
    `- **Active runtime modules:** ${census.totalFiles} files (${census.totalLines.toLocaleString("en-US")} lines)`,
    `- **Header-comment coverage:** ${census.withHeaders}/${census.totalFiles} (${pct}%)`,
    `- **Large modules (>= 800 lines):** ${census.monoliths.length}`,
    "",
    "## Summary by Organism Layer",
    "",
    "| Layer | Files | Lines | With Header | Largest Module |",
    "|---|---:|---:|---:|---|",
  ];

  for (const [stage, mods] of census.stages) {
    const lines = mods.reduce((s, m) => s + m.lines, 0);
    const headers = mods.filter((m) => m.hasHeader).length;
    const largest = [...mods].sort((a, b) => b.lines - a.lines)[0];
    out.push(`| ${stage} | ${mods.length} | ${lines.toLocaleString("en-US")} | ${headers}/${mods.length} | \`${path.basename(largest.path)}\` (${largest.lines}) |`);
  }

  out.push("", "## Largest Surviving Modules (>= 800 lines)", "", "| Module | Layer | Lines | Header |", "|---|---|---:|---|");
  for (const mod of [...census.monoliths].sort((a, b) => b.lines - a.lines)) {
    out.push(`| \`${mod.path}\` | ${mod.stage} | ${mod.lines} | ${mod.hasHeader ? "yes" : "missing"} |`);
  }

  for (const [stage, mods] of census.stages) {
    out.push("", `## ${stage}`, "", "| Module | Lines | Role / Header |", "|---|---:|---|");
    for (const mod of [...mods].sort((a, b) => b.lines - a.lines)) {
      const role = mod.summary ? mod.summary.replaceAll("|", "\\|").slice(0, 140) : "*needs `// Role in Fibre:` header*";
      out.push(`| \`${mod.path}\` | ${mod.lines} | ${role} |`);
    }
  }
  return `${out.join("\n")}\n`;
}

function main() {
  const write = process.argv.includes("--write");
  const check = process.argv.includes("--check");
  const census = buildModuleCensus(process.cwd());
  const target = path.resolve(process.cwd(), "docs/architecture/module-map.md");
  const rendered = renderMarkdown(census);
  if (write) {
    writeFileSync(target, rendered);
    console.log(`Wrote ${path.relative(process.cwd(), target)} (${census.totalFiles} files, ${census.totalLines} lines, ${census.withHeaders} with headers)`);
    return;
  }
  if (check) {
    const missingHeaders = census.modules.filter((m) => !m.hasHeader).map((m) => m.path);
    const errors = [];
    if (missingHeaders.length > 0) {
      errors.push(`Active runtime modules missing // Role in Fibre: header (${missingHeaders.length}):\n  ${missingHeaders.join("\n  ")}`);
    }
    const existing = readFileSync(target, "utf8");
    if (existing !== rendered) {
      errors.push("docs/architecture/module-map.md is out of date; run `npm run ops:module-map -- --write`");
    }
    if (errors.length > 0) {
      console.error(errors.join("\n"));
      process.exit(1);
    }
    console.log(`Module map is current (${census.totalFiles}/${census.totalFiles} headers, 100.0%).`);
    return;
  }
  const pct = ((census.withHeaders / Math.max(1, census.totalFiles)) * 100).toFixed(1);
  console.log(`FIBRE MODULE CENSUS · ${census.totalFiles} active runtime files · ${census.totalLines.toLocaleString("en-US")} lines · ${census.withHeaders} with headers (${pct}%) · ${census.monoliths.length} >= 800 lines`);
  for (const [stage, mods] of census.stages) {
    const lines = mods.reduce((s, m) => s + m.lines, 0);
    const headers = mods.filter((m) => m.hasHeader).length;
    console.log(`  ${stage.padEnd(40)} ${String(mods.length).padStart(3)} files  ${String(lines).padStart(6)} lines  headers ${headers}/${mods.length}`);
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main();
}
