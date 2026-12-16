import { execFile,execFileSync } from "node:child_process";
import { existsSync, lstatSync, readFileSync, readdirSync, realpathSync, statSync } from "node:fs";
import { join } from "node:path";
import {
  expectedContextPacks,
  loadContextManifest,
  validateContextManifest,
} from "./context-pack-lib.mjs";
import { validateDocumentIntegrity } from "./document-integrity.mjs";
import { expectedMarkdownIncludeProjections } from "./markdown-includes-lib.mjs";
import { expectedGoalScorecardProjections } from "./sync-goal-scorecard.mjs";
import { validateProductionPersistencePolicy } from "./production-persistence-policy.mjs";
import { trackedSymlinkPaths, validateTrackedSymlinks } from "./repository-links.mjs";
import { RUNTIME_NAME_DEBT_PATHS, validateRuntimeNames } from "./runtime-name-policy.mjs";

const required = [
  "README.md", "AGENTS.md", "CLAUDE.md",
  "docs/ai-context-manifest.json",
  "docs/foundations/constitution.md", "docs/foundations/invariants.md",
  "docs/state/current-state.md", "docs/architecture/thread-lifecycle.md",
  "schemas/thread.schema.json",
];
const requireGenerated = process.argv.includes("--generated");
let failed = false;

function report(message) {
  console.error(message);
  failed = true;
}

for (const file of required) {
  if (!existsSync(file)) report(`Missing required file: ${file}`);
}

const gitignoreLines = new Set(
  readFileSync(".gitignore", "utf8")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean),
);
if (!gitignoreLines.has(".fibre/")) {
  report(".gitignore must exclude .fibre/ so live world state cannot enter Git");
}
try {
  const trackedWorldState = execFileSync("git", ["ls-files", "--", ".fibre"], {
    encoding: "utf8",
  }).trim();
  if (trackedWorldState !== "") {
    report(`Live world-state paths are tracked under .fibre/: ${trackedWorldState}`);
  }
} catch (error) {
  report(`Unable to verify tracked .fibre/ paths: ${error.message}`);
}

try {
  const indexText = execFileSync("git", ["ls-files", "-s"], { encoding: "utf8" });
  const symlinks = trackedSymlinkPaths(indexText);
  for (const error of validateTrackedSymlinks(symlinks, { lstat: lstatSync, realpath: realpathSync })) {
    report(error);
  }
} catch (error) {
  report(`Unable to verify tracked symlink integrity: ${error.message}`);
}

try {
  for (const error of validateDocumentIntegrity()) report(error);
} catch (error) {
  report(`Unable to verify document integrity: ${error.message}`);
}

try {
  for (const error of validateProductionPersistencePolicy()) report(error);
} catch (error) {
  report(`Unable to verify production persistence policy: ${error.message}`);
}

function walk(dir) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? walk(path) : [path];
  });
}

const serviceFiles = walk("services").map((path) => path.replaceAll("\\", "/"));
for (const error of validateRuntimeNames(serviceFiles)) report(error);

if (!existsSync("services/runtime-name-debt.md")) {
  report("Missing services/runtime-name-debt.md runtime naming debt register");
} else {
  const runtimeNameDebtText = readFileSync("services/runtime-name-debt.md", "utf8");
  for (const path of RUNTIME_NAME_DEBT_PATHS) {
    if (!runtimeNameDebtText.includes(`\`${path.replace(/^services\//u, "")}\``)) {
      report(`Runtime naming debt is not justified in services/runtime-name-debt.md: ${path}`);
    }
  }
}

for (const file of walk("docs")) {
  if (!file.endsWith(".md")) continue;
  const text = readFileSync(file, "utf8");
  if (/\bICAN\b/.test(text) && !file.includes("history")) {
    report(`Superseded term ICAN found in canonical docs: ${file}`);
  }
}

for (const file of walk("schemas")) {
  if (!file.endsWith(".json")) continue;
  try {
    JSON.parse(readFileSync(file, "utf8"));
  } catch (error) {
    report(`Invalid JSON ${file}: ${error.message}`);
  }
}

try {
  for (const [path, projection] of expectedMarkdownIncludeProjections()) {
    if (projection.actual !== projection.expected) {
      report(`Markdown include projection is stale: ${path}`);
    }
  }
} catch (error) {
  report(`Invalid Markdown include configuration: ${error.message}`);
}

try {
  for (const projection of expectedGoalScorecardProjections()) {
    if (projection.actual !== projection.expected) {
      report(`Goal scorecard projection is stale: ${projection.path} (run npm run scorecard:sync)`);
    }
  }
} catch (error) {
  report(`Invalid goal-tree scorecard markdown: ${error.message}`);
}

let manifest;
try {
  manifest = validateContextManifest(loadContextManifest());
} catch (error) {
  report(`Invalid AI context manifest: ${error.message}`);
}

if (manifest) {
  if (requireGenerated) {
    try {
      for (const [path, expected] of expectedContextPacks(manifest)) {
        if (!existsSync(path)) {
          report(`Missing generated context pack: ${path}`);
        } else if (readFileSync(path, "utf8") !== expected) {
          report(`Generated context pack is stale: ${path}`);
        }
      }
    } catch (error) {
      report(`Unable to validate generated context packs: ${error.message}`);
    }
  }
}

// Syntax-check tracked operator entrypoints, which are not imported by the test suite.
try {
  const operatorTools=execFileSync("git",["ls-files","-z","--","tools"],{
    encoding:"utf8",
  }).split("\0").filter(path=>path.endsWith(".mjs")
    &&!/\.(?:test|spec)\.mjs$/u.test(path)
    &&!/(?:^|\/)(?:test|tests|__tests__)\//u.test(path));
  let next=0;
  const broken=[];
  await Promise.all(Array.from({length:Math.min(4,operatorTools.length)},async()=>{
    while(next<operatorTools.length){
      const path=operatorTools[next++];
      const parses=await new Promise(resolve=>{
        execFile(process.execPath,["--check",path],error=>resolve(error===null));
      });
      if(!parses)broken.push(path);
    }
  }));
  for(const path of broken.sort())report(`operator tool does not parse: ${path}`);
}catch(error){
  report(`Unable to check operator tool syntax: ${error.message}`);
}

if (failed) process.exit(1);
console.log(`Repository validation passed${requireGenerated ? " with generated context packs" : ""}.`);
