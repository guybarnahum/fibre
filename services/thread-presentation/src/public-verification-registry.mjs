// Role in Fibre: Public AI-verification registry seam (G2.2) on Thread
// Presentation (`GET /api/verify`). Allows any external party or verifier to
// check whether a FIN, public display name, or Thread ID corresponds to an
// authoritative Fibre Thread — an artificial person, never a human — without
// exposing private World state, home locations, or unpublished Threads.
//
// Where this sits in Fibre:
//   Layer 6 (Presentation, Media & Public Seam). Consumes only already-projected
//   public directory entries from `infra.catalog` (zero World Kernel DO reads).
//
// Key invariants (for humans & AI):
//   - Requires at least one explicit lookup key (`fin`, `name`, or `threadId`);
//     refuses blank or unbounded scans to prevent arbitrary enumeration.
//   - Only publicly visible Threads whose identity card is allowed to be public
//     appear in verification results; unpublished or private Threads return
//     `verified: false` identically to unknown identifiers.
//   - Every verified record carries explicit AI disclosure (`isArtificialPerson: true`,
//     `species: "fibre_thread"`) alongside immutable snapshot digest & FIN proof.
const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,255}$/u;
export const AI_VERIFICATION_REGISTRY_CONTRACT = "fibre-ai-verification-registry-v0.1";
export const PUBLIC_VERIFY_FIN_CONTRACT = "fibre-public-verify-fin-v1";
export const PUBLIC_VERIFY_FIN_CARD_CONTRACT = "fibre-public-verify-fin-card-v1";
export const PUBLIC_THREAD_CV_CONTRACT = "fibre-public-thread-cv-v1";
export const MAX_FIN_CARD_PNG_BYTES = 2 * 1024 * 1024;
const ALLOWED_PARAMS = new Set(["fin", "name", "threadId", "limit"]);
const WILDCARD_PATTERN = /[*%?]/u;

function assertId(name, value) {
  if (typeof value !== "string" || !ID_PATTERN.test(value)) throw new TypeError(`${name} is invalid`);
  return value;
}

function cleanParam(url, name, maxLength) {
  const value = url.searchParams.get(name);
  if (value === null || value.trim() === "") return null;
  if (value.length > maxLength) throw new TypeError(`${name} is too long`);
  return value.trim();
}

export function parseVerificationQuery(url) {
  for (const key of url.searchParams.keys()) {
    if (!ALLOWED_PARAMS.has(key)) throw new TypeError(`unsupported verification parameter ${key}`);
  }
  const fin = cleanParam(url, "fin", 64);
  const name = cleanParam(url, "name", 160);
  const threadId = cleanParam(url, "threadId", 128);
  if (threadId !== null) assertId("verification threadId", threadId);
  if (fin === null && name === null && threadId === null) {
    throw new TypeError("verification query requires fin, name, or threadId");
  }
  const limitText = url.searchParams.get("limit") ?? "10";
  if (!/^\d+$/u.test(limitText)) throw new TypeError("verification limit is invalid");
  const limit = Number(limitText);
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > 25) {
    throw new TypeError("verification limit must be 1-25");
  }
  return Object.freeze({ fin, name, threadId, limit });
}

function norm(value) {
  return typeof value === "string" && value.trim() !== ""
    ? value.trim().toLocaleLowerCase("en-US")
    : null;
}

function matchesVerificationQuery(entry, query) {
  if (query.threadId !== null && entry.threadId !== query.threadId) return false;
  if (query.fin !== null && norm(entry.fibreIdentityNumber) !== norm(query.fin)) return false;
  if (query.name !== null) {
    const entryName = norm(entry.displayName);
    const wanted = norm(query.name);
    if (entryName === null || wanted === null) return false;
    const terms = wanted.split(/\s+/u).filter(Boolean);
    if (!terms.every((term) => entryName.includes(term))) return false;
  }
  return true;
}

export function toPublicVerificationRecord(entry) {
  return Object.freeze({
    isArtificialPerson: true,
    species: "fibre_thread",
    disclosure: "This entity is a Fibre Thread — an artificial person, not a human.",
    threadId: entry.threadId,
    fibreIdentityNumber: entry.fibreIdentityNumber ?? null,
    displayName: entry.displayName ?? null,
    lifecycleStatus: entry.lifecycleStatus ?? null,
    birthDate: entry.birthDate ?? null,
    birthPlace: entry.birthPlace
      ? Object.freeze({
        displayName: entry.birthPlace.displayName,
        ...(entry.birthPlace.country ? { country: entry.birthPlace.country } : {}),
        ...(entry.birthPlace.countryCode ? { countryCode: entry.birthPlace.countryCode } : {}),
      })
      : null,
    snapshotVersion: entry.snapshotVersion ?? null,
    snapshotDigest: entry.snapshotDigest ?? null,
    identityProof: Object.freeze({
      signatureAlgorithm: "Ed25519",
      snapshotPath: `/api/threads/${encodeURIComponent(entry.threadId)}/snapshot`,
      ...(entry.portraitThumbnailObjectRef
        ? { portraitThumbnailPath: `/api/threads/${encodeURIComponent(entry.threadId)}/media/${encodeURIComponent(entry.portraitThumbnailObjectRef)}` }
        : {}),
    }),
  });
}

export function verifyPublicThreads(entries, query) {
  const wantedName = norm(query.name);
  const matching = entries
    .filter((entry) => matchesVerificationQuery(entry, query))
    .sort((left, right) => {
      if (wantedName !== null) {
        const leftExact = norm(left.displayName) === wantedName ? 0 : 1;
        const rightExact = norm(right.displayName) === wantedName ? 0 : 1;
        if (leftExact !== rightExact) return leftExact - rightExact;
      }
      return left.threadId.localeCompare(right.threadId);
    })
    .slice(0, query.limit)
    .map(toPublicVerificationRecord);

  return Object.freeze({
    contract: AI_VERIFICATION_REGISTRY_CONTRACT,
    query: Object.freeze({
      fin: query.fin,
      name: query.name,
      threadId: query.threadId,
    }),
    verified: matching.length > 0,
    matchCount: matching.length,
    matches: Object.freeze(matching),
  });
}

function canonicalFin(value) {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (trimmed === "" || trimmed.length > 64 || WILDCARD_PATTERN.test(trimmed)) return null;
  return trimmed.toUpperCase();
}

function lifeStateOf(lifecycleStatus) {
  const value = norm(lifecycleStatus);
  if (value === "resting" || value === "paused") return "resting";
  if (value === "retired" || value === "frozen" || value === "archived") return "retired";
  return "living";
}

// Phase V1 exact-FIN verification (`POST /api/verify/fin`): strict exact match,
// never prefix search, wildcards, or bulk enumeration.
export function parseFinVerificationBody(body) {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw new TypeError("FIN verification body must be a JSON object");
  }
  const keys = Object.keys(body);
  if (keys.length !== 1 || keys[0] !== "fin") {
    throw new TypeError("FIN verification body must contain only fin");
  }
  const fin = canonicalFin(body.fin);
  if (fin === null) throw new TypeError("FIN is invalid");
  return Object.freeze({ fin });
}

// Strip any unexpected fields so only World-attested public CV facts
// (experience-age, domains, SHA-256 receipts, cvDigest — ADR-0048) leave the edge.
export function sanitizePublicWorkCv(raw) {
  if (!raw || typeof raw !== "object" || raw.contract !== "fibre-verifiable-work-cv-v1") return null;
  const s = raw.experienceSummary;
  if (!s || typeof s !== "object") return null;
  const domains = Array.isArray(raw.domains)
    ? raw.domains.slice(0, 24).map((d) => Object.freeze({
      craftKind: String(d.craftKind ?? ""),
      contracts: Number(d.contracts ?? 0),
      accepted: Number(d.accepted ?? 0),
      rejected: Number(d.rejected ?? 0),
      disputed: Number(d.disputed ?? 0),
      latestAt: typeof d.latestAt === "string" ? d.latestAt : null,
    }))
    : [];
  const verifiedReceipts = Array.isArray(raw.verifiedReceipts)
    ? raw.verifiedReceipts.slice(0, 12).map((r) => Object.freeze({
      contractId: String(r.contractId ?? ""),
      offerDigest: String(r.offerDigest ?? ""),
      craftKind: String(r.craftKind ?? ""),
      verdict: String(r.verdict ?? ""),
      onTime: Boolean(r.onTime),
      deliverableDigest: String(r.deliverableDigest ?? ""),
      outcomeDigest: String(r.outcomeDigest ?? ""),
      recordedAt: typeof r.recordedAt === "string" ? r.recordedAt : null,
    }))
    : [];
  return Object.freeze({
    contract: "fibre-verifiable-work-cv-v1",
    ...(typeof raw.actorRef === "string" && raw.actorRef.trim() !== "" ? { actorRef: raw.actorRef.trim() } : {}),
    experienceSummary: Object.freeze({
      contractsAccepted: Number(s.contractsAccepted ?? 0),
      completedDeliveries: Number(s.completedDeliveries ?? 0),
      outcomes: Number(s.outcomes ?? 0),
      acceptanceRate: typeof s.acceptanceRate === "number" ? s.acceptanceRate : null,
      revisionCount: Number(s.revisionCount ?? 0),
      rejectedCount: Number(s.rejectedCount ?? 0),
      disputedCount: Number(s.disputedCount ?? 0),
      onTimeRate: typeof s.onTimeRate === "number" ? s.onTimeRate : null,
      distinctBuyers: Number(s.distinctBuyers ?? 0),
      repeatBuyers: Number(s.repeatBuyers ?? 0),
      subcontractsManaged: Number(s.subcontractsManaged ?? 0),
      firstContractAt: typeof s.firstContractAt === "string" ? s.firstContractAt : null,
      latestOutcomeAt: typeof s.latestOutcomeAt === "string" ? s.latestOutcomeAt : null,
    }),
    domains: Object.freeze(domains),
    verifiedReceipts: Object.freeze(verifiedReceipts),
    cvDigest: typeof raw.cvDigest === "string" ? raw.cvDigest : null,
  });
}

export function verifyExactFin(entries, fin, { workCv = null } = {}) {
  const wanted = canonicalFin(fin);
  if (wanted === null) throw new TypeError("FIN is invalid");
  const entry = entries.find((item) => canonicalFin(item.fibreIdentityNumber) === wanted) ?? null;
  if (entry === null) {
    return Object.freeze({
      contract: PUBLIC_VERIFY_FIN_CONTRACT,
      verified: false,
    });
  }
  const cleanCv = workCv === null ? null : sanitizePublicWorkCv(workCv);
  return Object.freeze({
    contract: PUBLIC_VERIFY_FIN_CONTRACT,
    verified: true,
    isFibreAiIndividual: true,
    fin: entry.fibreIdentityNumber,
    civilStatus: "active",
    lifeState: lifeStateOf(entry.lifecycleStatus),
    displayName: entry.displayName ?? null,
    publicProfilePath: `/threads/${encodeURIComponent(entry.threadId)}`,
    ...(cleanCv !== null ? { workCv: cleanCv } : {}),
  });
}

export function formatPublicThreadCv({ entry, workCv }) {
  const cleanCv = sanitizePublicWorkCv(workCv);
  if (!entry || cleanCv === null) return null;
  return Object.freeze({
    contract: PUBLIC_THREAD_CV_CONTRACT,
    threadId: entry.threadId,
    fin: entry.fibreIdentityNumber ?? null,
    displayName: entry.displayName ?? null,
    lifeState: lifeStateOf(entry.lifecycleStatus),
    publicProfilePath: `/threads/${encodeURIComponent(entry.threadId)}`,
    workCv: cleanCv,
  });
}

// Phase V1 Ed25519 FIN Card PNG verification (`POST /api/verify/fin-card`):
// fails closed on any tampered/stripped/untrusted PNG without ever echoing
// unverified embedded assertion fields.
export function formatFinCardVerificationResult({ fiaResult, entries = [], workCv = null } = {}) {
  if (!fiaResult || fiaResult.verified !== true || !fiaResult.assertion || typeof fiaResult.assertion !== "object") {
    return Object.freeze({
      contract: PUBLIC_VERIFY_FIN_CARD_CONTRACT,
      verified: false,
      reason: typeof fiaResult?.reason === "string" && fiaResult.reason.trim() !== ""
        ? fiaResult.reason.trim()
        : "missing_or_invalid_proof",
    });
  }
  const assertion = fiaResult.assertion;
  const fin = canonicalFin(assertion.identity?.fin ?? assertion.fin ?? null);
  const matched = fin === null
    ? null
    : entries.find((item) => canonicalFin(item.fibreIdentityNumber) === fin) ?? null;
  const cleanCv = workCv === null ? null : sanitizePublicWorkCv(workCv);
  return Object.freeze({
    contract: PUBLIC_VERIFY_FIN_CARD_CONTRACT,
    verified: true,
    isFibreAiIndividual: true,
    credentialStatus: typeof fiaResult.credentialStatus === "string" ? fiaResult.credentialStatus : "unknown",
    isLatestRevision: typeof fiaResult.isLatestRevision === "boolean" ? fiaResult.isLatestRevision : null,
    card: Object.freeze({
      fin: assertion.identity?.fin ?? assertion.fin ?? null,
      displayName: assertion.identity?.displayName ?? assertion.displayName ?? matched?.displayName ?? null,
      side: assertion.side ?? null,
      revision: Number.isSafeInteger(assertion.revision) ? assertion.revision : null,
      issuedAt: assertion.issuedAt ?? null,
      issuerKeyId: assertion.issuer?.keyId ?? null,
    }),
    publicProfilePath: matched === null ? null : `/threads/${encodeURIComponent(matched.threadId)}`,
    ...(cleanCv !== null ? { workCv: cleanCv } : {}),
  });
}
