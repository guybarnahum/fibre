// Pure data model for Admin Dashboard's Thread Population and Birth Center views
// (sorting, filtering summaries, birth stages, backoff polling, geography repairs).
// Zero DOM dependencies; safe to import in both browser ES modules and Node tests.
import { populationLifeContinuity, threadLifeStatus } from "./thread-life-status.mjs";

export function human(value) {
  return String(value ?? "").replace(/([a-z0-9])([A-Z])/gu, "$1 $2").replace(/[_-]+/gu, " ");
}

export function physicalOriginsText(thread) {
  const values = Array.isArray(thread?.physicalOrigins)
    ? [...new Set(thread.physicalOrigins.filter((value) => typeof value === "string" && value.trim() !== "").map((value) => value.trim()))]
    : [];
  return values.length === 0 ? "—" : values.join(" · ");
}

export function when(value) {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : new Intl.DateTimeFormat([], {
    month:"short", day:"numeric", hour:"2-digit", minute:"2-digit",
  }).format(date);
}

export function healthKind(value) {
  if (value === "healthy") return "succeeded";
  if (["integrity_error", "unrecoverable"].includes(value)) return "failed";
  if (["migration_required", "repairable", "operator_decision_required"].includes(value)) return "retrying";
  return "started";
}

export function reconciliationLabel(value) {
  if (!value) return "—";
  if (value.state !== "dead_letter") return human(value.state);
  return value.lastError?.code ? `dead letter · ${human(value.lastError.code)}` : "dead letter";
}

export function sortValue(thread, key) {
  if (key === "life") {
    const states = ["continuing", "overdue", "unarmed", "dormant", "blocked", "unstarted", "unknown"];
    const status = thread.lifeContinuity === null ? "unknown" : threadLifeStatus(thread.lifeContinuity);
    return states.indexOf(status);
  }
  if (key === "name") return thread.identity?.name ?? thread.threadId;
  if (key === "ethnicity") return physicalOriginsText(thread) === "—" ? null : physicalOriginsText(thread);
  if (key === "birthplace") return thread.identity?.birthLocation?.displayName ?? thread.identity?.birthPlace ?? null;
  if (key === "currentPlace") {
    return (thread.operatorCurrentPlace ?? thread.currentLocation)?.locality
      ?? (thread.unlocatedPlace ? "Unlocated" : null);
  }
  if (key === "sex") return thread.identity?.sex ?? null;
  if (key === "birthDate") {
    const parsed = Date.parse(thread.identity?.birthDate ?? "");
    return Number.isFinite(parsed) ? parsed : null;
  }
  if (key === "health") {
    const order = ["healthy", "repairable", "operator_decision_required", "migration_required", "integrity_error", "unrecoverable", "unavailable"];
    const index = order.indexOf(thread.health);
    return index < 0 ? order.length : index;
  }
  if (key === "reconciliation") {
    const order = ["complete", "pending", "retry", "dead_letter"];
    const index = order.indexOf(thread.reconciliation?.state);
    return index < 0 ? null : index;
  }
  if (key === "lastActivity") {
    const parsed = Date.parse(thread.lastActivityAt ?? "");
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

export function compareThreads(left, right, key, direction) {
  const a = sortValue(left, key);
  const b = sortValue(right, key);
  if (a === null && b === null) return left.threadId.localeCompare(right.threadId);
  if (a === null) return 1;
  if (b === null) return -1;
  const base = typeof a === "number" && typeof b === "number" ? a - b : String(a).localeCompare(String(b));
  if (base !== 0) return direction === "asc" ? base : -base;
  return left.threadId.localeCompare(right.threadId);
}

export function summarizePopulation(population = [], stillborn = []) {
  return {
    total:population.length,
    female:population.filter((thread) => thread.identity?.sex === "female").length,
    male:population.filter((thread) => thread.identity?.sex === "male").length,
    unknownSex:population.filter((thread) => !["female", "male"].includes(thread.identity?.sex)).length,
    attention:population.filter((thread) => thread.health !== "healthy").length,
    deadLetter:population.filter((thread) => thread.reconciliation?.state === "dead_letter").length,
    migrationsAvailable:population.filter((thread) => thread.health === "migration_required").length,
    stillborn:stillborn.length,
    life:populationLifeContinuity(population),
  };
}

export function birthGeographyRepairs(population = []) {
  return population.flatMap((thread) => {
    const findings = Array.isArray(thread?.findings) ? thread.findings : [];
    const action = findings
      .map((finding) => finding?.identityAction)
      .find((candidate) => candidate?.id === "repair_birth_geography") ?? null;
    const fields = Array.isArray(action?.fields) ? action.fields : [];
    return action === null || fields.length > 0 ? [] : [{ thread, action }];
  });
}

export function birthStage(birth) {
  if (birth?.stage === "unpresented") return "unpresented";
  if (["complete", "unlocated"].includes(birth?.stage)) return "in-world";
  if (birth?.stage === "stillborn") return "stillborn";
  if (birth?.stage === "cancelled"
    || (birth?.status === "failed" && birth?.failureRetryable === false)) return "failed";
  if (["admitted", "presented", "located", "publishing"].includes(birth?.stage)) return "emerging";
  if (["genome_selected", "developing"].includes(birth?.stage)) return "developing";
  return "genesis";
}

export function isActiveBirth(birth) {
  return !["complete", "unlocated", "unpresented", "stillborn", "cancelled"].includes(birth?.stage)
    && !(birth?.status === "failed" && (birth?.failureRetryable === false
      || birth?.nextAttemptAt == null));
}

export function activeBirthStageCounts(births = []) {
  return births.reduce((result, birth) => {
    const stage = birthStage(birth);
    if (stage === "genesis" || stage === "developing" || stage === "emerging") result[stage] += 1;
    return result;
  }, { genesis:0, developing:0, emerging:0 });
}

export function birthCenterSummaryText(births = []) {
  const counts = activeBirthStageCounts(births);
  const active = counts.genesis + counts.developing + counts.emerging;
  return `${active} active · ${births.length - active} recent outcomes · ${counts.genesis} genesis → ${counts.developing} developing → ${counts.emerging} emerging`;
}

export function elapsedText(value, nowMs = Date.now()) {
  const elapsed = Math.max(0, nowMs - Date.parse(value ?? ""));
  if (!Number.isFinite(elapsed)) return "just now";
  const seconds = Math.floor(elapsed / 1000);
  if (seconds < 10) return "just now";
  if (seconds < 60) return `${seconds}s ago`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  return `${hours}h ${minutes % 60}m ago`;
}

export function pendingStatusText(birth) {
  if (birth?.stage === "cancelled") return "cancelled";
  if (birth?.status === "failed" && birth?.failureRetryable === true && birth?.nextAttemptAt == null) {
    return "paused · Resume required";
  }
  return birthStage(birth);
}

export function pendingBirthKey(birth) {
  return birth?.requestId ?? birth?.threadId ?? null;
}

export function computeBirthPollIntervalMs(births = [], nowMs = Date.now()) {
  const activeBirths = births.filter(isActiveBirth);
  if (activeBirths.length === 0) return null;
  // If every birth is in a scheduled failure backoff, read once near the
  // next due time rather than spending D1 quota every 30 seconds for hours.
  const allBackedOff = activeBirths.every((birth) => birth.status === "failed"
    && Number.isFinite(birth.nextAttemptAt) && birth.nextAttemptAt > nowMs);
  return allBackedOff
    ? Math.max(30_000, Math.min(...activeBirths.map((birth) => birth.nextAttemptAt - nowMs)))
    : 30_000;
}

export function operatorUrl(mode) {
  if (mode === "appearance") return "/appearance";
  const params = new URLSearchParams();
  params.set("mode", mode);
  return `/activity?${params}`;
}
