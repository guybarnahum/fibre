// Role in Fibre: Top-level World wake-loop scheduler uniting LivedNow
// boundaries, happenings, social opportunities, consolidation, and outreach.
import { requireInfraCapabilities } from "#infra";
import { openWorldReconciliationRetryStore } from "./world-reconciliation-retry-store.mjs";

export const WORLD_RECONCILIATION_SCOPE_ID = "world";
// A failing pass backs off up to half an hour, so a World whose minds are
// unavailable (a provider outage) does not read its state every few minutes
// for nothing; work due sooner still wakes it on time.
const DEFAULT_MAX_RETRY_MS = 30 * 60_000;

// One cheap hourly check can revive a missing or stale World alarm.
// Healthy scheduled lives do not require an extra reconciliation pass.
export function worldAlarmNeedsRevival({
  scheduledTimeMs=null,earliestLivedBoundaryAt=null,
}={},at=Date.now()){
  if(scheduledTimeMs===null)return true;
  if(scheduledTimeMs<=at-60_000)return true;
  const lifeDue=Date.parse(earliestLivedBoundaryAt??"");
  return Number.isFinite(lifeDue)&&scheduledTimeMs>lifeDue;
}

// Recover a stale alarm without opening SQL or changing the reconciliation
// cadence. The caller rate-limits checks per World process.
export async function reviveStaleWorldAlarm({
  scheduler,scopeId=WORLD_RECONCILIATION_SCOPE_ID,
  at=Date.now(),lastCheckedAt=null,running=false,
}={}){
  if(lastCheckedAt!==null&&at-lastCheckedAt<60_000)
    return {checked:false,revived:false};
  if(running)return {checked:false,revived:false};
  const scheduledTimeMs=await scheduler.get(scopeId);
  if(scheduledTimeMs===null||scheduledTimeMs>at-60_000)
    return {checked:true,revived:false};
  await scheduler.schedule(scopeId,at);
  return {checked:true,revived:true,staleAt:scheduledTimeMs};
}

function optionalMethod(name, value, method) {
  if (value === null) return null;
  if (!value || typeof value[method] !== "function") {
    throw new TypeError(`${name} must be null or expose ${method}()`);
  }
  return value;
}

function errorRecord(error) {
  return Object.freeze({
    errorName: error?.constructor?.name ?? "Error",
    message: error?.message ?? String(error),
  });
}

function assertIntervalMs(name, value) {
  if (!Number.isSafeInteger(value) || value < 100 || value > 3_600_000) {
    throw new TypeError(`${name} must be an integer from 100 through 3600000`);
  }
  return value;
}

function presentationNeedsRetry(entry) {
  if (entry?.enabled !== true) return false;
  if (entry.ok !== true) return true;
  const result = entry.result;
  if (!result || typeof result !== "object") return false;
  if (Number.isSafeInteger(result.failed) && result.failed > 0) return true;
  if (Number.isSafeInteger(result.attempted) && Number.isSafeInteger(result.delivered)) {
    return result.delivered < result.attempted;
  }
  return false;
}

function visualNeedsRetry(entry) {
  if (entry?.enabled !== true) return false;
  if (entry.ok !== true) return true;
  const result = entry.result;
  if (!result || typeof result !== "object") return false;
  if (result.skipped === true) return result.reason === "already_running";
  if (result.hasPending === true) return true;
  if (!Array.isArray(result.results)) return false;
  return result.results.some((item) => (
    item?.ok !== true
      ? item?.retryable !== false
      : item?.reconciliation?.complete !== true
  ));
}

function experienceConsolidationNeedsRetry(entry) {
  if (entry?.enabled !== true) return false;
  if (entry.ok !== true) return true;
  const result = entry.result;
  if (!result || typeof result !== "object") return false;
  // A failed reflection carries its own retry deadline in nextDueAt.
  return result.hasPending === true;
}

function environmentNeedsRetry(entry) {
  if(entry?.enabled!==true)return false;
  if(entry.ok!==true)return true;
  // Environmental attention is admitted after this wake's consolidation pass;
  // one more World pass must receive newly queued personal experience.
  return entry.result?.failed>0
    ||entry.result?.hasDue===true
    ||entry.result?.noticed>0;
}

function livedBoundaryNeedsRetry(entry){
  if(entry?.enabled!==true)return false;
  if(entry.ok!==true)return true;
  // An indexed queue with more genuinely due lives is earned work, not an
  // error streak. Normal due deadlines are handled by nextDueAt.
  return entry.result?.failed>0;
}

function contactOutreachNeedsRetry(entry) {
  if (entry?.enabled !== true) return false;
  if (entry.ok !== true) return true;
  const result = entry.result;
  if (!result || typeof result !== "object") return false;
  if (Number.isSafeInteger(result.failed) && result.failed > 0) return true;
  return result.hasPending === true;
}

export function worldReconciliationNeedsRetry(result) {
  if (!result || typeof result !== "object") return true;
  if (result.skipped === true) return result.reason === "already_running";
  return presentationNeedsRetry(result.presentation)
    || visualNeedsRetry(result.visualPublication)
    || experienceConsolidationNeedsRetry(result.experienceConsolidation)
    || contactOutreachNeedsRetry(result.contactOutreach)
    || livedBoundaryNeedsRetry(result.contactReception)
    || environmentNeedsRetry(result.environmentEvolution)
    || (result.socialOpportunity?.enabled===true&&result.socialOpportunity.ok!==true)
    || livedBoundaryNeedsRetry(result.livedBoundary)
    || livedBoundaryNeedsRetry(result.firstLife)
    || (result.appointments?.enabled===true&&result.appointments.ok!==true);
}

export function createWorldReconciliationProcess({
  presentationDelivery = null,
  visualPublicationProcess = null,
  experienceConsolidationProcess = null,
  contactOutreachProcess = null,
  contactReceptionProcess = null,
  environmentEvolutionProcess = null,
  socialOpportunityProcess = null,
  livedBoundaryProcess = null,
  firstLifeProcess = null,
  appointmentProcess = null,
  onError = null,
} = {}) {
  const delivery = optionalMethod("presentationDelivery", presentationDelivery, "deliverPending");
  let visual = optionalMethod("visualPublicationProcess", visualPublicationProcess, "runOnce");
  let consolidation = optionalMethod(
    "experienceConsolidationProcess",
    experienceConsolidationProcess,
    "runOnce",
  );
  let contactOutreach = optionalMethod(
    "contactOutreachProcess",
    contactOutreachProcess,
    "runOnce",
  );
  let contactReception=optionalMethod(
    "contactReceptionProcess",contactReceptionProcess,"runOnce",
  );
  let environmentEvolution=optionalMethod(
    "environmentEvolutionProcess",environmentEvolutionProcess,"runOnce",
  );
  let livedBoundary=optionalMethod("livedBoundaryProcess",livedBoundaryProcess,"runOnce");
  let firstLife=optionalMethod("firstLifeProcess",firstLifeProcess,"runOnce");
  let socialOpportunity=optionalMethod("socialOpportunityProcess",socialOpportunityProcess,"runOnce");
  let appointments=optionalMethod("appointmentProcess",appointmentProcess,"runOnce");
  if (onError !== null && typeof onError !== "function") {
    throw new TypeError("World reconciliation onError must be a function or null");
  }

  let running = false;

  async function isolated(kind, operation) {
    if (operation === null) return Object.freeze({ enabled: false, ok: true, result: null });
    try {
      const result = await operation();
      return Object.freeze({ enabled: true, ok: true, result });
    } catch (error) {
      const failure = errorRecord(error);
      await onError?.({ kind, ...failure }, error);
      return Object.freeze({ enabled: true, ok: false, result: null, error: failure });
    }
  }

  return Object.freeze({
    get running() { return running; },

    setVisualPublicationProcess(process) {
      visual = optionalMethod("visualPublicationProcess", process, "runOnce");
    },

    setExperienceConsolidationProcess(process) {
      consolidation = optionalMethod("experienceConsolidationProcess", process, "runOnce");
    },

    setContactOutreachProcess(process) {
      contactOutreach = optionalMethod("contactOutreachProcess", process, "runOnce");
    },

    setContactReceptionProcess(process){
      contactReception=optionalMethod("contactReceptionProcess",process,"runOnce");
    },

    setEnvironmentEvolutionProcess(process){
      environmentEvolution=optionalMethod("environmentEvolutionProcess",process,"runOnce");
    },

    setSocialOpportunityProcess(process){
      socialOpportunity=optionalMethod("socialOpportunityProcess",process,"runOnce");
    },

    setLivedBoundaryProcess(process){
      livedBoundary=optionalMethod("livedBoundaryProcess",process,"runOnce");
    },

    setFirstLifeProcess(process){
      firstLife=optionalMethod("firstLifeProcess",process,"runOnce");
    },

    setAppointmentProcess(process){
      appointments=optionalMethod("appointmentProcess",process,"runOnce");
    },

    async runOnce() {
      if (running) return Object.freeze({ skipped: true, reason: "already_running" });
      running = true;
      try {
        const presentation = await isolated(
          "genesis_presentation_delivery",
          delivery === null ? null : () => delivery.deliverPending(),
        );
        const visualPublication = await isolated(
          "thread_visual_publication",
          visual === null ? null : () => visual.runOnce(),
        );
        const experienceConsolidation = await isolated(
          "experience_consolidation",
          consolidation === null ? null : () => consolidation.runOnce(),
        );
        const contactOutreachResult = await isolated(
          "thread_contact_outreach",
          contactOutreach === null ? null : () => contactOutreach.runOnce(),
        );
        const contactReceptionResult=await isolated(
          "thread_contact_perception",
          contactReception===null?null:()=>contactReception.runOnce(),
        );
        const firstLifeResult=await isolated(
          "genesis_first_life",
          firstLife===null?null:()=>firstLife.runOnce(),
        );
        const livedBoundaryResult=await isolated(
          "lived_boundary_advance",
          livedBoundary===null?null:()=>livedBoundary.runOnce(),
        );
        // Per-work World processes inspect their own participants and defer
        // only unresolved scenes. Unrelated lives and Genesis first-life
        // cannot suspend an entire World's perception or social decisions.
        const environmentResult=await isolated(
          "world_environment_evolution",
          environmentEvolution===null?null:()=>environmentEvolution.runOnce(),
        );
        const socialResult=await isolated(
          "world_social_opportunity",
          socialOpportunity===null?null:()=>socialOpportunity.runOnce(),
        );
        // After lives are enacted: whether each came to an agreed meeting.
        const appointmentResult=await isolated(
          "thread_appointments",
          appointments===null?null:()=>appointments.runOnce(),
        );
        // Partial per-opportunity failures stay retryable and report through
        // the same injected boundary as other reconciliation failures.
        for(const failure of environmentResult.result?.results??[]){
          if(failure.outcome!=="failed")continue;
          const detail=errorRecord(new Error(failure.message));
          await onError?.({
            kind:"world_environment_opportunity",
            ...detail,
          },new Error(failure.message));
        }
        for(const attempt of socialResult.result?.results??[]){
          if(attempt.outcome!=="interrupted")continue;
          const error=new Error(attempt.message??"social opportunity interrupted");
          await onError?.({
            kind:"world_social_opportunity",...errorRecord(error),
          },error);
        }
        return Object.freeze({
          skipped: false,
          reason: null,
          presentation,
          visualPublication,
          experienceConsolidation,
          contactOutreach:contactOutreachResult,
          contactReception:contactReceptionResult,
          environmentEvolution:environmentResult,
          socialOpportunity:socialResult,
          livedBoundary:livedBoundaryResult,
          firstLife:firstLifeResult,
          appointments:appointmentResult,
        });
      } finally {
        running = false;
      }
    },
  });
}

export function createWorldReconciliationRuntime({
  infraDriver,
  process,
  scopeId = WORLD_RECONCILIATION_SCOPE_ID,
  intervalMs = 5_000,
  maxRetryMs = DEFAULT_MAX_RETRY_MS,
  now = Date.now,
  retryState = null,
  storage = null,
} = {}) {
  if (!process || typeof process.runOnce !== "function") {
    throw new TypeError("World reconciliation runtime requires process.runOnce()");
  }
  if (typeof scopeId !== "string" || scopeId.trim() === "") {
    throw new TypeError("World reconciliation scopeId is required");
  }
  assertIntervalMs("World reconciliation intervalMs", intervalMs);
  assertIntervalMs("World reconciliation maxRetryMs", maxRetryMs);
  if (maxRetryMs < intervalMs) throw new TypeError("World reconciliation maxRetryMs must be >= intervalMs");
  if (typeof now !== "function") throw new TypeError("World reconciliation now must be a function");
  if (retryState !== null && (
    typeof retryState?.get !== "function" || typeof retryState?.set !== "function"
  )) {
    throw new TypeError("World reconciliation retryState must be null or expose get() and set()");
  }
  const infra = requireInfraCapabilities(infraDriver, "scheduler");
  const ownedRetryStore = retryState === null
    ? openWorldReconciliationRetryStore(storage ?? { infraDriver, stateScopeId:scopeId })
    : null;
  const resolvedRetryState = retryState ?? Object.freeze({
    get:() => ownedRetryStore.get(scopeId),
    set:(value) => ownedRetryStore.set(scopeId, value),
  });

  async function retryStreak() {
    const value = await resolvedRetryState.get();
    if (!Number.isSafeInteger(value) || value < 0) {
      throw new TypeError("World reconciliation retry streak must be a non-negative integer");
    }
    return value;
  }

  async function setRetryStreak(value) {
    if (!Number.isSafeInteger(value) || value < 0) {
      throw new TypeError("World reconciliation retry streak must be a non-negative integer");
    }
    if(value===0&&await retryStreak()===0)return;
    await resolvedRetryState.set(value);
  }

  function retryDelayMs(streak) {
    const exponent = Math.min(streak, 16);
    return Math.min(maxRetryMs, intervalMs * (2 ** exponent));
  }

  async function scheduleAt(scheduledTimeMs) {
    const current = await infra.scheduler.get(scopeId);
    const currentIsStale = current !== null && current <= now();
    if (current === null || currentIsStale || scheduledTimeMs < current) {
      return infra.scheduler.schedule(scopeId, scheduledTimeMs);
    }
    return Object.freeze({ scopeId, scheduledTimeMs: current, existing: true });
  }

  // Work that fails waits for the backoff; work due later than now (a life's
  // next boundary, a consolidation deadline) is never postponed by it.
  async function scheduleRetry(dueLaterMs = null) {
    const streak = await retryStreak();
    const delayMs = retryDelayMs(streak);
    await setRetryStreak(streak + 1);
    await infra.scheduler.schedule(scopeId, dueLaterMs === null ? now() + delayMs : Math.min(now() + delayMs, dueLaterMs));
    return delayMs;
  }

  async function requestWake() {
    await setRetryStreak(0);
    return scheduleAt(now());
  }

  async function requestWakeAfter(delayMs) {
    if (!Number.isSafeInteger(delayMs) || delayMs < 0 || delayMs > 3_600_000) {
      throw new TypeError("World reconciliation delayMs must be an integer from 0 through 3600000");
    }
    await setRetryStreak(0);
    const current=await infra.scheduler.get(scopeId);
    if(current!==null&&current<=now()){
      return infra.scheduler.schedule(scopeId,now());
    }
    return scheduleAt(now() + delayMs);
  }

  async function runAndSettle() {
    // A separate LivedNow request can earn new World work while this pass
    // awaits cognition. Never cancel an alarm scheduled after this pass began.
    const alarmBefore=await infra.scheduler.get(scopeId);
    let result;
    try {
      result = await process.runOnce();
    } catch (error) {
      await scheduleRetry();
      throw error;
    }
    const deadlines=[
      result.experienceConsolidation?.result?.nextDueAt,
      result.environmentEvolution?.result?.nextDueAt,
      result.socialOpportunity?.result?.nextDueAt,
      result.livedBoundary?.result?.nextDueAt,
      result.firstLife?.result?.nextDueAt,
      result.contactReception?.result?.nextDueAt,
      result.appointments?.result?.nextDueAt,
    ].filter(Boolean).sort();
    const dueAt=deadlines[0]??null;
    if (worldReconciliationNeedsRetry(result)) {
      const dueLater=deadlines.map(Date.parse).filter(at=>Number.isFinite(at)&&at>now());
      const delayMs = await scheduleRetry(dueLater.length===0?null:dueLater[0]);
      return Object.freeze({ ...result, reconciliationPending: true, retryDelayMs: delayMs });
    }
    await setRetryStreak(0);
    if(dueAt!==null){
      const timestamp=Date.parse(dueAt);
      if(!Number.isFinite(timestamp))throw new TypeError("World environment next due time is invalid");
      await scheduleAt(Math.max(now(),timestamp));
    }else{
      const alarmAfter=await infra.scheduler.get(scopeId);
      if(alarmAfter!==null&&alarmAfter!==alarmBefore){
        return Object.freeze({
          ...result,reconciliationPending:true,retryDelayMs:null,
          nextWakeAt:new Date(alarmAfter).toISOString(),
        });
      }
      await infra.scheduler.cancel(scopeId);
    }
    return Object.freeze({
      ...result,reconciliationPending:dueAt!==null,retryDelayMs:null,
      nextWakeAt:dueAt,
    });
  }

  async function ensureScheduled() {
    const existing = await infra.scheduler.get(scopeId);
    return Object.freeze({
      scopeId,
      scheduledTimeMs: existing,
      existing: existing !== null,
      quiescent: existing === null,
    });
  }

  return Object.freeze({
    scopeId,
    ensureScheduled,
    requestWake,
    requestWakeAfter,
    requestWakeAt:async(scheduledTimeMs)=>{
      if(!Number.isSafeInteger(scheduledTimeMs)||scheduledTimeMs<0)
        throw new TypeError("World reconciliation scheduledTimeMs is invalid");
      await setRetryStreak(0);
      const existing=await infra.scheduler.get(scopeId);
      if(existing!==null&&existing<=now()){
        return infra.scheduler.schedule(scopeId,now());
      }
      return scheduleAt(scheduledTimeMs);
    },
    runNow: runAndSettle,
    handleWake: runAndSettle,
    // An operator's pause (a whole-World copy is read while it lasts): the
    // alarm is cancelled and nothing else, so a wake resumes the World.
    pause: async () => {
      await setRetryStreak(0);
      return infra.scheduler.cancel(scopeId);
    },
    // The end of this runtime (shutdown): its retry store closes, so it can
    // never be woken again; a live World is paused, never stopped.
    stop: async () => {
      await setRetryStreak(0);
      const cancelled = await infra.scheduler.cancel(scopeId);
      ownedRetryStore?.close();
      return cancelled;
    },
  });
}
