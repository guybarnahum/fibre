// Pure model for /lab/rehearsals: offline world:fast-forward A/B analysis,
// Spearman rank correlation (rho), and G5.1 gate evaluation (c2fd7f1).

const round2 = (value) => Math.round(value * 100) / 100;

function averageRanks(values) {
  const indexed = values.map((value, index) => ({ value, index })).sort((a, b) => a.value - b.value);
  const ranks = new Array(values.length);
  for (let i = 0; i < indexed.length;) {
    let j = i;
    while (j + 1 < indexed.length && indexed[j + 1].value === indexed[i].value) j += 1;
    const avg = (i + j) / 2 + 1;
    for (let k = i; k <= j; k += 1) ranks[indexed[k].index] = avg;
    i = j + 1;
  }
  return ranks;
}

export function spearmanRho(xs, ys) {
  if (!Array.isArray(xs) || !Array.isArray(ys) || xs.length !== ys.length || xs.length < 3) return null;
  const rx = averageRanks(xs);
  const ry = averageRanks(ys);
  const mx = rx.reduce((a, b) => a + b, 0) / rx.length;
  const my = ry.reduce((a, b) => a + b, 0) / ry.length;
  let num = 0, dx2 = 0, dy2 = 0;
  for (let i = 0; i < rx.length; i += 1) {
    const dx = rx[i] - mx;
    const dy = ry[i] - my;
    num += dx * dy;
    dx2 += dx * dx;
    dy2 += dy * dy;
  }
  if (dx2 === 0 || dy2 === 0) return null;
  return round2(num / Math.sqrt(dx2 * dy2));
}

export const REHEARSAL_METRICS = Object.freeze([
  Object.freeze({ key: "busyPublicPct", label: "Busy-public time (%)", unit: "pp", lowerPreferredForSensitive: true }),
  Object.freeze({ key: "homePct", label: "Home share (%)", unit: "pp", guardrailMax: 70 }),
  Object.freeze({ key: "hoursAmongPeople", label: "Hours among people (no talk)", unit: "h" }),
  Object.freeze({ key: "topVenuePct", label: "Top-venue share (%)", unit: "pp" }),
]);

export function normalizeChainAudit(raw) {
  if (!raw || typeof raw !== "object") return null;
  const findings = (Array.isArray(raw.findings) ? raw.findings : []).map((f) => Object.freeze({
    severity: String(f.severity ?? "YELLOW").toUpperCase() === "RED" ? "RED" : "YELLOW",
    classification: String(f.classification ?? "Finding"),
    link: String(f.link ?? "Chain"),
    message: String(f.message ?? ""),
  }));
  const coupling = (Array.isArray(raw.coupling) ? raw.coupling : []).map((c) => Object.freeze({
    line: String(c.line ?? ""),
    presentN: Number(c.presentN ?? 0),
    absentN: Number(c.absentN ?? 0),
    quietWithPct: round2(Number(c.quietWithPct ?? 0)),
    quietWithoutPct: round2(Number(c.quietWithoutPct ?? 0)),
    liftPp: round2(Number(c.liftPp ?? 0)),
  }));
  const topHexJobs = (Array.isArray(raw.topHexJobs) ? raw.topHexJobs : []).map((j) => Object.freeze({
    job: String(j.job ?? "unknown"),
    calls: Number(j.calls ?? 0),
    opaqueIdPct: round2(Number(j.opaqueIdPct ?? 0)),
  }));
  return Object.freeze({
    redCount: Number(raw.redCount ?? findings.filter((f) => f.severity === "RED").length),
    yellowCount: Number(raw.yellowCount ?? findings.filter((f) => f.severity === "YELLOW").length),
    liveTurns: Number(raw.liveTurns ?? 0),
    glances: Number(raw.glances ?? 0),
    avgBodyLines: round2(Number(raw.avgBodyLines ?? 0)),
    findings: Object.freeze(findings),
    coupling: Object.freeze(coupling),
    topHexJobs: Object.freeze(topHexJobs),
  });
}

export function normalizeRehearsalReport(raw) {
  if (!raw || typeof raw !== "object") throw new TypeError("Rehearsal report must be a JSON object");
  const rawThreads = Array.isArray(raw.threads) ? raw.threads : [];
  if (rawThreads.length === 0) throw new TypeError("Rehearsal report must contain a non-empty threads array");

  const threads = rawThreads.map((entry) => {
    const control = entry.control ?? {};
    const treatment = entry.treatment ?? {};
    const delta = {};
    for (const metric of REHEARSAL_METRICS) {
      const c = typeof control[metric.key] === "number" ? control[metric.key] : null;
      const t = typeof treatment[metric.key] === "number" ? treatment[metric.key] : null;
      delta[metric.key] = c !== null && t !== null ? round2(t - c) : (typeof entry.delta?.[metric.key] === "number" ? round2(entry.delta[metric.key]) : null);
    }
    const sensitive = Boolean(entry.crowdSensitive ?? entry.sensitive ?? ["reduced_motion", "space"].includes(entry.sensoryDirection));
    return Object.freeze({
      threadId: String(entry.threadId ?? entry.id ?? entry.name),
      name: String(entry.name ?? entry.threadId ?? "Thread"),
      sensoryDirection: entry.sensoryDirection ?? null,
      socialOrientation: entry.socialOrientation ?? null,
      crowdSensitive: sensitive,
      ambientCompany: Boolean(entry.ambientCompany ?? entry.socialOrientation === "ambient_company"),
      sensoryPress: typeof entry.sensoryPress === "number" ? round2(entry.sensoryPress) : null,
      control: Object.freeze({ ...control }),
      treatment: Object.freeze({ ...treatment }),
      delta: Object.freeze(delta),
      runSpread: entry.runSpread ?? null,
    });
  }).sort((a, b) => Number(b.crowdSensitive) - Number(a.crowdSensitive)
    || (b.sensoryPress ?? -1) - (a.sensoryPress ?? -1)
    || a.name.localeCompare(b.name));

  const paired = threads.filter((t) => t.sensoryPress !== null && t.delta.busyPublicPct !== null);
  const computedRho = typeof raw.rho === "number"
    ? round2(raw.rho)
    : spearmanRho(paired.map((t) => t.sensoryPress), paired.map((t) => t.delta.busyPublicPct));

  const sensitiveShifts = threads.filter((t) => t.crowdSensitive && t.delta.busyPublicPct !== null).map((t) => t.delta.busyPublicPct);
  const otherShifts = threads.filter((t) => !t.crowdSensitive && t.delta.busyPublicPct !== null).map((t) => t.delta.busyPublicPct);
  const sensitiveMeanShift = sensitiveShifts.length
    ? round2(sensitiveShifts.reduce((a, b) => a + b, 0) / sensitiveShifts.length) : null;
  const otherMeanShift = otherShifts.length
    ? round2(otherShifts.reduce((a, b) => a + b, 0) / otherShifts.length) : null;

  const maxHomeTreatment = threads.reduce((max, t) => Math.max(max, Number(t.treatment.homePct ?? 0)), 0);
  const guardrails = Object.freeze({
    maxHomePct: round2(maxHomeTreatment),
    homeOk: maxHomeTreatment <= 70,
    crossTemperamentDropPct: raw.guardrails?.crossTemperamentDropPct ?? null,
    crossTemperamentOk: raw.guardrails?.crossTemperamentDropPct === undefined || raw.guardrails?.crossTemperamentDropPct === null
      ? null : Number(raw.guardrails.crossTemperamentDropPct) <= 25,
    topVenueOk: raw.guardrails?.topVenueOk ?? null,
    clockLeaks: Number(raw.meta?.clockLeaks ?? raw.guardrails?.clockLeaks ?? 0),
    collisionLoops: Number(raw.meta?.collisionLoops ?? raw.guardrails?.collisionLoops ?? 0),
  });

  // G5.1 gate from c2fd7f1:
  // Primary: crowd-sensitive lose >= 5 pp (shift <= -5), others |shift| <= 2 pp, rho <= -0.5, guardrails hold.
  // Falsified: crowd-sensitive shift > -2 pp (lost < 2 pp) OR rho > -0.2 OR home > 70%.
  let verdict = raw.verdict ?? "inconclusive";
  if (!raw.verdict) {
    const falsified = (sensitiveMeanShift !== null && sensitiveMeanShift > -2)
      || (computedRho !== null && computedRho > -0.2)
      || !guardrails.homeOk
      || guardrails.crossTemperamentOk === false;
    const passed = !falsified
      && sensitiveMeanShift !== null && sensitiveMeanShift <= -5
      && (otherMeanShift === null || Math.abs(otherMeanShift) <= 2)
      && computedRho !== null && computedRho <= -0.5;
    verdict = falsified ? "falsified" : passed ? "pass" : "inconclusive";
  }

  const chainAudit = normalizeChainAudit(raw.chainAudit ?? null);
  const controlChainAudit = normalizeChainAudit(raw.controlChainAudit ?? null);
  const chainAuditDelta = chainAudit && controlChainAudit
    ? Object.freeze({
      redDelta: chainAudit.redCount - controlChainAudit.redCount,
      yellowDelta: chainAudit.yellowCount - controlChainAudit.yellowCount,
    })
    : null;

  return Object.freeze({
    id: String(raw.id ?? raw.runId ?? "rehearsal-ab"),
    title: String(raw.title ?? "World Rehearsal A/B"),
    createdAt: raw.createdAt ?? raw.asOf ?? null,
    gitSha: raw.gitSha ?? raw.meta?.gitSha ?? null,
    days: raw.days ?? raw.meta?.days ?? null,
    runsPerArm: raw.runsPerArm ?? raw.meta?.runsPerArm ?? null,
    costUsd: raw.costUsd ?? raw.meta?.costUsd ?? null,
    treatmentSwitch: raw.treatmentSwitch ?? raw.meta?.treatmentSwitch ?? "sensory_load",
    threads: Object.freeze(threads),
    rho: computedRho,
    sensitiveMeanShift,
    otherMeanShift,
    guardrails,
    verdict,
    chainAudit,
    controlChainAudit,
    chainAuditDelta,
    societyBundle: raw.societyBundle ?? raw.society ?? null,
    goalScore: raw.goalScore ?? null,
  });
}
