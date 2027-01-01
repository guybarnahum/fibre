// Role in Fibre: Fast, cheap pre-flight probe for the agreed -> kept
// appointment link before running a full multi-day world:fast-forward.
//
// Copies an existing rehearsal (--run, preserving warm pairs) or genesis lab
// (--lab), seeds one thread_appointments row for two Threads at a public place
// both know starting ~4 h ahead (at an open daytime hour), runs ~8 h of real
// world:fast-forward with just those two Threads on terra (~$0.40-$0.50), and
// reports counts and times only (no Thread words):
//   - whether the appointment entered both personal Flight Plans as a stop;
//   - whether each Thread arrived at the venue and when;
//   - whether both were co-present there (overlap minutes + shared stories);
//   - the settled thread_appointment_outcomes row.
//
//   node --env-file-if-exists=.env tools/model/appointment-kept-probe.mjs [--run <ff-dir> | --lab <lab-dir>] [--pair Name1,Name2] [--ahead-hours 4] [--hours 8] [--model openai:gpt-5.6-terra] [--max-cost 0.80] [--dry-seed]
import { spawn } from "node:child_process";
import { copyFile, mkdir, readdir, readFile, stat, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath, pathToFileURL } from "node:url";

import { civilMomentText } from "#core/src/civil-time.mjs";
import { APPOINTMENT_EARLY_MS, APPOINTMENT_LATE_MS, qualifiedPlaceName } from "#services/world-kernel/src/appointments.mjs";
import { openLivedExperienceInspectionStore, openLivedExperienceStore } from "#services/world-kernel/src/lived-experience-store.mjs";
import { openLivedNowInspectionStore, openLivedNowStore } from "#services/world-kernel/src/lived-now-store.mjs";
import { openWorldStore } from "#services/world-kernel/src/persistence.mjs";
import { openSituatedLifeStore } from "#services/world-kernel/src/situated-life-store.mjs";
import { establishReGenesisStartingSituation } from "#services/world-kernel/src/childhood-places.mjs";
import { installWorldSchemas } from "#services/world-kernel/src/world-schema-installation.mjs";
import { readWorldSchemaDigest } from "../deployment/world-schema-digest.mjs";
import { localWorldStateStorage } from "../shared/local-world-state.mjs";
import { createProgress } from "../shared/progress.mjs";
import { measureMomentsAndM1 } from "../validation/social-moments-metrics.mjs";
import { ensureCohortNeighbourhoodPlaces } from "../world/load-neighbourhood-places.mjs";
import { ensureCohortHouseholdWorldPeople } from "../world/load-world-people.mjs";
import { ensureLabCohortStartingSituations, resolveFastForwardSource } from "../world/world-fast-forward.mjs";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const HOUR_MS = 3_600_000;
const MINUTE_MS = 60_000;

function parseArgs(argv) {
  const o = {
    run: null,
    lab: null,
    pair: null,
    aheadHours: 4,
    hours: 8,
    model: "openai:gpt-5.6-terra",
    maxCost: null,
    drySeed: false,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const raw = argv[i];
    if (raw === "--dry-seed") { o.drySeed = true; continue; }
    const [name, inline] = raw.split(/=(.*)/su, 2);
    const value = inline ?? argv[++i];
    if (name === "--run") o.run = value;
    else if (name === "--lab") o.lab = value;
    else if (name === "--pair") o.pair = String(value).split(",").map((s) => s.trim()).filter(Boolean);
    else if (name === "--ahead-hours") o.aheadHours = Number(value);
    else if (name === "--hours") o.hours = Number(value);
    else if (name === "--model") o.model = value;
    else if (name === "--max-cost") o.maxCost = Number(value);
    else throw new TypeError(`unknown argument: ${raw}`);
  }
  return o;
}

export function probeCostRatePerHour(model = "") {
  const lower = String(model).toLowerCase();
  if (lower.includes("luna")) return 0.02;
  if (lower.includes("terra")) return 0.05;
  return 0.12;
}

// Scale the default spending cap with probe duration and model (~$0.12/h on
// sol, ~$0.05/h on terra, floor $0.80), and warn when an explicit --max-cost
// is below the expected spend for the required horizon.
export function resolveProbeMaxCost({ model = "openai:gpt-5.6-terra", neededHours = 8, explicitMaxCost = null } = {}) {
  const rate = probeCostRatePerHour(model);
  const expectedCost = Math.ceil(Math.max(1, Number(neededHours) || 1) * rate * 10) / 10;
  if (explicitMaxCost === null || explicitMaxCost === undefined) {
    return {
      maxCost: Math.max(0.8, expectedCost),
      expectedCost,
      rate,
      warning: null,
    };
  }
  const cap = Number(explicitMaxCost);
  const warning = cap < expectedCost
    ? `Warning: --max-cost $${cap.toFixed(2)} may stop early for ${neededHours}h on ${model} (~$${expectedCost.toFixed(2)} expected at $${rate.toFixed(2)}/h).`
    : null;
  return { maxCost: cap, expectedCost, rate, warning };
}

// Pick an appointment start at least `aheadHours` after `startIso`, shifted
// into daytime waking/open hours (at least 09:30 local in the venue's timezone
// when the run starts before dawn, such as 03:00 Addis).
export function chooseAppointmentStart({ startIso, aheadHours = 4, timeZone = "Africa/Addis_Ababa" }) {
  const startMs = Date.parse(startIso);
  let targetMs = Math.ceil((startMs + aheadHours * HOUR_MS) / HOUR_MS) * HOUR_MS;
  for (let step = 0; step < 12; step += 1) {
    const local = civilMomentText(new Date(targetMs).toISOString(), timeZone);
    const m = /\b(\d{2}):(\d{2})\b/u.exec(local);
    const hour = m ? Number(m[1]) : 10;
    if (hour >= 9 && hour <= 18) break;
    targetMs += HOUR_MS;
  }
  return new Date(targetMs).toISOString();
}

// Pick two living Threads (warmest pair when warmth history exists, or explicit
// --pair) and a public venue both know (preferring city venues with daytime hours).
export function selectPairAndSharedVenue({ sqlitePath, from, to, pairNames = null }) {
  const db = new DatabaseSync(sqlitePath, { readOnly: true });
  const storage = { ...localWorldStateStorage(sqlitePath, { driverId: "sqlite-appt-probe-select" }), schemaReady: true };
  const lived = openLivedNowInspectionStore(storage);
  const experience = openLivedExperienceInspectionStore(storage);
  try {
    const living = db.prepare(`
      SELECT f.thread_id, t.state_json FROM current_situation_frontier f
      JOIN threads t ON t.thread_id = f.thread_id
      WHERE f.thread_id NOT IN (SELECT thread_id FROM thread_life_rest)
      ORDER BY f.thread_id
    `).all().map((row) => ({
      threadId: row.thread_id,
      name: JSON.parse(row.state_json).identity?.name ?? row.thread_id,
    }));
    if (living.length < 2) throw new Error("need at least 2 living Threads");

    const knownByThread = new Map(
      living.map((t) => [t.threadId, lived.listKnownPublicPlaces(t.threadId, { limit: 64 }).filter((p) => p?.physicalVenue?.ref)]),
    );
    const sharedVenueFor = (aId, bId) => {
      const bRefs = new Set((knownByThread.get(bId) ?? []).map((p) => p.ref));
      const shared = (knownByThread.get(aId) ?? []).filter((p) => bRefs.has(p.ref));
      if (shared.length === 0) return null;
      // Prefer city-level open venues (e.g. Abrehot Library, Tomoca Coffee) over generic spots.
      shared.sort((x, y) => {
        const xCity = x.mapPrecision === "neighbourhood" ? 1 : 0;
        const yCity = y.mapPrecision === "neighbourhood" ? 1 : 0;
        if (xCity !== yCity) return xCity - yCity;
        return String(x.displayName).localeCompare(String(y.displayName));
      });
      return shared[0];
    };

    const matchName = (needle) => {
      const lower = needle.toLowerCase();
      const found = living.find((t) => t.name.toLowerCase() === lower || t.name.toLowerCase().startsWith(`${lower} `) || t.threadId === needle);
      if (!found) throw new Error(`Thread not found: ${needle}`);
      return found;
    };

    if (Array.isArray(pairNames) && pairNames.length === 2) {
      const a = matchName(pairNames[0]);
      const b = matchName(pairNames[1]);
      const venue = sharedVenueFor(a.threadId, b.threadId);
      if (!venue) throw new Error(`${a.name} and ${b.name} share no known public venue`);
      return { proposer: a, partner: b, venue, warmth: null };
    }

    // Prefer the warmest pair from M1 metrics that shares a known public venue.
    const m1 = measureMomentsAndM1({ db, experience, lived, living, from, to });
    const byId = new Map(living.map((t) => [t.threadId, t]));
    const pairWarmth = new Map();
    for (const row of m1.warmth?.pairs ?? []) {
      const key = [row.fromThreadId, row.toThreadId].sort().join("\0");
      pairWarmth.set(key, (pairWarmth.get(key) ?? 0) + Number(row.warmth ?? 0));
    }
    const candidates = [];
    for (let i = 0; i < living.length; i += 1) {
      for (let j = i + 1; j < living.length; j += 1) {
        const a = living[i];
        const b = living[j];
        const venue = sharedVenueFor(a.threadId, b.threadId);
        if (!venue) continue;
        const key = [a.threadId, b.threadId].sort().join("\0");
        candidates.push({ proposer: a, partner: b, venue, warmth: pairWarmth.get(key) ?? 0 });
      }
    }
    if (candidates.length === 0) throw new Error("no pair of living Threads shares a known public venue");
    candidates.sort((x, y) => y.warmth - x.warmth || x.proposer.threadId.localeCompare(y.proposer.threadId));
    return candidates[0];
  } finally {
    experience.close?.();
    lived.close?.();
    db.close();
  }
}

// Inspect the post-run SQLite database and report strictly counts and times.
export function inspectAppointmentOutcome({ sqlitePath, appointmentId, from, to }) {
  const db = new DatabaseSync(sqlitePath, { readOnly: true });
  try {
    const names = new Map(
      db.prepare("SELECT thread_id, state_json FROM threads").all()
        .map((row) => [row.thread_id, JSON.parse(row.state_json).identity?.name?.split(" ")[0] ?? row.thread_id]),
    );
    const appt = db.prepare(`
      SELECT a.*, o.outcome, o.absent_json, o.settled_at
      FROM thread_appointments a
      LEFT JOIN thread_appointment_outcomes o ON o.appointment_id = a.appointment_id
      WHERE a.appointment_id = ?
    `).get(appointmentId);
    if (!appt) throw new Error(`appointment ${appointmentId} not found in post-run database`);

    const startMs = Date.parse(appt.starts_at);
    const winStartMs = startMs - APPOINTMENT_EARLY_MS;
    const winEndMs = startMs + APPOINTMENT_LATE_MS;
    const partyIds = [appt.proposer_thread_id, appt.partner_thread_id];

    const perThread = partyIds.map((threadId) => {
      const plans = db.prepare(`
        SELECT plan_id, authored_at, record_json FROM lived_now_plans
        WHERE subject_thread_id = ? AND plan_kind = 'personal' AND authored_at >= ?
        ORDER BY authored_at
      `).all(threadId, from);
      const matchingStops = [];
      for (const row of plans) {
        const plan = JSON.parse(row.record_json);
        for (const stop of plan.stops ?? []) {
          if (stop.physicalPlaceRef !== appt.place_ref) continue;
          const sMs = Date.parse(stop.startAt);
          const eMs = Date.parse(stop.endAt);
          if (sMs <= winEndMs && eMs >= winStartMs) {
            matchingStops.push({ planId: row.plan_id, startAt: stop.startAt, endAt: stop.endAt });
          }
        }
      }

      const sits = db.prepare(`
        SELECT situation_id, established_at, record_json FROM current_situation_records
        WHERE thread_id = ? AND established_at <= ?
        ORDER BY established_at
      `).all(threadId, to).map((row) => ({
        situationId: row.situation_id,
        establishedAt: row.established_at,
        record: JSON.parse(row.record_json),
      }));
      const stays = [];
      for (let i = 0; i < sits.length; i += 1) {
        const cur = sits[i];
        const nextAt = i + 1 < sits.length ? sits[i + 1].establishedAt : to;
        if (cur.record.phase !== "at_place" || cur.record.location?.placeRef !== appt.place_ref) continue;
        if (nextAt <= from) continue;
        const sMs = Math.max(Date.parse(from), Date.parse(cur.establishedAt));
        const eMs = Math.min(Date.parse(to), Date.parse(nextAt));
        if (eMs <= sMs) continue;
        stays.push({
          startAt: new Date(sMs).toISOString(),
          endAt: new Date(eMs).toISOString(),
          startMs: sMs,
          endMs: eMs,
          inWindow: sMs <= winEndMs && eMs >= winStartMs,
        });
      }

      return {
        threadId,
        name: names.get(threadId),
        plansFormed: plans.length,
        enteredPlan: matchingStops.length > 0,
        planStops: matchingStops,
        arrived: stays.length > 0,
        arrivedInWindow: stays.some((s) => s.inWindow),
        stays,
      };
    });

    // Compute co-presence overlap at the appointed venue.
    let overlapMinutes = 0;
    for (const sa of perThread[0].stays) {
      for (const sb of perThread[1].stays) {
        const lo = Math.max(sa.startMs, sb.startMs);
        const hi = Math.min(sa.endMs, sb.endMs);
        if (hi > lo) overlapMinutes += Math.round((hi - lo) / MINUTE_MS);
      }
    }

    const sharedStories = db.prepare(`
      SELECT COUNT(DISTINCT p1.encounter_ref) AS n
      FROM encounter_story_thread_presence p1
      JOIN encounter_story_thread_presence p2
        ON p2.encounter_ref = p1.encounter_ref AND p2.thread_id = ?
      JOIN encounter_story_records e ON e.encounter_id = p1.encounter_ref
      WHERE p1.thread_id = ? AND e.occurred_at >= ? AND e.occurred_at <= ?
    `).get(appt.partner_thread_id, appt.proposer_thread_id, new Date(winStartMs).toISOString(), new Date(winEndMs + HOUR_MS).toISOString())?.n ?? 0;

    return {
      appointmentId,
      proposer: names.get(appt.proposer_thread_id),
      partner: names.get(appt.partner_thread_id),
      placeName: appt.place_name,
      startsAt: appt.starts_at,
      windowStart: new Date(winStartMs).toISOString(),
      windowEnd: new Date(winEndMs).toISOString(),
      perThread,
      overlapMinutes,
      togetherThere: overlapMinutes > 0,
      sharedStories: Number(sharedStories),
      outcome: appt.outcome ?? "pending",
      absent: appt.absent_json ? JSON.parse(appt.absent_json).map((id) => names.get(id) ?? id) : [],
      settledAt: appt.settled_at ?? null,
    };
  } finally {
    db.close();
  }
}

export function formatAppointmentProbeReport(result, { costUsd = null, elapsedSec = null, stopped = null, reachedAt = null } = {}) {
  const lines = [
    `Appointment Kept Probe · ${result.proposer} <-> ${result.partner} at "${result.placeName}"`,
    `  Scheduled: ${result.startsAt.slice(0, 16)}Z (window ${result.windowStart.slice(11, 16)}Z..${result.windowEnd.slice(11, 16)}Z)`,
  ];
  for (const t of result.perThread) {
    const stopTxt = t.planStops.length > 0
      ? t.planStops.map((s) => `${s.startAt.slice(11, 16)}Z..${s.endAt.slice(11, 16)}Z`).join(", ")
      : "none";
    const stayTxt = t.stays.length > 0
      ? t.stays.map((s) => `${s.startAt.slice(11, 16)}Z..${s.endAt.slice(11, 16)}Z${s.inWindow ? " [in-window]" : ""}`).join(", ")
      : "never";
    lines.push(`  ${t.name}: plans=${t.plansFormed} · in_plan=${t.enteredPlan ? "yes" : "no"} (${stopTxt}) · arrived=${t.arrived ? "yes" : "no"} (${stayTxt})`);
  }
  lines.push(
    `  Together there: ${result.togetherThere ? "yes" : "no"} (overlap=${result.overlapMinutes}m, shared_stories=${result.sharedStories})`,
  );
  const cutShort = Boolean(stopped) && (result.outcome === "pending" || (reachedAt !== null && Date.parse(reachedAt) < Date.parse(result.windowEnd)));
  if (cutShort) {
    const atTxt = reachedAt ? ` at ${reachedAt.slice(0, 16)}Z` : "";
    lines.push(`  Outcome row: INCOMPLETE (stopped${atTxt}: ${stopped}; window ends ${result.windowEnd.slice(0, 16)}Z)`);
  } else {
    lines.push(
      `  Outcome row: outcome=${result.outcome} · settled_at=${result.settledAt ? result.settledAt.slice(0, 16) + "Z" : "null"}${result.absent.length > 0 ? ` · absent=[${result.absent.join(",")}]` : ""}`,
    );
  }
  if (costUsd !== null || elapsedSec !== null || stopped) {
    lines.push(`  Run: cost=$${Number(costUsd ?? 0).toFixed(2)}${elapsedSec === null ? "" : ` · elapsed=${Math.round(elapsedSec)}s`}${stopped ? ` · stopped=${stopped}` : ""}`);
  }
  return lines.join("\n");
}

async function latestRunDir(ffRoot) {
  const entries = [];
  for (const name of await readdir(ffRoot)) {
    if (name.endsWith("-smoke") || name.endsWith("-appt-probe")) continue;
    const full = join(ffRoot, name);
    const s = await stat(full);
    if (!s.isDirectory()) continue;
    entries.push({ full, mtimeMs: s.mtimeMs });
  }
  entries.sort((a, b) => b.mtimeMs - a.mtimeMs);
  return entries[0]?.full ?? null;
}

async function main(argv) {
  const o = parseArgs(argv);
  const progress = createProgress();
  try {
    let sourceSqlite;
    let startIso;
    let metaFrom;
    let metaGitSha = "probe";
    let labDir = null;
    let cohortIds = null;

    if (o.lab !== null) {
      const resolved = await resolveFastForwardSource({ snapshot: null, lab: o.lab });
      sourceSqlite = resolved.snapshot;
      startIso = resolved.meta.at;
      metaFrom = resolved.meta.at;
      metaGitSha = resolved.meta.gitSha ?? "probe";
      labDir = resolved.meta.labDir;
      cohortIds = resolved.meta.cohortIds;
    } else {
      const runDir = resolve(o.run ?? (await latestRunDir(join(ROOT, ".fibre", "fast-forward"))) ?? "");
      const report = JSON.parse(await readFile(join(runDir, "report.json"), "utf8"));
      sourceSqlite = join(runDir, "world.sqlite");
      startIso = report.to;
      metaFrom = report.from;
      metaGitSha = report.snapshot?.gitSha ?? "probe";
    }

    const stamp = new Date().toISOString().replaceAll(":", "-");
    const workDir = join(ROOT, ".fibre", "appointment-probe", stamp);
    await mkdir(workDir, { recursive: true });
    const seededPath = join(workDir, "seeded.sqlite");
    await copyFile(sourceSqlite, seededPath);
    installWorldSchemas(localWorldStateStorage(seededPath, { driverId: "sqlite-appt-probe-install" }), {
      schemaDigest: await readWorldSchemaDigest({ repoRoot: ROOT }),
      installedAt: startIso,
    });

    if (labDir !== null && Array.isArray(cohortIds) && cohortIds.length > 0) {
      const storage = { ...localWorldStateStorage(seededPath, { driverId: "sqlite-appt-probe-lab" }), schemaReady: true };
      const anchor = ensureLabCohortStartingSituations({
        storage,
        databasePath: seededPath,
        cohortIds,
        reGenesisAt: startIso,
        openWorldStore,
        openLivedExperienceStore,
        openLivedNowStore,
        openSituatedLifeStore,
        establishReGenesisStartingSituation,
        ensureCohortNeighbourhoodPlaces: (input) => ensureCohortNeighbourhoodPlaces({ ...input, labDir }),
        ensureCohortHouseholdWorldPeople: (input) => ensureCohortHouseholdWorldPeople({ ...input, labDir }),
      });
      if (Date.parse(anchor.latestEstablishedAt) > Date.parse(startIso)) startIso = anchor.latestEstablishedAt;
    }

    const selected = selectPairAndSharedVenue({
      sqlitePath: seededPath,
      from: metaFrom,
      to: startIso,
      pairNames: o.pair,
    });
    const timeZone = selected.venue.timeZone ?? "Africa/Addis_Ababa";
    const startsAt = chooseAppointmentStart({ startIso, aheadHours: o.aheadHours, timeZone });
    const neededHours = Math.max(o.hours, Math.ceil((Date.parse(startsAt) + APPOINTMENT_LATE_MS + 30 * MINUTE_MS - Date.parse(startIso)) / HOUR_MS));
    const budget = resolveProbeMaxCost({ model: o.model, neededHours, explicitMaxCost: o.maxCost });
    const maxCost = budget.maxCost;

    const storage = { ...localWorldStateStorage(seededPath, { driverId: "sqlite-appt-probe-seed" }), schemaReady: true };
    const lived = openLivedNowStore(storage);
    const experience = openLivedExperienceStore(storage);
    const appointmentId = `appt_probe_${Date.parse(startsAt)}`;
    const placeName = qualifiedPlaceName(lived, selected.venue);
    try {
      experience.recordAppointment({
        appointmentId,
        proposerThreadId: selected.proposer.threadId,
        partnerThreadId: selected.partner.threadId,
        placeRef: selected.venue.ref,
        venueRef: selected.venue.physicalVenue.ref,
        placeName,
        startsAt,
        agreedAt: startIso,
        encounterRef: `enc_appt_probe_${Date.parse(startIso)}`,
      });
    } finally {
      experience.close?.();
      lived.close?.();
    }

    await writeFile(`${seededPath}.json`, JSON.stringify({
      at: startIso,
      env: "staging/appointment-probe",
      gitSha: metaGitSha,
    }, null, 2));

    console.log(`Seeded appointment ${appointmentId}: ${selected.proposer.name.split(" ")[0]} <-> ${selected.partner.name.split(" ")[0]} at "${placeName}" · ${startsAt.slice(0, 16)}Z (${civilMomentText(startsAt, timeZone)}) · running ${neededHours}h on ${o.model} (cap $${maxCost.toFixed(2)})`);
    if (budget.warning) console.log(`  ${budget.warning}`);
    if (o.drySeed) return;

    const label = `appt-probe-${Date.now().toString(36)}`;
    const daysArg = (neededHours / 24).toFixed(4);
    const childArgs = [
      "--env-file-if-exists=.env",
      "--disable-warning=ExperimentalWarning",
      join(ROOT, "tools/world/world-fast-forward.mjs"),
      "--snapshot", seededPath,
      "--only", `${selected.proposer.name},${selected.partner.name}`,
      "--days", daysArg,
      "--model", o.model,
      "--living-loop-decisions",
      "--no-checkpoint",
      "--max-cost", String(maxCost),
      "--label", label,
    ];
    const startedMs = Date.now();
    progress.update(`Running ${neededHours}h fast-forward for ${selected.proposer.name.split(" ")[0]} & ${selected.partner.name.split(" ")[0]}...`);
    await new Promise((resolveDone, rejectDone) => {
      const child = spawn(process.execPath, childArgs, { cwd: ROOT, stdio: ["ignore", "pipe", "pipe"] });
      let stderr = "";
      child.stdout.on("data", (chunk) => {
        const line = chunk.toString("utf8").split("\n").find((l) => l.includes("PROGRESS "));
        if (line) progress.update(`appt-probe · ${line.trim()}`);
      });
      child.stderr.on("data", (chunk) => { stderr += chunk.toString("utf8"); });
      child.on("close", (code) => {
        if (code === 0) resolveDone();
        else rejectDone(new Error(`world-fast-forward exited ${code}: ${stderr.slice(0, 400)}`));
      });
    });
    progress.done();

    const ffRoot = join(ROOT, ".fibre", "fast-forward");
    const matchedDir = (await readdir(ffRoot)).filter((name) => name.endsWith(`-${label}`)).sort().at(-1) ?? null;
    if (!matchedDir) throw new Error(`could not locate fast-forward run directory ending in -${label}`);
    const capturedEvidenceDir = join(ffRoot, matchedDir);
    const runReport = JSON.parse(await readFile(join(capturedEvidenceDir, "report.json"), "utf8"));
    const outcome = inspectAppointmentOutcome({
      sqlitePath: join(capturedEvidenceDir, "world.sqlite"),
      appointmentId,
      from: runReport.from,
      to: runReport.to,
    });
    console.log(formatAppointmentProbeReport(outcome, {
      costUsd: runReport.cost,
      elapsedSec: (Date.now() - startedMs) / 1000,
      stopped: runReport.stopped ?? null,
      reachedAt: runReport.to ?? null,
    }));
    console.log(`evidence: ${capturedEvidenceDir.replace(`${ROOT}/`, "")}/`);
  } finally {
    progress.done();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2)).catch((error) => {
    process.stderr.write(`appointment-kept-probe: ${error?.message ?? error}\n`);
    process.exitCode = 1;
  });
}
