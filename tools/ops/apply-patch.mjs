#!/usr/bin/env node
// Role in Fibre: apply one delivered patch to main as its own commit, the one
// way both tracks do it (Guy, Dec 25):
//   node tools/ops/apply-patch.mjs <name> [-m "subject"] [--no-push] [--check]
// <name> is a file in .fibre/patches (with or without .patch) or a path.
//
// It prints the patch's name clearly, refuses a patch already applied (its
// digest is in a commit trailer, or it reverses cleanly onto HEAD), sets
// anyone else's uncommitted work aside and restores it afterwards, brings
// main up to date, applies, validates the slice, and commits with the
// patch's own message and trailers, then pushes. If anything fails, the
// patch is taken back out and the other work restored.
//
// A patch carries its message in lines before the diff, which `git apply`
// ignores:
//   Fibre-Patch-Message: <subject>
//   Fibre-Patch-Message: <more lines of the body, optional>
//   Fibre-Patch-Trailer: Co-Authored-By: …
import { createHash } from "node:crypto";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createProgress } from "../shared/progress.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const USAGE = "usage: node tools/ops/apply-patch.mjs <name> [-m \"subject\"] [--no-push] [--check]";

export function options(argv) {
  const o = { name: null, message: null, push: true, check: false };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === "-m" || a === "--message") o.message = argv[++i] ?? null;
    else if (a === "--no-push") o.push = false;
    else if (a === "--check") o.check = true;
    else if (a.startsWith("-")) throw new TypeError(`unknown option ${a}\n${USAGE}`);
    else if (o.name === null) o.name = a;
    else throw new TypeError(`one patch at a time\n${USAGE}`);
  }
  if (o.name === null) throw new TypeError(USAGE);
  return o;
}

// The patch file and the name it is known by.
export function patchFile(name, root = ROOT) {
  const direct = path.resolve(root, name);
  const file = existsSync(direct) && name.includes("/") ? direct
    : path.join(root, ".fibre/patches", name.endsWith(".patch") ? name : `${name}.patch`);
  return { file, name: path.basename(file).replace(/\.patch$/u, "") };
}

// The message and trailers a patch carries before its diff.
export function patchMessage(text) {
  const preamble = text.slice(0, Math.max(0, text.indexOf("diff --git")));
  const lines = (prefix) => preamble.split("\n").filter((line) => line.startsWith(prefix)).map((line) => line.slice(prefix.length).trim());
  return { message: lines("Fibre-Patch-Message:"), trailers: lines("Fibre-Patch-Trailer:") };
}

// The patch's identity: its diff alone, so a re-delivered copy with another
// message is still the same patch.
export const patchDigest = (text) => `sha256:${createHash("sha256").update(text.slice(Math.max(0, text.indexOf("diff --git")))).digest("hex").slice(0, 16)}`;

// The commit that already applied this patch, from `git log` trailers
// (each commit as "\x1e<hash>\t<message>").
export const LOG_FORMAT = "--format=%x1e%h%x09%B";
export function appliedIn(logText, digest) {
  const hit = logText.split("\x1e").find((commit) => commit.includes(`Fibre-Patch-Digest: ${digest}`));
  return hit === undefined ? null : hit.split("\t")[0].trim();
}

const git = (args, { quiet = false } = {}) => execFileSync("git", args, { cwd: ROOT, encoding: "utf8", stdio: quiet ? ["ignore", "pipe", "ignore"] : ["ignore", "pipe", "pipe"] });
const gitOk = (args) => spawnSync("git", args, { cwd: ROOT, stdio: "ignore" }).status === 0;

async function main() {
  const o = options(process.argv.slice(2));
  const { file, name } = patchFile(o.name);
  const bar = "═".repeat(Math.min(72, name.length + 20));
  console.log(`\n${bar}\n  PATCH: ${name}\n${bar}`);
  if (!existsSync(file)) throw new Error(`no patch at ${path.relative(ROOT, file)}`);
  const text = readFileSync(file, "utf8");
  const digest = patchDigest(text);
  const carried = patchMessage(text);
  const subject = o.message ?? carried.message[0] ?? null;
  console.log(`  file    ${path.relative(ROOT, file)}\n  digest  ${digest}\n  subject ${subject ?? "(none: pass -m)"}`);
  if (subject === null) throw new Error("the patch carries no Fibre-Patch-Message; pass -m \"subject\"");

  const earlier = appliedIn(git(["log", LOG_FORMAT, "-n", "400"]), digest);
  if (earlier !== null) throw new Error(`REJECTED: ${name} was already applied in ${earlier}`);
  if (gitOk(["apply", "--reverse", "--check", file])) throw new Error(`REJECTED: ${name} is already in the tree (it reverses cleanly)`);
  if (o.check) {
    const ok = gitOk(["apply", "--check", file]);
    console.log(ok ? "  check   applies cleanly to the working tree" : "  check   does NOT apply to the working tree");
    process.exitCode = ok ? 0 : 1;
    return;
  }

  const progress = createProgress();
  const dirty = git(["status", "--porcelain"]).trim() !== "";
  const stash = `apply-patch:${name}`;
  if (dirty) { git(["stash", "push", "--include-untracked", "-q", "-m", stash]); console.log(`  set aside other uncommitted work (stash "${stash}")`); }
  let applied = false;
  try {
    progress.update(`${name}: bringing main up to date`);
    git(["fetch", "-q"]);
    git(["merge", "--ff-only", "-q", "origin/main"]);
    if (!gitOk(["apply", "--check", "--index", file])) throw new Error(`${name} does not apply to origin/main`);
    git(["apply", "--index", file]);
    applied = true;
    progress.update(`${name}: validating the slice (log: .fibre/slice.log)`);
    const run = spawnSync("npm", ["run", "slice:validate"], { cwd: ROOT, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
    const log = `${run.stdout ?? ""}${run.stderr ?? ""}`;
    writeFileSync(path.join(ROOT, ".fibre/slice.log"), log);
    progress.done?.();
    console.log(log.trim().split("\n").slice(-3).map((line) => `  ${line}`).join("\n"));
    if (run.status !== 0) throw new Error(`${name} failed slice:validate (see .fibre/slice.log)`);
    const body = [...carried.message.slice(o.message === null ? 1 : 0)].join("\n");
    const message = [subject, ...(body ? ["", body] : []), "", `Fibre-Patch: ${name}`, `Fibre-Patch-Digest: ${digest}`, ...carried.trailers].join("\n");
    git(["commit", "-q", "-m", message]);
    if (o.push) git(["push", "-q"]);
    console.log(`  APPLIED ${name}: ${git(["log", "--oneline", "-1"]).trim()}${o.push ? " (pushed)" : " (not pushed)"}`);
  } catch (error) {
    if (applied) git(["reset", "-q", "--hard", "HEAD"]);
    console.log(`  NOT APPLIED ${name}: ${error.message}`);
    process.exitCode = 1;
  } finally {
    if (dirty) {
      if (gitOk(["stash", "pop", "-q"])) console.log("  restored the other uncommitted work");
      else console.log(`  could NOT restore the other work: run "git stash list" and pop "${stash}" by hand`);
    }
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((error) => { console.log(`  ${error.message}`); process.exitCode = 1; });
}
