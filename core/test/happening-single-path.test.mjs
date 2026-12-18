import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { HAPPENING_WORDS } from "../src/happening.mjs";
import { URGE_FAMILIES } from "../src/inherited-urges.mjs";

// One Body path (ADR-0052 §2): only core/src/happening.mjs maps what happened
// to an urge family or a size. Today's per-feeder tables are the legacy this
// guard lists; P3 rewrites their feeders on happening.mjs and empties LEGACY.
const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const WORDS = HAPPENING_WORDS.join("|");
const FAMILIES = URGE_FAMILIES.map((family) => family.family).join("|");
const MAPS_WORD = new RegExp(`\\b(${WORDS})\\s*:\\s*(?:Object\\.freeze\\()?\\[\\s*"(${FAMILIES})"\\s*,\\s*-?[0-9.]`, "u");
const TABLE = /\b(?:export\s+)?const\s+(HAPPENED|LIFT|BEARS_ON|VALUED_BY|PUBLIC_ACTS|SEVERITY|SPECIES_WEIGHTS|SAFE_ACTS|STRUCK_TONE|FELT_WITH|STING|MEMORY_JOY)\s*=/u;
const LEGACY = new Map([
  ["services/world-kernel/src/vicarious.mjs", ["HAPPENED"]],
  ["services/world-kernel/src/social-body.mjs", ["LIFT", "BEARS_ON", "VALUED_BY", "PUBLIC_ACTS", "SEVERITY", "SPECIES_WEIGHTS", "SAFE_ACTS", "FELT_WITH"]],
  ["services/world-kernel/src/encounters.mjs", ["STRUCK_TONE"]],
  ["services/world-kernel/src/lived-now-regulation.mjs", ["STING", "MEMORY_JOY"]],
]);

function sources(directory) {
  return readdirSync(directory).flatMap((name) => {
    const path = join(directory, name);
    if (["node_modules", "test", "tests", ".git", ".fibre", "dist", "generated"].includes(name)) return [];
    return statSync(path).isDirectory() ? sources(path) : /\.(mjs|js)$/u.test(name) && !/\.test\.(mjs|js)$/u.test(name) ? [path] : [];
  });
}

test("only core's happening.mjs maps what happened to a family or a size, beside the listed legacy tables", () => {
  const strays = [];
  for (const top of ["core", "services", "infra", "apps", "integrations"]) {
    for (const path of sources(join(ROOT, top))) {
      const file = relative(ROOT, path);
      if (file === "core/src/happening.mjs") continue;
      readFileSync(path, "utf8").split("\n").forEach((line, index) => {
        const table = line.match(TABLE)?.[1];
        if (table && !(LEGACY.get(file) ?? []).includes(table)) strays.push(`${file}:${index + 1} ${table}`);
        if (MAPS_WORD.test(line) && !(LEGACY.get(file) ?? []).includes("HAPPENED")) strays.push(`${file}:${index + 1} maps a happening`);
      });
    }
  }
  assert.deepEqual(strays, [], "a happening is mapped to the Body outside core/src/happening.mjs: a parallel feeling path");
});
