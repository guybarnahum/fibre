// Role in Fibre: Deployment composition (admin-dashboard / cloudflare) for thread population (readAdminThreadPopulationThread, readAdminThreadPopulation).
// Wires provider-neutral Fibre services to concrete runtime bindings and secrets.
//
// Where this sits in Fibre:
//   Admin Dashboard population census view. World Thread Registry is the sole
//   authority for admitted Threads; D1 Activity Log (`fibre_activity_thread_heads`
//   with fallback to `fibre_activity_log`) provides observational timestamps only,
//   and Birth Center stillborn records remain explicitly `admitted: false`.
//
// Key invariants:
//   - Unadmitted / stillborn records never acquire projected personhood (`identity: null`).
//   - Private home locations stay in `operatorCurrentPlace`, never `currentLocation`.
//   - Each `threadId` appears at most once across admitted, stillborn, and activity-only rows.
import { logD1Cost } from "#infra/deployments/cloudflare/d1-cost.mjs";

// ---------------------------------------------------------------------------
// Identity Health Findings, Population Summary & Record Projection
// ---------------------------------------------------------------------------

const MAX_ADMITTED_THREADS = 5000;
const MAX_ACTIVITY_THREADS = 200;
const PLACEHOLDER_NAMES = new Set(["fibre thread", "fiber thread"]);

function clean(value) {
  return typeof value === "string" && value.trim() !== "" ? value.trim() : null;
}

function unfinishedName(value) {
  const normalized = clean(value)?.toLocaleLowerCase("en-US") ?? null;
  return normalized === null || PLACEHOLDER_NAMES.has(normalized);
}

function sexBucket(value) {
  if (value === "female" || value === "male") return value;
  return "unknown";
}

function summarize(threads) {
  const summary = {
    observed:threads.length,
    total:0,
    activityOnly:0,
    female:0,
    male:0,
    unknownSex:0,
    healthy:0,
    attention:0,
    deadLetter:0,
    migrationsAvailable:0,
    stillborn:0,
  };
  for (const thread of threads) {
    if (thread.health === "unrecoverable") summary.stillborn += 1;
    if (thread.admitted !== true) {
      summary.activityOnly += 1;
      continue;
    }
    summary.total += 1;
    const sex = sexBucket(thread.identity?.sex);
    summary[sex === "unknown" ? "unknownSex" : sex] += 1;
    if (thread.health === "healthy") summary.healthy += 1;
    else summary.attention += 1;
    if (thread.reconciliation?.state === "dead_letter") summary.deadLetter += 1;
    if ((thread.findings ?? []).some((finding) => finding?.migration?.id)) summary.migrationsAvailable += 1;
  }
  return Object.freeze(summary);
}

function registryFindings(entry) {
  const findings = [];
  if (unfinishedName(entry.displayName)) {
    findings.push(Object.freeze({
      code:"NAME_UNFINISHED",
      state:"operator_decision_required",
      reason:"This Thread does not yet have a finished personal name",
      identityAction:Object.freeze({
        id:"set_name",
        label:"Set name",
        input:Object.freeze({ fields:Object.freeze([
          Object.freeze({ name:"name", label:"Name", kind:"text", required:true }),
        ]) }),
      }),
    }));
  } else {
    findings.push(Object.freeze({
      code:"NAME",
      state:"healthy",
      identityAction:Object.freeze({
        id:"change_name",
        label:"Change name",
        input:Object.freeze({ fields:Object.freeze([
          Object.freeze({ name:"name", label:"Name", kind:"text", required:true, default:clean(entry.displayName) }),
        ]) }),
      }),
    }));
  }
  if (clean(entry.sex) === null) findings.push(Object.freeze({ code:"SEX_MISSING", state:"attention" }));
  if (clean(entry.birthDate) === null) {
    findings.push(Object.freeze({
      code:"BIRTH_DATE_MISSING",
      state:"operator_decision_required",
      reason:"This Thread does not yet have an authoritative birth date",
      identityAction:Object.freeze({
        id:"set_birth_date",
        label:"Set birth date",
        input:Object.freeze({ fields:Object.freeze([
          Object.freeze({ name:"birthDate", label:"Birth date", kind:"date", required:true }),
        ]) }),
      }),
    }));
  } else {
    findings.push(Object.freeze({
      code:"BIRTH_DATE",
      state:"healthy",
      identityAction:Object.freeze({
        id:"change_birth_date",
        label:"Change birth date",
        input:Object.freeze({ fields:Object.freeze([
          Object.freeze({ name:"birthDate", label:"Birth date", kind:"date", required:true, default:clean(entry.birthDate) }),
        ]) }),
      }),
    }));
  }
  // World Registry applies the shared 30 km/locality rule before marking
  // geography recoverable; verified identity coordinates outrank the catalog.
  const needsBirthGeographyRepair=entry.birthLocation?.source==="identity_geography_recovered";
  if (needsBirthGeographyRepair) {
    const birthPlace = Object.freeze({
      displayName:entry.birthLocation.displayName,
      country:entry.birthLocation.country,
      city:entry.birthLocation.city,
      lat:entry.birthLocation.lat,
      long:entry.birthLocation.long,
    });
    findings.push(Object.freeze({
      code:"BIRTH_GEOGRAPHY_RECOVERABLE",
      state:"operator_decision_required",
      reason:`Stored birth geography can be restored as ${birthPlace.displayName}; confirm the ISO country code before changing authoritative identity.`,
      identityAction:Object.freeze({
        id:"repair_birth_geography",
        label:"Repair birth place",
        command:"identity",
        fixed:Object.freeze({ birthPlace }),
        input:Object.freeze({ fields:Object.freeze([
          Object.freeze({
            name:"countryCode",
            label:"Country code (ISO-2)",
            kind:"country_code",
            required:true,
            placeholder:entry.birthLocation.countryCode??"EG",
          }),
        ]) }),
      }),
    }));
  }

  if(!needsBirthGeographyRepair){
    const known=clean(entry.birthLocation?.displayName)??clean(entry.birthPlace);
    findings.push(Object.freeze({
      code:known===null?"BIRTH_PLACE_MISSING":"BIRTH_PLACE",
      state:known===null?"operator_decision_required":"healthy",
      ...(known===null?{reason:"Birth city is missing; choose a verified city."}:{}),
      identityAction:Object.freeze({
        id:known===null?"set_birth_place":"change_birth_place",
        label:known===null?"Set birth city":"Change birth city",
        input:Object.freeze({fields:Object.freeze([
          Object.freeze({name:"birthPlace",label:"Verified birth city",
            kind:"place_search",required:true,...(known?{default:known}:{})}),
        ])}),
      }),
    }));
  }

  const spokenLanguages = Array.isArray(entry.languages)
    ? entry.languages.filter((item) => typeof item === "string" && item.trim() !== "").map((item) => item.trim())
    : [];
  findings.push(Object.freeze({
    code:"SPOKEN_LANGUAGES",
    state:"healthy",
    authoritative:Object.freeze([...spokenLanguages]),
  }));

  const raisedLanguages = Array.isArray(entry.raisedAs?.languages)
    ? entry.raisedAs.languages.filter((item) => typeof item === "string" && item.trim() !== "").map((item) => item.trim())
    : [];
  const raisedLanguageAction = Object.freeze({
    id:raisedLanguages.length === 0 ? "set_raised_languages" : "change_raised_languages",
    label:raisedLanguages.length === 0 ? "Set raised languages" : "Change raised languages",
    command:"raised_languages",
    input:Object.freeze({ fields:Object.freeze([
      Object.freeze({
        name:"languages",
        label:"Raised languages",
        kind:"string_list",
        required:true,
        ...(raisedLanguages.length === 0 ? {} : { default:raisedLanguages.join(", ") }),
        placeholder:"Hebrew, Russian",
      }),
    ]) }),
  });
  if (raisedLanguages.length === 0 || raisedLanguages.length > 3) {
    findings.push(Object.freeze({
      code:raisedLanguages.length === 0 ? "RAISED_LANGUAGES_MISSING" : "RAISED_LANGUAGES_NEED_REVIEW",
      state:"operator_decision_required",
      reason:raisedLanguages.length === 0
        ? "Genesis has no raised-language context"
        : "Genesis raised languages should describe this person's household, civic, and schooling path rather than a country's demographic language inventory",
      identityAction:raisedLanguageAction,
    }));
  } else {
    findings.push(Object.freeze({
      code:"RAISED_LANGUAGES",
      state:"healthy",
      authoritative:Object.freeze([...raisedLanguages]),
      identityAction:raisedLanguageAction,
    }));
  }
  if (clean(entry.fibreIdentityNumber) === null) findings.push(Object.freeze({ code:"FIN_MISSING", state:"attention" }));
  return Object.freeze(findings);
}

function admittedThread(entry, lastActivityAt) {
  const findings = registryFindings(entry);
  const unresolved = findings.filter((finding) => finding.state !== "healthy");
  return Object.freeze({
    threadId:entry.threadId,
    admitted:true,
    lastActivityAt:lastActivityAt ?? null,
    health:unresolved.length === 0
      ? "healthy"
      : unresolved.some((finding) => finding.state === "operator_decision_required")
        ? "operator_decision_required"
        : unresolved.some((finding) => finding.state === "repairable")
          ? "repairable"
          : "attention",
    identity:Object.freeze({
      name:unfinishedName(entry.displayName) ? null : clean(entry.displayName),
      storedName:clean(entry.displayName),
      sex:clean(entry.sex),
      fibreIdentityNumber:clean(entry.fibreIdentityNumber),
      originOrientation:clean(entry.originOrientation),
      birthDate:clean(entry.birthDate),
      birthPlace:clean(entry.birthPlace),
      birthLocation:entry.birthLocation === null || entry.birthLocation === undefined
        ? null
        : structuredClone(entry.birthLocation),
      culture:Object.freeze([...(entry.culture ?? [])]),
      languages:Object.freeze([...(entry.languages ?? [])]),
      raisedAs:entry.raisedAs == null ? null : structuredClone(entry.raisedAs),
      lifecycleStatus:clean(entry.status),
    }),
    registry:Object.freeze({
      version:entry.version ?? null,
      stateHash:clean(entry.stateHash),
      updatedAt:clean(entry.updatedAt),
    }),
    currentLocation:entry.currentLocation === null || entry.currentLocation === undefined
      ? null
      : structuredClone(entry.currentLocation),
    operatorCurrentPlace:entry.operatorCurrentPlace == null
      ? null:structuredClone(entry.operatorCurrentPlace),
    lifeContinuity:entry.lifeContinuity==null?null:structuredClone(entry.lifeContinuity),
    unlocatedPlace:entry.unlocatedPlace==null?null:structuredClone(entry.unlocatedPlace),
    runtime:entry.runtime === null || entry.runtime === undefined
      ? null
      : structuredClone(entry.runtime),
    portraitUrl:null,
    findings,
    reconciliation:entry.reconciliation === null || entry.reconciliation === undefined
      ? null
      : structuredClone(entry.reconciliation),
  });
}

function settledStillborn(row, lastActivityAt = null) {
  return Object.freeze({
    threadId:row.threadId,
    admitted:false,
    requestId:row.requestId ?? null,
    genesisId:row.genesisId ?? null,
    lastActivityAt:lastActivityAt ?? row.settledAt ?? row.updatedAt ?? null,
    health:"unrecoverable",
    identity:null,
    currentLocation:null,
    operatorCurrentPlace:null,
    runtime:null,
    portraitUrl:null,
    findings:Object.freeze([]),
    reconciliation:null,
    failureCode:clean(row.failureCode),
    failureMessage:clean(row.failureMessage),
    settledAt:clean(row.settledAt),
    authority:"birth_center",
  });
}

function activityOnly(row) {
  return Object.freeze({
    threadId:row.thread_id,
    admitted:false,
    lastActivityAt:row.last_activity_at ?? null,
    health:"unrecoverable",
    identity:null,
    currentLocation:null,
    operatorCurrentPlace:null,
    runtime:null,
    portraitUrl:null,
    findings:Object.freeze([]),
    reconciliation:null,
    failureCode:null,
    failureMessage:null,
    settledAt:null,
    authority:"activity",
  });
}

// ---------------------------------------------------------------------------
// D1 Activity Head Queries & Admin Population Assembly
// ---------------------------------------------------------------------------

function missingActivityHeads(error) {
  return /no such table:\s*fibre_activity_thread_heads/iu.test(error?.message ?? String(error));
}

async function readActivityHeads(activityLog, environment) {
  try {
    const result = await activityLog.prepare(`
      SELECT thread_id, last_activity_at
      FROM fibre_activity_thread_heads
      WHERE environment = ?
      ORDER BY last_activity_at DESC, thread_id ASC
      LIMIT ?
    `).bind(environment, MAX_ACTIVITY_THREADS + 1).all();
    return Object.freeze({ result, operation:"admin.thread_population.activity" });
  } catch (error) {
    if (!missingActivityHeads(error)) throw error;
    const result = await activityLog.prepare(`
      SELECT thread_id, MAX(occurred_at) AS last_activity_at
      FROM fibre_activity_log
      WHERE environment = ? AND thread_id IS NOT NULL
      GROUP BY thread_id
      ORDER BY last_activity_at DESC, thread_id ASC
      LIMIT ?
    `).bind(environment, MAX_ACTIVITY_THREADS + 1).all();
    return Object.freeze({ result, operation:"admin.thread_population.activity_fallback" });
  }
}

async function readLastActivity(activityLog, environment, threadId) {
  try {
    const result = await activityLog.prepare(`
      SELECT last_activity_at
      FROM fibre_activity_thread_heads
      WHERE environment = ? AND thread_id = ?
      LIMIT 1
    `).bind(environment, threadId).all();
    logD1Cost({
      database:"activity-log",
      service:"admin-dashboard",
      operation:"admin.thread_population.thread_activity",
      result,
    });
    return result?.results?.[0]?.last_activity_at ?? null;
  } catch (error) {
    if (!missingActivityHeads(error)) throw error;
    const result = await activityLog.prepare(`
      SELECT MAX(occurred_at) AS last_activity_at
      FROM fibre_activity_log
      WHERE environment = ? AND thread_id = ?
    `).bind(environment, threadId).all();
    logD1Cost({
      database:"activity-log",
      service:"admin-dashboard",
      operation:"admin.thread_population.thread_activity_fallback",
      result,
    });
    return result?.results?.[0]?.last_activity_at ?? null;
  }
}

export async function readAdminThreadPopulationThread({
  activityLog,
  environment,
  threadId,
  readRegistryEntry,
} = {}) {
  if (!activityLog?.prepare) throw new Error("ACTIVITY_LOG binding is unavailable");
  if (typeof threadId !== "string" || threadId.trim() === "") throw new TypeError("Thread population threadId is required");
  if (typeof readRegistryEntry !== "function") throw new TypeError("Thread population requires readRegistryEntry()");

  const id = threadId.trim();
  const [entry, lastActivityAt] = await Promise.all([
    readRegistryEntry(id),
    readLastActivity(activityLog, environment, id),
  ]);
  if (entry === null) return null;
  if (!entry || entry.threadId !== id) throw new Error("World Thread Registry returned a mismatched Thread");
  return admittedThread(entry, lastActivityAt);
}

async function readOptionalStillborn(readStillborn, warn = console.warn) {
  try {
    const births = await readStillborn();
    return Array.isArray(births) ? births : [];
  } catch (error) {
    // Stillborn list is supplemental; surface degradation without blocking admitted Threads.
    warn(JSON.stringify({
      event:"admin-thread-population-stillborn-read-failed",
      message:error instanceof Error ? error.message : String(error),
    }));
    return [];
  }
}

export async function readAdminThreadPopulation({
  activityLog,
  environment,
  readRegistry,
  readStillborn = async () => [],
  warn = console.warn,
} = {}) {
  if (!activityLog?.prepare) throw new Error("ACTIVITY_LOG binding is unavailable");
  if (typeof readRegistry !== "function") throw new TypeError("Thread population requires readRegistry()");
  if (typeof readStillborn !== "function") throw new TypeError("Thread population requires readStillborn()");

  const [registryEntries, activity, settledBirths] = await Promise.all([
    readRegistry(MAX_ADMITTED_THREADS),
    readActivityHeads(activityLog, environment),
    readOptionalStillborn(readStillborn, warn),
  ]);
  if (!Array.isArray(registryEntries)) throw new Error("World Thread Registry returned an invalid population");

  const activityResult = activity.result;
  logD1Cost({
    database:"activity-log",
    service:"admin-dashboard",
    operation:activity.operation,
    result:activityResult,
  });
  const activityRows = Array.isArray(activityResult?.results) ? activityResult.results : [];
  const activityByThread = new Map(activityRows.map((row) => [row.thread_id, row.last_activity_at ?? null]));
  const seenThreadIds = new Set();
  const threads = [];
  for (const entry of registryEntries) {
    if (seenThreadIds.has(entry.threadId)) continue;
    seenThreadIds.add(entry.threadId);
    threads.push(admittedThread(entry, activityByThread.get(entry.threadId)));
  }
  for (const birth of settledBirths) {
    if (!birth?.threadId || seenThreadIds.has(birth.threadId)) continue;
    seenThreadIds.add(birth.threadId);
    threads.push(settledStillborn(birth, activityByThread.get(birth.threadId)));
  }
  for (const row of activityRows.slice(0, MAX_ACTIVITY_THREADS)) {
    if (!row?.thread_id || seenThreadIds.has(row.thread_id)) continue;
    seenThreadIds.add(row.thread_id);
    threads.push(activityOnly(row));
  }

  const stillborn = threads.filter((thread) => thread.health === "unrecoverable");
  const admittedPopulation = threads.filter((thread) => thread.health !== "unrecoverable");
  const truncated = registryEntries.length >= MAX_ADMITTED_THREADS || activityRows.length > MAX_ACTIVITY_THREADS;
  return Object.freeze({
    threads:Object.freeze(admittedPopulation),
    stillborn:Object.freeze(stillborn),
    summary:summarize(threads),
    truncated,
    limit:MAX_ADMITTED_THREADS,
  });
}
