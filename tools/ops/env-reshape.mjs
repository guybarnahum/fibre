// Role in Fibre: brings an operator's .env into the shape of .env.example
// (its sections, order and notes) while keeping every value the operator has.
// Values never leave the machine and are never printed: only key names are.
//
//   node tools/ops/env-reshape.mjs            writes .env.reshaped to compare
//   node tools/ops/env-reshape.mjs --write    backs up .env, then replaces it
//
// A key the template lists takes its place there, uncommented when .env sets it.
// A key the template lists that .env lacks keeps the template's line (unset, or
// commented when optional). A key .env sets that the template does not list is
// kept, at the end, under its own heading: nothing is dropped.
import { chmod, copyFile, readFile, stat, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

const ACTIVE = /^\s*([A-Z][A-Z0-9_]*)\s*=(.*)$/u;
const COMMENTED = /^\s*#\s?([A-Z][A-Z0-9_]*)=(.*)$/u;

// The operator's settings, as written (the last of a repeated key wins, as Node's
// --env-file does); only active lines count.
export function settingsOf(text) {
  const values = new Map();
  for (const line of String(text).split(/\r?\n/u)) {
    const match = ACTIVE.exec(line);
    if (match) values.set(match[1], match[2].trim());
  }
  return values;
}

const placeholder = (value) => /^<.*>$/u.test(value.trim());

export function reshape({ template, current }) {
  const values = settingsOf(current);
  const listed = new Set(), filled = [], unset = [];
  const lines = String(template).split(/\r?\n/u).map((line) => {
    const active = ACTIVE.exec(line), commented = active ? null : COMMENTED.exec(line);
    const key = active?.[1] ?? commented?.[1];
    if (!key) return line;
    listed.add(key);
    if (values.has(key)) { filled.push(key); return `${key}=${values.get(key)}`; }
    if (active && placeholder(active[2])) unset.push(key);
    return line;
  });
  const kept = [...values.keys()].filter((key) => !listed.has(key));
  while (lines.length > 0 && lines.at(-1) === "") lines.pop();
  if (kept.length > 0) {
    lines.push("", "", "# ═════════════════════════════════════════════════════════════════════════════",
      "#  Kept from the previous .env: not in .env.example",
      "# ═════════════════════════════════════════════════════════════════════════════",
      "#  Fibre's template does not list these. Keep, document in .env.example, or remove.",
      "", ...kept.map((key) => `${key}=${values.get(key)}`));
  }
  return Object.freeze({ text: `${lines.join("\n")}\n`, filled: Object.freeze(filled), unset: Object.freeze(unset), kept: Object.freeze(kept) });
}

async function main(argv) {
  const arg = (name, fallback) => { const i = argv.indexOf(name); return i < 0 ? fallback : argv[i + 1]; };
  const root = resolve(new URL("../..", import.meta.url).pathname);
  const envPath = resolve(root, arg("--env", ".env")), templatePath = resolve(root, arg("--template", ".env.example"));
  const [template, current] = await Promise.all([readFile(templatePath, "utf8"), readFile(envPath, "utf8")]);
  const result = reshape({ template, current });
  const check = settingsOf(result.text);
  for (const [key, value] of settingsOf(current)) {
    if (check.get(key) !== value) throw new Error(`reshape would change ${key}; nothing written`);
  }
  const write = argv.includes("--write");
  const out = write ? envPath : `${envPath}.reshaped`;
  if (write) {
    const backup = `${envPath}.backup-${new Date().toISOString().replace(/[:.]/gu, "-")}`;
    await copyFile(envPath, backup);
    console.log(`backup   ${backup}`);
  }
  const mode = (await stat(envPath)).mode & 0o777;
  await writeFile(out, result.text, { mode });
  await chmod(out, mode);
  console.log(`written  ${out}`);
  console.log(`set      ${result.filled.length}: ${result.filled.join(" ") || "–"}`);
  console.log(`unset    ${result.unset.length}: ${result.unset.join(" ") || "–"}  (required by the template; still <placeholder>)`);
  console.log(`kept     ${result.kept.length}: ${result.kept.join(" ") || "–"}  (not in .env.example; kept at the end)`);
  if (!write) console.log(`compare, then: node tools/ops/env-reshape.mjs --write`);
}

if (process.argv[1] && import.meta.url === new URL(`file://${resolve(process.argv[1])}`).href) {
  main(process.argv.slice(2)).catch((error) => { console.error(error.message); process.exitCode = 1; });
}
