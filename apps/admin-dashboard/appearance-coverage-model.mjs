export const EYE_ALIGNMENT_STEPS = Object.freeze([
  Object.freeze({ key: "beforeLeft", side: "before", eye: "L", label: "Before · click the image-left eye" }),
  Object.freeze({ key: "beforeRight", side: "before", eye: "R", label: "Before · click the image-right eye" }),
  Object.freeze({ key: "afterLeft", side: "after", eye: "L", label: "After · click the image-left eye" }),
  Object.freeze({ key: "afterRight", side: "after", eye: "R", label: "After · click the image-right eye" }),
]);

export function human(value) {
  return String(value ?? "")
    .replace(/([a-z0-9])([A-Z])/gu, "$1 $2")
    .replace(/[_-]+/gu, " ")
    .replace(/\b\w/gu, (char) => char.toUpperCase());
}

export function coverageTone(value) {
  return value === "missing" || value === "fallback"
    ? "bad"
    : value === "broad" || value === "partial"
      ? "warn"
      : "good";
}

export function experimentStatus(status) {
  if (status === "completed") return { label: "Experiment Defined", tone: "good", active: false };
  if (status === "failed") return { label: "Experiment Failed", tone: "bad", active: false };
  if (status === "running") return { label: "Experiment Running", tone: "warn", active: true };
  if (status === "queued") return { label: "Experiment Queued", tone: "warn", active: true };
  return { label: human(status ?? "unknown"), tone: "", active: false };
}

export function visualStatus(status) {
  if (!status) return null;
  if (status === "completed") return { label: "Images Generated", tone: "good", active: false };
  if (status === "failed") return { label: "Image Generation Failed", tone: "bad", active: false };
  if (["queued", "running"].includes(status)) return { label: "Generating Images", tone: "warn", active: true };
  return { label: human(status), tone: "", active: false };
}

export function reviewStatus(review) {
  if (review?.decision === "open") return { label: "Review Open", tone: "warn", active: false };
  if (review?.decision === "supports_candidate") return { label: "Accepted", tone: "good", active: false };
  if (review?.decision === "reject") return { label: "Rejected", tone: "bad", active: false };
  if (review?.decision === "inconclusive") return { label: "Inconclusive", tone: "warn", active: false };
  return null;
}

export function experimentSummary(experiment) {
  const summary = experiment?.summary ?? {};
  const bits = [];
  if (Number.isInteger(summary.people)) bits.push(`${summary.people} people`);
  if (Number.isInteger(summary.warnings)) bits.push(`${summary.warnings} warning${summary.warnings === 1 ? "" : "s"}`);
  if (Number.isInteger(summary.images) && summary.images > 0) bits.push(`${summary.images} portraits`);
  return bits.join(" · ") || "No summary yet";
}

export function experimentReportUrl(experimentId) {
  return `/api/appearance/experiments/${encodeURIComponent(experimentId)}/report`;
}

export function numericalExperimentReportUrl(experimentId) {
  return `${experimentReportUrl(experimentId)}?kind=numerical`;
}

export function visualProgress(experiment) {
  if (!experiment?.visual) return null;
  const sampleSize = Number.isInteger(experiment.visual.sampleSize) && experiment.visual.sampleSize > 0
    ? experiment.visual.sampleSize
    : 4;
  const images = Array.isArray(experiment.images) ? experiment.images : [];
  const geometry = images.filter((image) => image?.role === "geometry").length;
  const portraits = images.filter((image) => image?.role === "portrait").length;
  return Object.freeze({
    sampleSize,
    geometry,
    portraits,
    completed: geometry + portraits,
    total: sampleSize * 2,
  });
}

export function parseShadowObject(text, name) {
  let value;
  try {
    value = JSON.parse(text || "{}");
  } catch {
    throw new Error(`${name} must be valid JSON`);
  }
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error(`${name} must be a JSON object`);
  }
  return value;
}

export function normalizeImportedShadowProposal(raw, baseExperiment = null) {
  let value = raw;
  if (typeof value === "string") {
    try {
      value = JSON.parse(value);
    } catch {
      throw new Error("Refinement import must be valid JSON");
    }
  }
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("Refinement import must be a JSON object");
  }
  const expectedPopulation = baseExperiment?.summary?.referencePopulation ?? null;
  const expectedExperiment = baseExperiment?.experimentId ?? null;
  if (value.referencePopulation && expectedPopulation && value.referencePopulation !== expectedPopulation) {
    throw new Error(`Refinement JSON targets ${value.referencePopulation}, not ${expectedPopulation}`);
  }
  if (value.baseExperimentId && expectedExperiment && value.baseExperimentId !== expectedExperiment) {
    throw new Error("Refinement JSON targets a different baseline experiment");
  }
  const evidence = Array.isArray(value.evidence)
    ? value.evidence.map((item) => String(item).trim()).filter(Boolean)
    : typeof value.evidence === "string"
      ? value.evidence.split("\n").map((item) => item.trim()).filter(Boolean)
      : [];
  return Object.freeze({
    rationale: typeof value.rationale === "string" ? value.rationale : "",
    evidence,
    values: value.values ?? {},
    variation: value.variation ?? {},
  });
}

export function comparisonNumber(value, { integer = false } = {}) {
  if (!Number.isFinite(value)) return "—";
  if (integer) return String(Math.round(value));
  const rounded = Math.round(value * 1000) / 1000;
  return Object.is(rounded, -0) ? "0" : String(rounded);
}

export function comparisonDelta(before, after, { integer = false } = {}) {
  if (!Number.isFinite(before) || !Number.isFinite(after)) return { text: "—", different: false };
  const delta = after - before;
  const different = integer ? delta !== 0 : Math.abs(delta) >= 0.0005;
  if (!different) return { text: "0", different: false };
  const value = integer ? Math.round(delta) : Math.round(delta * 1000) / 1000;
  return { text: `${value > 0 ? "+" : ""}${value}`, different: true };
}

export function visualComparisonSampleSize(comparisonState, baseline, shadow) {
  if (
    comparisonState?.sameCohort !== true
    || baseline?.visual?.status !== "completed"
    || shadow?.visual?.status !== "completed"
  ) return 0;
  const baselineSize = Number(baseline.visual?.sampleSize ?? baseline.visual?.summary?.sampleSize);
  const shadowSize = Number(shadow.visual?.sampleSize ?? shadow.visual?.summary?.sampleSize);
  if (!Number.isInteger(baselineSize) || baselineSize < 1 || baselineSize !== shadowSize) return 0;
  return baselineSize;
}

export function comparisonImageUrl(experimentId, ordinal, role) {
  return `/api/appearance/experiments/${encodeURIComponent(experimentId)}/image/${String(ordinal).padStart(3, "0")}/${role}`;
}

export function eyeAlignmentAvailability(comparisonState) {
  const changes = comparisonState?.changes ?? [];
  if (changes.some((change) => change?.kind === "variation")) {
    return Object.freeze({
      allowed: false,
      reason: "Eye alignment is disabled when variation changes because scale normalization could hide real phenotype spread.",
    });
  }
  if (changes.some((change) => change?.parameter === "eyeSpacing")) {
    return Object.freeze({
      allowed: false,
      reason: "Eye alignment is disabled because eyeSpacing is itself part of this refinement.",
    });
  }
  return Object.freeze({ allowed: true, reason: null });
}

export function adoptionTone(state) {
  if (state === "converged") return "good";
  if (state === "affected" || state === "admission_required") return "warn";
  if (state === "superseded") return "neutral";
  return "neutral";
}

export function adoptionLabel(state) {
  if (state === "admission_required") return "Admission required";
  if (state === "affected") return "Affected";
  if (state === "superseded") return "Superseded";
  if (state === "converged") return "A5 complete";
  return human(state);
}

export function adoptionEvidence(adoption, observedAt = new Date().toISOString()) {
  return Object.freeze({
    contract: "fibre-population-lab-adoption-evidence-v0.1",
    experimentId: adoption.experimentId,
    referencePopulation: adoption.referencePopulation,
    fromVersion: adoption.fromVersion,
    toVersion: adoption.toVersion,
    currentVersion: adoption.currentVersion,
    projectedThreadIds: adoption.projectedThreadIds,
    projectedThreadCount: adoption.projectedThreadCount,
    remainingThreadIds: adoption.remainingThreadIds,
    remainingThreadCount: adoption.remainingThreadCount,
    state: adoption.state,
    observedAt,
  });
}

export function historyChanges(version) {
  const values = Object.entries(version?.changes?.values ?? {})
    .map(([key, value]) => `${key} ${comparisonNumber(value)}`);
  const variation = Object.entries(version?.changes?.variation ?? {})
    .map(([key, value]) => `${key} ${comparisonNumber(value)}`);
  return [...values, ...variation];
}

export function chainText(calibration) {
  const chain = calibration?.dependencyChain;
  if (!Array.isArray(chain) || chain.length === 0) return "—";
  return chain.map(({ id, version }) => `${id}@${version}`).join(" → ");
}

export function actionSpec(kind, hole, requestedAt = new Date().toISOString()) {
  return Object.freeze({
    contract: "fibre-population-lab-action-v0.1",
    action: kind,
    coverageKey: hole.key,
    referencePopulation: hole.referencePopulation,
    coverage: hole.coverage,
    populations: hole.populations,
    threadIds: hole.threadIds,
    places: hole.places,
    calibration: hole.calibration,
    requestedAt,
  });
}

export function isRecalibrationCandidate(candidate) {
  return (candidate?.reasons ?? [candidate?.reason]).some((reason) =>
    reason === "dependency_snapshot_missing" || reason === "calibration_dependencies_changed"
  );
}

export function migrationReason(candidate) {
  if (candidate.reason === "dependency_snapshot_missing") {
    return "Stored calibration dependency snapshot is missing.";
  }
  if (candidate.reason === "calibration_dependencies_changed") {
    return "One or more stored calibration dependencies differ from the current resolved chain.";
  }
  return human(candidate.reason);
}

export function migrationOrigin(candidate) {
  const labels = candidate?.physicalOrigins?.summary;
  return Array.isArray(labels) && labels.length > 0 ? labels.join(" · ") : "Recorded physical ancestry";
}

export function mergePendingMigrationCandidates(snapshot, pendingMigrations) {
  const merged = new Map(
    (snapshot?.migrationCandidates ?? [])
      .filter(isRecalibrationCandidate)
      .map((candidate) => [candidate.threadId, candidate]),
  );
  if (pendingMigrations) {
    for (const [threadId, entry] of pendingMigrations) {
      if (!merged.has(threadId) && entry?.candidate) merged.set(threadId, entry.candidate);
    }
  }
  return [...merged.values()].sort((a, b) => (a.threadName ?? a.threadId).localeCompare(b.threadName ?? b.threadId));
}

export function defaultMigrationInputFromFields(fields) {
  const input = {};
  for (const field of fields ?? []) {
    if (typeof field?.name !== "string" || field.name === "") continue;
    if (field.default !== undefined && field.default !== null && String(field.default) !== "") {
      input[field.name] = field.default;
      continue;
    }
    if (field.required === true) {
      throw new Error(`Migration requires operator input: ${field.label ?? field.name}`);
    }
  }
  return input;
}

export function appearanceCoverageTopSummaryFromSnapshot(payload) {
  return Object.freeze({
    holes: payload?.holes?.length ?? 0,
    migrations: (payload?.migrationCandidates ?? []).filter(isRecalibrationCandidate).length,
    lineages: payload?.lineageCount ?? 0,
  });
}
