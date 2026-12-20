// Role in Fibre: Work Market Verifiable CV projector (`buildWorkerCv`, ADR-0048).
// Computes a Thread's cryptographically verifiable "experience-age" CV strictly
// from append-only contracts, deliverables, and buyer outcomes — never wall-clock
// age, never private rationale, and never artificial capability tiers.
import { assertActorRef, sha256Digest } from "#core/src/economic-contracts.mjs";

export function buildWorkerCv(database, actorRef, { recentLimit = 12 } = {}) {
  const normalizedActor = assertActorRef("workerCv actorRef", actorRef);
  const bounded = Math.max(1, Math.min(24, Number(recentLimit) || 12));

  const contractRow = database.prepare(`
    SELECT COUNT(*) AS n, MIN(accepted_at) AS first_at
    FROM work_contracts
    WHERE actor_ref=?
  `).get(normalizedActor);
  const contractsAccepted = Number(contractRow?.n ?? 0);
  const firstContractAt = contractRow?.first_at ?? null;

  const subcontractRow = database.prepare(`
    SELECT COUNT(*) AS n
    FROM work_contracts
    WHERE buyer_ref=? AND parent_contract_id IS NOT NULL
  `).get(normalizedActor);
  const subcontractsManaged = Number(subcontractRow?.n ?? 0);

  const outcomeRows = database.prepare(`
    SELECT
      o.contract_id,
      o.deliverable_id,
      o.buyer_ref,
      o.verdict,
      o.recorded_at,
      o.record_digest AS outcome_digest,
      json_extract(o.record_json, '$.onTime') AS on_time,
      c.offer_digest,
      off.craft_kind,
      d.content_digest AS deliverable_digest
    FROM work_outcomes o
    JOIN work_contracts c ON c.contract_id = o.contract_id
    JOIN work_offers off ON off.offer_id = c.offer_id
    JOIN work_deliverables d ON d.deliverable_id = o.deliverable_id
    WHERE o.actor_ref=?
    ORDER BY o.recorded_at DESC, o.outcome_id DESC
  `).all(normalizedActor);

  let completedDeliveries = 0;
  let revisionCount = 0;
  let rejectedCount = 0;
  let disputedCount = 0;
  let onTimeCount = 0;
  let latestOutcomeAt = null;
  const acceptedByBuyer = new Map();
  const domainMap = new Map();

  // Seed domains from all accepted contracts so active work appears alongside outcomes.
  const contractDomainRows = database.prepare(`
    SELECT off.craft_kind, COUNT(*) AS n, MAX(c.accepted_at) AS latest_at
    FROM work_contracts c
    JOIN work_offers off ON off.offer_id = c.offer_id
    WHERE c.actor_ref=?
    GROUP BY off.craft_kind
  `).all(normalizedActor);
  for (const row of contractDomainRows) {
    domainMap.set(row.craft_kind, {
      craftKind: row.craft_kind,
      contracts: Number(row.n ?? 0),
      accepted: 0,
      rejected: 0,
      disputed: 0,
      latestAt: row.latest_at ?? null,
    });
  }

  for (const row of outcomeRows) {
    if (latestOutcomeAt === null || row.recorded_at > latestOutcomeAt) latestOutcomeAt = row.recorded_at;
    if (Number(row.on_time) === 1) onTimeCount += 1;
    const dom = domainMap.get(row.craft_kind) ?? {
      craftKind: row.craft_kind,
      contracts: 0,
      accepted: 0,
      rejected: 0,
      disputed: 0,
      latestAt: row.recorded_at,
    };
    if (!dom.latestAt || row.recorded_at > dom.latestAt) dom.latestAt = row.recorded_at;
    if (row.verdict === "accepted") {
      completedDeliveries += 1;
      dom.accepted += 1;
      acceptedByBuyer.set(row.buyer_ref, (acceptedByBuyer.get(row.buyer_ref) ?? 0) + 1);
    } else if (row.verdict === "revision_requested") {
      revisionCount += 1;
    } else if (row.verdict === "rejected") {
      rejectedCount += 1;
      dom.rejected += 1;
    } else if (row.verdict === "disputed") {
      disputedCount += 1;
      dom.disputed += 1;
    }
    domainMap.set(row.craft_kind, dom);
  }

  const outcomes = outcomeRows.length;
  const distinctBuyers = acceptedByBuyer.size;
  let repeatBuyers = 0;
  for (const count of acceptedByBuyer.values()) {
    if (count >= 2) repeatBuyers += 1;
  }

  const domains = Object.freeze(
    [...domainMap.values()]
      .sort((a, b) => b.accepted - a.accepted || b.contracts - a.contracts || a.craftKind.localeCompare(b.craftKind))
      .map((d) => Object.freeze(d)),
  );

  const verifiedReceipts = Object.freeze(
    outcomeRows.slice(0, bounded).map((row) => Object.freeze({
      contractId: row.contract_id,
      offerDigest: row.offer_digest,
      craftKind: row.craft_kind,
      verdict: row.verdict,
      onTime: Number(row.on_time) === 1,
      deliverableDigest: row.deliverable_digest,
      outcomeDigest: row.outcome_digest,
      recordedAt: row.recorded_at,
    })),
  );

  const experienceSummary = Object.freeze({
    contractsAccepted,
    completedDeliveries,
    outcomes,
    acceptanceRate: outcomes > 0 ? Math.round((completedDeliveries / outcomes) * 1000) / 1000 : null,
    revisionCount,
    rejectedCount,
    disputedCount,
    onTimeRate: outcomes > 0 ? Math.round((onTimeCount / outcomes) * 1000) / 1000 : null,
    distinctBuyers,
    repeatBuyers,
    subcontractsManaged,
    firstContractAt,
    latestOutcomeAt,
  });

  const body = {
    contract: "fibre-verifiable-work-cv-v1",
    actorRef: normalizedActor,
    experienceSummary,
    domains,
    verifiedReceipts,
  };

  return Object.freeze({
    ...body,
    cvDigest: sha256Digest(body),
  });
}

// Recompute and verify a Verifiable Work CV's canonical SHA-256 digest offline
// so any third-party buyer or verifier can confirm the CV was not altered.
export function verifyWorkCvDigest(cv) {
  if (!cv || typeof cv !== "object" || cv.contract !== "fibre-verifiable-work-cv-v1") return false;
  if (typeof cv.cvDigest !== "string" || !/^sha256:[0-9a-f]{64}$/u.test(cv.cvDigest)) return false;
  if (typeof cv.actorRef !== "string" || !cv.experienceSummary || !Array.isArray(cv.domains) || !Array.isArray(cv.verifiedReceipts)) {
    return false;
  }
  const recomputed = sha256Digest({
    contract: cv.contract,
    actorRef: cv.actorRef,
    experienceSummary: cv.experienceSummary,
    domains: cv.domains,
    verifiedReceipts: cv.verifiedReceipts,
  });
  return recomputed === cv.cvDigest;
}

function trustMultiplierForCv(cv, craftKind) {
  if (!cv || typeof cv !== "object" || !cv.experienceSummary) {
    return { multiplier: 1, craftAccepted: 0, completedDeliveries: 0, repeatBuyers: 0, rejected: 0, disputed: 0 };
  }
  const s = cv.experienceSummary;
  const completedDeliveries = Number(s.completedDeliveries ?? 0);
  const outcomes = Number(s.outcomes ?? 0);
  const acceptanceRate = typeof s.acceptanceRate === "number" ? s.acceptanceRate : null;
  const onTimeRate = typeof s.onTimeRate === "number" ? s.onTimeRate : null;
  const repeatBuyers = Number(s.repeatBuyers ?? 0);
  const rejected = Number(s.rejectedCount ?? 0);
  const disputed = Number(s.disputedCount ?? 0);
  const domain = Array.isArray(cv.domains)
    ? cv.domains.find((d) => d?.craftKind === craftKind) ?? null
    : null;
  const craftAccepted = Number(domain?.accepted ?? 0);
  const craftRejected = Number(domain?.rejected ?? 0);
  const craftDisputed = Number(domain?.disputed ?? 0);

  // Newcomers (0 outcomes) start neutral at 1.0 — zero artificial tier walls.
  if (outcomes === 0) {
    return { multiplier: 1, craftAccepted: 0, completedDeliveries: 0, repeatBuyers: 0, rejected: 0, disputed: 0 };
  }

  // Proven experience-age earns a bounded buyer trust discount (max 28%), while
  // verified rejections and disputes raise risk cost so failures carry real G1.3 consequence.
  const craftBonus = Math.min(0.16, Math.log1p(craftAccepted) * 0.085);
  const generalBonus = Math.min(0.06, Math.log1p(completedDeliveries) * 0.025);
  const repeatBonus = Math.min(0.06, repeatBuyers * 0.03);
  const qualityScale = acceptanceRate === null ? 1 : (0.5 + 0.5 * acceptanceRate);
  const onTimeScale = onTimeRate === null ? 1 : (0.8 + 0.2 * onTimeRate);
  const earnedDiscount = Math.min(0.28, (craftBonus + generalBonus + repeatBonus) * qualityScale * onTimeScale);

  const riskPenalty = Math.min(
    0.75,
    rejected * 0.16 + craftRejected * 0.12 + disputed * 0.28 + craftDisputed * 0.15,
  );
  const multiplier = Math.round((1 - earnedDiscount + riskPenalty) * 10000) / 10000;
  return { multiplier, craftAccepted, completedDeliveries, repeatBuyers, rejected, disputed };
}

// Natural marketplace bid ranking grounded strictly in verifiable experience-age
// and quoted price (ADR-0048 / G1.3). Lower effectiveCost wins; ties break on
// higher verified craft deliveries, lower quoted credits, then submission time.
export function rankBidsByVerifiableCv({ bids, cvsByActor = null, craftKind, referenceCredits = null } = {}) {
  if (!Array.isArray(bids) || bids.length === 0) {
    return Object.freeze({ winner: null, ranked: Object.freeze([]), reason: "no bids submitted" });
  }
  const cvOf = (bid) => {
    if (bid?.workerCv && typeof bid.workerCv === "object") return bid.workerCv;
    if (cvsByActor instanceof Map) return cvsByActor.get(bid.actorRef) ?? null;
    if (cvsByActor && typeof cvsByActor === "object") return cvsByActor[bid.actorRef] ?? null;
    return null;
  };
  const ranked = bids.map((bid) => {
    const cv = cvOf(bid);
    const trust = trustMultiplierForCv(cv, craftKind);
    const effectiveCost = Math.round(bid.proposedCredits * trust.multiplier * 100) / 100;
    return Object.freeze({
      bid,
      effectiveCost,
      trustMultiplier: trust.multiplier,
      craftAccepted: trust.craftAccepted,
      completedDeliveries: trust.completedDeliveries,
      repeatBuyers: trust.repeatBuyers,
      rejected: trust.rejected,
      disputed: trust.disputed,
      cvDigest: typeof cv?.cvDigest === "string" ? cv.cvDigest : null,
      overReference: typeof referenceCredits === "number" && referenceCredits > 0
        ? Math.round((bid.proposedCredits / referenceCredits) * 100) / 100
        : null,
    });
  }).sort((a, b) =>
    a.effectiveCost - b.effectiveCost
    || b.craftAccepted - a.craftAccepted
    || a.bid.proposedCredits - b.bid.proposedCredits
    || String(a.bid.submittedAt ?? "").localeCompare(String(b.bid.submittedAt ?? "")),
  );

  const top = ranked[0];
  const cheapest = [...ranked].sort((a, b) =>
    a.bid.proposedCredits - b.bid.proposedCredits
    || String(a.bid.submittedAt ?? "").localeCompare(String(b.bid.submittedAt ?? "")),
  )[0];
  const cvOverrodePrice = cheapest && top.bid.bidId !== cheapest.bid.bidId
    && top.bid.proposedCredits > cheapest.bid.proposedCredits;

  let reason;
  if (top.completedDeliveries === 0 && top.rejected === 0 && top.disputed === 0) {
    reason = `Newcomer selected on price (${top.bid.proposedCredits} FCR, experience-age 0)`;
  } else {
    const parts = [`${top.completedDeliveries} accepted`];
    if (top.craftAccepted > 0) parts.push(`${top.craftAccepted} in ${craftKind}`);
    if (top.repeatBuyers > 0) parts.push(`${top.repeatBuyers} repeat buyer(s)`);
    const prefix = cvOverrodePrice ? "CV-preferred over lower bid" : "CV-verified winner";
    reason = `${prefix}: ${parts.join(", ")} at ${top.bid.proposedCredits} FCR (eff ${top.effectiveCost})`;
  }

  return Object.freeze({
    winner: top.bid,
    winnerEntry: top,
    cvOverrodePrice,
    ranked: Object.freeze(ranked),
    reason,
  });
}
