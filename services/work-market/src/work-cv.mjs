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
