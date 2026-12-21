// Role in Fibre: ADR-0053 civil-identity birthDate re-issue, age-anchor gate,
// FID revision N+1 orchestration, and continuity verification for pilot re-genesis.
// Keeps threadId, FIN, registrationId, name, sex, and genome byte-identical while
// updating birthDate, admitting an age-conditioned portrait when shifted away from
// canonical age 25, and superseding the active FID credential cleanly.
const CANONICAL_PORTRAIT_AGE = 25;
const DEFAULT_AGE_TOLERANCE_YEARS = 4;
const EXISTING_ANCHOR_MATCH_YEARS = 2;

function isLeapYear(year) {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

function exactAgeYearsAt(birthDate, isoAt) {
  const bMatch = /^(\d{4})-(\d{2})-(\d{2})$/u.exec(String(birthDate ?? ""));
  const atDate = new Date(isoAt);
  if (!bMatch || !Number.isFinite(atDate.getTime())) return null;
  const by = Number(bMatch[1]);
  const bm = Number(bMatch[2]);
  const bd = Number(bMatch[3]);
  const ay = atDate.getUTCFullYear();
  const am = atDate.getUTCMonth() + 1;
  const ad = atDate.getUTCDate();
  let age = ay - by;
  if (am < bm || (am === bm && ad < bd)) age -= 1;
  return age;
}

// Derive a deterministic YYYY-MM-DD birthDate matching `entryAge` at `reGenesisAt`
// while preserving the Thread's existing calendar month and day whenever possible.
export function deriveReGenesisBirthDate({ priorBirthDate = null, entryAge, reGenesisAt } = {}) {
  const age = Math.trunc(Number(entryAge));
  if (!Number.isSafeInteger(age) || age < 18 || age > 45) {
    throw new TypeError(`re-genesis entryAge must be an integer in 18..45 (got ${entryAge})`);
  }
  const at = new Date(reGenesisAt);
  if (!Number.isFinite(at.getTime())) {
    throw new TypeError("reGenesisAt must be an ISO-8601 UTC timestamp");
  }
  const match = /^(\d{4})-(\d{2})-(\d{2})$/u.exec(String(priorBirthDate ?? ""));
  const month = match ? Number(match[2]) : at.getUTCMonth() + 1;
  const rawDay = match ? Number(match[3]) : Math.min(28, at.getUTCDate());
  const atYear = at.getUTCFullYear();
  const atMonth = at.getUTCMonth() + 1;
  const atDay = at.getUTCDate();

  // If the birthday has not yet occurred in `atYear`, the person was born one year earlier.
  const birthdayAlreadyPassed = month < atMonth || (month === atMonth && rawDay <= atDay);
  const birthYear = atYear - age - (birthdayAlreadyPassed ? 0 : 1);
  const day = month === 2 && rawDay === 29 && !isLeapYear(birthYear) ? 28 : rawDay;
  const derived = `${String(birthYear).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;

  if (exactAgeYearsAt(derived, reGenesisAt) !== age) {
    throw new Error(`derived birthDate ${derived} did not match entryAge ${age} at ${reGenesisAt}`);
  }
  return derived;
}

// Decide whether an age-conditioned visual anchor must be generated & admitted
// before re-issuing the FID card (ADR-0053 §5). Ages 21–29 stay on the canonical
// 25-year portrait; ages <=20 or >=30 require an anchor unless one already exists.
export function needsAgeAnchorForEntryAge({
  entryAge,
  existingAnchorAges = [],
  canonicalAge = CANONICAL_PORTRAIT_AGE,
  toleranceYears = DEFAULT_AGE_TOLERANCE_YEARS,
} = {}) {
  const age = Math.trunc(Number(entryAge));
  if (!Number.isSafeInteger(age) || age < 18 || age > 45) {
    throw new TypeError(`entryAge must be an integer in 18..45 (got ${entryAge})`);
  }
  if (Math.abs(age - canonicalAge) <= toleranceYears) {
    return Object.freeze({ required: false, reason: "within_canonical_25_window", targetAgeYears: null });
  }
  const existing = (Array.isArray(existingAnchorAges) ? existingAnchorAges : [])
    .map(Number)
    .filter(Number.isFinite);
  const matched = existing.find((a) => Math.abs(a - age) <= EXISTING_ANCHOR_MATCH_YEARS) ?? null;
  if (matched !== null) {
    return Object.freeze({ required: false, reason: "existing_age_anchor_covers_age", targetAgeYears: matched });
  }
  return Object.freeze({ required: true, reason: "age_shifted_from_canonical_25", targetAgeYears: age });
}

export function planPilotReGenesisCivilReissue({
  thread,
  entryAge,
  reGenesisAt,
  priorFid = null,
  existingAnchorAges = [],
} = {}) {
  if (!thread || typeof thread.threadId !== "string" || !thread.threadId.trim()) {
    throw new TypeError("planPilotReGenesisCivilReissue requires thread.threadId");
  }
  const newBirthDate = deriveReGenesisBirthDate({
    priorBirthDate: thread.birthDate ?? null,
    entryAge,
    reGenesisAt,
  });
  const ageAnchor = needsAgeAnchorForEntryAge({ entryAge, existingAnchorAges });
  const keyBase = `pilot_re_genesis:${thread.threadId}:${newBirthDate}`;
  const preservedCivil = Object.freeze({
    threadId: thread.threadId,
    fibreIdentityNumber: thread.fibreIdentityNumber ?? null,
    registrationId: thread.registrationId ?? null,
    name: thread.name ?? null,
    sex: thread.sex ?? null,
    genomeDigest: thread.genomeDigest ?? null,
  });

  return Object.freeze({
    threadId: thread.threadId,
    reGenesisAt,
    entryAge: Math.trunc(Number(entryAge)),
    priorBirthDate: thread.birthDate ?? null,
    newBirthDate,
    preservedCivil,
    priorFid: priorFid === null ? null : Object.freeze({
      credentialId: priorFid.credentialId,
      revision: Number(priorFid.revision),
    }),
    ageAnchor,
    operationKeys: Object.freeze({
      worldIdentity: `${keyBase}:world_identity`,
      presentationProjection: `${keyBase}:presentation_projection`,
      ageAnchor: ageAnchor.required ? `${keyBase}:age_anchor_${ageAnchor.targetAgeYears}` : null,
      fidReissue: `${keyBase}:fid_reissue`,
    }),
    steps: Object.freeze([
      "update_world_birth_date",
      "project_presentation_birth_date",
      ...(ageAnchor.required ? ["admit_visual_age_anchor"] : []),
      "reissue_fid_revision",
      "verify_continuity",
    ]),
  });
}

export function verifyReGenesisCivilContinuity({ plan, observed } = {}) {
  const issues = [];
  const p = plan.preservedCivil;
  for (const field of ["threadId", "fibreIdentityNumber", "registrationId", "name", "sex", "genomeDigest"]) {
    if (p[field] !== null && observed?.[field] !== p[field]) {
      issues.push(`preserved civil field ${field} drifted (${p[field]} -> ${observed?.[field]})`);
    }
  }
  if (observed?.worldBirthDate !== plan.newBirthDate) {
    issues.push(`world birthDate mismatch (${observed?.worldBirthDate} !== ${plan.newBirthDate})`);
  }
  if (observed?.presentationBirthDate !== plan.newBirthDate) {
    issues.push(`presentation birthDate mismatch (${observed?.presentationBirthDate} !== ${plan.newBirthDate})`);
  }
  if (observed?.fidBirthDate !== plan.newBirthDate) {
    issues.push(`FID card birthDate mismatch (${observed?.fidBirthDate} !== ${plan.newBirthDate})`);
  }
  if (plan.priorFid !== null) {
    const expectedRev = plan.priorFid.revision + 1;
    if (Number(observed?.fidRevision) !== expectedRev) {
      issues.push(`FID revision expected ${expectedRev}, got ${observed?.fidRevision}`);
    }
    if (observed?.fidSupersedesCredentialId !== plan.priorFid.credentialId) {
      issues.push(`FID supersedesCredentialId must equal prior ${plan.priorFid.credentialId}`);
    }
  }
  if (plan.ageAnchor.required && observed?.admittedAgeAnchorRef == null) {
    issues.push(`required visual age anchor for age ${plan.ageAnchor.targetAgeYears} was not admitted`);
  }
  return Object.freeze({ ok: issues.length === 0, issues: Object.freeze(issues) });
}

export async function executePilotReGenesisCivilReissue({
  plan,
  worldIdentityUpdater,
  presentationProjector,
  ageAnchorEnsurer = null,
  fidReissuer,
  continuityReader,
} = {}) {
  if (!plan) throw new TypeError("plan is required");
  if (typeof worldIdentityUpdater !== "function") throw new TypeError("worldIdentityUpdater is required");
  if (typeof presentationProjector !== "function") throw new TypeError("presentationProjector is required");
  if (typeof fidReissuer !== "function") throw new TypeError("fidReissuer is required");
  if (typeof continuityReader !== "function") throw new TypeError("continuityReader is required");

  const executed = [];

  // 1. Update civil birthDate in World Kernel through append-only identity event.
  await worldIdentityUpdater({
    threadId: plan.threadId,
    operationKey: plan.operationKeys.worldIdentity,
    birthDate: plan.newBirthDate,
  });
  executed.push("update_world_birth_date");

  // 2. Sync updated birthDate into Thread Presentation before anchor/FID cut.
  await presentationProjector({
    threadId: plan.threadId,
    operationKey: plan.operationKeys.presentationProjection,
    birthDate: plan.newBirthDate,
  });
  executed.push("project_presentation_birth_date");

  // 3. When age shifts far from canonical 25, admit age-conditioned visual anchor BEFORE FID cut.
  let admittedAgeAnchor = null;
  if (plan.ageAnchor.required) {
    if (typeof ageAnchorEnsurer !== "function") {
      throw new Error(`age anchor for age ${plan.ageAnchor.targetAgeYears} is required before FID re-issue`);
    }
    admittedAgeAnchor = await ageAnchorEnsurer({
      threadId: plan.threadId,
      targetAgeYears: plan.ageAnchor.targetAgeYears,
      operationKey: plan.operationKeys.ageAnchor,
    });
    if (!admittedAgeAnchor?.admitted || !admittedAgeAnchor?.objectRef) {
      throw new Error(`age anchor for age ${plan.ageAnchor.targetAgeYears} was not admitted; blocking FID re-issue`);
    }
    executed.push("admit_visual_age_anchor");
  }

  // 4. Cut FID revision N+1 superseding the prior active credential and project publicly.
  const fidResult = await fidReissuer({
    threadId: plan.threadId,
    idempotencyKey: plan.operationKeys.fidReissue,
    mode: "reissue",
    canonicalReferenceObjectRef: admittedAgeAnchor?.objectRef ?? null,
  });
  if (!fidResult?.complete) {
    throw new Error(`FID re-issue did not complete cleanly (state=${fidResult?.state ?? "unknown"})`);
  }
  executed.push("reissue_fid_revision");

  // 5. Verify full end-to-end civil & credential continuity.
  const observed = await continuityReader({
    threadId: plan.threadId,
    fidResult,
    admittedAgeAnchor,
  });
  const continuity = verifyReGenesisCivilContinuity({ plan, observed });
  executed.push("verify_continuity");
  if (!continuity.ok) {
    throw new Error(`pilot re-genesis civil continuity check failed: ${continuity.issues.join("; ")}`);
  }

  return Object.freeze({
    threadId: plan.threadId,
    newBirthDate: plan.newBirthDate,
    entryAge: plan.entryAge,
    executedSteps: Object.freeze(executed),
    admittedAgeAnchor,
    fid: fidResult.credential ?? null,
    continuity,
  });
}
