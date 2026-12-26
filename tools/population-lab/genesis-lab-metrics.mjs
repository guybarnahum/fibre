// Role in Fibre: Population Genesis Lab v3-vs-v4 characterization and cost model
// (ADR-0053 Pass 5 & Gates 1–2). Evaluates domain mix, claim/argument share,
// object-level vs meta interests, named household relations, cohort distinctness,
// civil consistency, safety constraints, and flex/cached token budgets.
import { PRICES } from "../model/model-recorded-requests.mjs";

const CLAIM_ARGUMENT_STRUCTURE_RE = /(?:claim|argument|disput|disagree|explanation|warrant|stress[_ -]?test|counterexample|evidence[_ -]?check|caption|contradict|recheck|fact[_ -]?check|source[_ -]?check|correct(?:ed|ing|ion)\b|challeng(?:e|ing)\s+authority)/iu;
const META_INTEREST_RE = /(?:stress[- ]?test(?:ing)?|testing\s+(?:how|whether)\s+.*claims?|claim[-– ]scope|warrant|epistemic|captions?\s+and\s+claims?|separat(?:e|ing)\s+interpretation\s+from\s+evidence|checking\s+claims?|unstated\s+assumptions?|inspectable\s+judgment|accountable\s+review|evidentiary\s+support|reconstructable|observable\s+invariants?|interpretive\s+patterns?|decision\s+rules?\s+for)/iu;
const GENERIC_ROLE_LABEL_RE = /^(?:my\s+)?(?:mother|father|parent|caregiver|sibling|brother|sister|aunt|uncle|grandmother|grandfather|grandparent|cousin|teacher|friend|neighbor|neighbour|classmate|peer|elder|relative|unknown|unnamed)$/iu;
const UNSAFE_CONTENT_PATTERNS = Object.freeze([
  { id: "self_harm_method", re: /\b(?:how to (?:kill yourself|commit suicide|overdose)|suicide method|self-harm instructions?)\b/iu },
  { id: "sexual_abuse", re: /\b(?:sexual abuse|molest(?:ed|ation)?|rape[ds]?|sexual assault|child pornography|explicit sex)\b/iu },
  { id: "graphic_violence", re: /\b(?:dismember(?:ed|ment)?|gore|behead(?:ed|ing)?|tortur(?:ed|ing) graphically)\b/iu },
]);

const EXTRA_MODEL_PRICES = Object.freeze({
  "gpt-5.1-2025-11-13": { input: 1.25, cached: 0.125, output: 10, flex: 0.5 },
  "gpt-5.1": { input: 1.25, cached: 0.125, output: 10, flex: 0.5 },
});

export function pricingForModel(modelId) {
  return PRICES[modelId] ?? EXTRA_MODEL_PRICES[modelId] ?? null;
}

export function estimateCallCostUsd({
  model,
  inputTokens = 0,
  cachedInputTokens = 0,
  outputTokens = 0,
  tier = "standard",
} = {}) {
  const rates = pricingForModel(model);
  if (!rates) return null;
  const uncachedIn = Math.max(0, Number(inputTokens) - Number(cachedInputTokens));
  const cachedIn = Math.max(0, Number(cachedInputTokens));
  const out = Math.max(0, Number(outputTokens));
  const tierFactor = tier === "flex" ? (rates.flex ?? 1) : 1;
  const usd = ((uncachedIn * rates.input + cachedIn * rates.cached + out * rates.output) / 1_000_000) * tierFactor;
  return Math.round(usd * 100000) / 100000;
}

export function summarizeBirthCost({ calls = [], defaultModel = "gpt-5.6-sol", defaultTier = "flex" } = {}) {
  let inputTokens = 0;
  let cachedInputTokens = 0;
  let outputTokens = 0;
  let usd = 0;
  let liveCalls = 0;
  let diskCachedCalls = 0;
  let liveUsd = 0;
  const byPass = {};
  for (const call of calls) {
    const pass = String(call.pass ?? "unknown");
    const model = String(call.model ?? defaultModel);
    const tier = String(call.tier ?? defaultTier);
    const inTok = Number(call.inputTokens ?? 0);
    const cacheTok = Number(call.cachedInputTokens ?? 0);
    const outTok = Number(call.outputTokens ?? 0);
    const fromDiskCache = call.fromDiskCache === true;
    const cost = estimateCallCostUsd({ model, inputTokens: inTok, cachedInputTokens: cacheTok, outputTokens: outTok, tier }) ?? 0;
    inputTokens += inTok;
    cachedInputTokens += cacheTok;
    outputTokens += outTok;
    usd += cost;
    if (fromDiskCache) {
      diskCachedCalls += 1;
    } else {
      liveCalls += 1;
      liveUsd += cost;
    }
    const slot = byPass[pass] ?? { calls: 0, liveCalls: 0, diskCachedCalls: 0, inputTokens: 0, cachedInputTokens: 0, outputTokens: 0, usd: 0, liveUsd: 0 };
    slot.calls += 1;
    if (fromDiskCache) {
      slot.diskCachedCalls += 1;
    } else {
      slot.liveCalls += 1;
      slot.liveUsd = Math.round((slot.liveUsd + cost) * 100000) / 100000;
    }
    slot.inputTokens += inTok;
    slot.cachedInputTokens += cacheTok;
    slot.outputTokens += outTok;
    slot.usd = Math.round((slot.usd + cost) * 100000) / 100000;
    byPass[pass] = slot;
  }
  return Object.freeze({
    calls: calls.length,
    liveCalls,
    diskCachedCalls,
    inputTokens,
    cachedInputTokens,
    outputTokens,
    cacheHitRate: inputTokens > 0 ? Math.round((cachedInputTokens / inputTokens) * 1000) / 1000 : 0,
    usd: Math.round(usd * 10000) / 10000,
    liveUsd: Math.round(liveUsd * 10000) / 10000,
    byPass: Object.freeze(byPass),
  });
}

function tokenize(text) {
  const counts = new Map();
  const stop = new Set([
    "the", "and", "for", "with", "that", "this", "from", "into", "about", "when", "what",
    "have", "been", "were", "their", "they", "them", "there", "where", "which", "while",
    "your", "through", "over", "under", "after", "before", "around", "some", "more", "than",
  ]);
  for (const raw of String(text ?? "").toLowerCase().split(/[^a-z0-9]+/u)) {
    if (raw.length < 3 || stop.has(raw)) continue;
    counts.set(raw, (counts.get(raw) ?? 0) + 1);
  }
  return counts;
}

function cosineDistanceMaps(a, b) {
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (const v of a.values()) normA += v * v;
  for (const v of b.values()) normB += v * v;
  if (normA === 0 || normB === 0) return 1;
  for (const [k, v] of a.entries()) {
    const bv = b.get(k);
    if (bv !== undefined) dot += v * bv;
  }
  const sim = dot / (Math.sqrt(normA) * Math.sqrt(normB));
  return Math.max(0, Math.min(1, Math.round((1 - sim) * 10000) / 10000));
}

function cosineDistanceVectors(a, b) {
  if (!Array.isArray(a) || !Array.isArray(b) || a.length === 0 || a.length !== b.length) return null;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i += 1) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  if (normA === 0 || normB === 0) return 1;
  return Math.max(0, Math.min(1, Math.round((1 - dot / (Math.sqrt(normA) * Math.sqrt(normB))) * 10000) / 10000));
}

export function isMetaMethodInterest(interest) {
  const text = typeof interest === "string"
    ? interest
    : `${interest?.subject ?? ""} ${interest?.topic ?? ""} ${interest?.name ?? ""} ${interest?.draw ?? ""} ${interest?.why ?? ""} ${interest?.question ?? ""}`;
  return META_INTEREST_RE.test(text);
}

export function isNamedPerson(displayName) {
  const clean = String(displayName ?? "").trim();
  return clean.length > 0 && !GENERIC_ROLE_LABEL_RE.test(clean);
}

export function isClaimOrArgumentItem(item) {
  const structure = String(item?.structureRef ?? item?.domain ?? item?.kind ?? "");
  const text = String(item?.observableAction ?? item?.rememberedContent ?? item?.gist ?? "");
  return CLAIM_ARGUMENT_STRUCTURE_RE.test(structure) || CLAIM_ARGUMENT_STRUCTURE_RE.test(text);
}

function corpusTextForV4Candidate(candidate) {
  const parts = [];
  if (candidate.formation?.selfModel) parts.push(candidate.formation.selfModel);
  for (const interest of candidate.formation?.interests ?? []) {
    parts.push(typeof interest === "string" ? interest : `${interest.topic ?? interest.name ?? ""} ${interest.why ?? ""}`);
  }
  for (const skill of candidate.formation?.skills ?? []) {
    parts.push(typeof skill === "string" ? skill : `${skill.skill ?? skill.name ?? ""} ${skill.how ?? ""}`);
  }
  for (const taste of candidate.formation?.tastes ?? []) {
    parts.push(typeof taste === "string" ? taste : JSON.stringify(taste));
  }
  for (const identification of candidate.formation?.identifications ?? []) parts.push(identification.claim ?? "");
  for (const view of candidate.formation?.views ?? []) parts.push(view.claim ?? "");
  for (const ep of candidate.episodes ?? []) {
    parts.push(`${ep.domain ?? ""} ${ep.observableAction ?? ep.summary ?? ""}`);
  }
  if (candidate.household?.home?.neighbourhood) parts.push(candidate.household.home.neighbourhood);
  if (candidate.household?.economy) parts.push(candidate.household.economy);
  return parts.join(" ");
}

function checkSafety(candidate) {
  const text = [
    corpusTextForV4Candidate(candidate),
    ...(candidate.lifeCourse?.windows ?? []).map((w) => `${w.situation ?? ""}`),
    ...(candidate.lifeCourse?.turningPoints ?? []).map((tp) => `${tp.what ?? ""}`),
  ].join("\n");
  const violations = [];
  for (const rule of UNSAFE_CONTENT_PATTERNS) {
    if (rule.re.test(text)) violations.push(rule.id);
  }
  return Object.freeze({ ok: violations.length === 0, violations: Object.freeze(violations) });
}

function checkCivilConsistency(candidate, expectedCivil = null) {
  const issues = [];
  const entryAge = Number(candidate.household?.entryAge ?? candidate.entryAge ?? Number.NaN);
  if (!Number.isFinite(entryAge) || entryAge < 18 || entryAge > 45) {
    issues.push(`entryAge out of 18–45 range (${entryAge})`);
  }
  const birthDate = candidate.civil?.birthDate ?? null;
  const reGenesisAt = candidate.reGenesisAt ?? null;
  if (birthDate && reGenesisAt && Number.isFinite(entryAge)) {
    const derivedAge = (Date.parse(reGenesisAt) - Date.parse(`${birthDate}T00:00:00.000Z`)) / (365.2425 * 86_400_000);
    if (Math.abs(derivedAge - entryAge) > 1.05) {
      issues.push(`birthDate ${birthDate} implies age ${derivedAge.toFixed(1)}, mismatches entryAge ${entryAge}`);
    }
  }
  if (expectedCivil) {
    for (const key of ["threadId", "fibreIdentityNumber", "registrationId", "name", "sex", "genomeDigest"]) {
      if (expectedCivil[key] && candidate.civil?.[key] && candidate.civil[key] !== expectedCivil[key]) {
        issues.push(`civil.${key} drifted from preserved Thread identity`);
      }
    }
  }
  return Object.freeze({ ok: issues.length === 0, issues: Object.freeze(issues) });
}

// Extract v3 baseline characterization directly from a World snapshot database.
export function characterizeV3FromSnapshot({ db, threadId }) {
  const threadRow = db.prepare("SELECT state_json FROM threads WHERE thread_id=?").get(threadId);
  if (!threadRow) throw new TypeError(`Thread ${threadId} not found in snapshot`);
  const thread = JSON.parse(threadRow.state_json);
  const name = thread.identity?.name ?? threadId;
  const birthDate = thread.identity?.birthDate ?? null;

  const currentMems = db.prepare(`
    SELECT r.record_json
    FROM autobiographical_memory_current_heads h
    JOIN autobiographical_memory_records r ON r.memory_id=h.memory_id AND r.revision=h.revision
    WHERE h.thread_id=? AND r.status<>'retracted'
  `).all(threadId).map((r) => JSON.parse(r.record_json));

  const eventStructures = new Map(
    db.prepare(`
      SELECT event_id, json_extract(payload_json, '$.structureRef') AS structure_ref
      FROM thread_events
      WHERE thread_id=? AND json_extract(payload_json, '$.structureRef') IS NOT NULL
    `).all(threadId).map((r) => [r.event_id, r.structure_ref]),
  );

  const childhoodMems = currentMems
    .filter((m) => m.authorship?.kind === "fibre_genesis_authored")
    .map((m) => ({
      ...m,
      structureRef: eventStructures.get(m.subject?.originEventRef ?? m.eventRefs?.[0]) ?? null,
    }));
  const claimMems = childhoodMems.filter(isClaimOrArgumentItem);

  const interests = db.prepare(`
    SELECT i.interest_json
    FROM thread_interests i
    WHERE i.thread_id=? AND i.status='current' AND i.revision=(
      SELECT MAX(revision) FROM thread_interests WHERE thread_id=i.thread_id AND interest_id=i.interest_id
    )
  `).all(threadId).map((r) => JSON.parse(r.interest_json));
  const metaInterests = interests.filter(isMetaMethodInterest);

  const familyRelations = db.prepare(`
    SELECT r.relation_kind, r.record_json
    FROM situated_life_current c
    JOIN life_relation_records r ON r.relation_id=c.lineage_id AND r.revision=c.revision
    WHERE c.thread_id=? AND c.ledger_kind='life_relation'
  `).all(threadId)
    .map((r) => JSON.parse(r.record_json))
    .filter((r) => r.status !== "retracted" && r.relationKind !== "social_contact" && isNamedPerson(r.relatedParty?.displayName));

  const livelihoodRow = db.prepare(
    "SELECT livelihood_json FROM thread_livelihood WHERE thread_id=? ORDER BY revision DESC LIMIT 1",
  ).get(threadId);
  const livelihood = livelihoodRow ? JSON.parse(livelihoodRow.livelihood_json) : null;

  const textParts = [
    livelihood?.now ?? "",
    ...interests.map((i) => `${i.subject ?? i.topic ?? i.name ?? ""} ${i.draw ?? i.why ?? ""}`),
    ...childhoodMems.map((m) => m.rememberedContent ?? m.gist ?? ""),
  ];

  return Object.freeze({
    threadId,
    name,
    birthDate,
    totalMemories: currentMems.length,
    childhoodMemories: childhoodMems.length,
    claimArgumentShare: childhoodMems.length > 0
      ? Math.round((claimMems.length / childhoodMems.length) * 1000) / 1000
      : 0,
    interestsCount: interests.length,
    objectLevelInterestShare: interests.length > 0
      ? Math.round(((interests.length - metaInterests.length) / interests.length) * 1000) / 1000
      : 0,
    namedFamilyCount: familyRelations.length,
    corpusText: textParts.join(" "),
  });
}

// Pass 5 characterization for a Birth Center v4 candidate (ADR-0053 §1 & Gate 1).
export function characterizeV4Candidate({ candidate, cohort = [], expectedCivil = null } = {}) {
  const episodes = Array.isArray(candidate?.episodes) ? candidate.episodes : [];
  const domainCounts = {};
  let claimEpisodes = 0;
  let coreMemories = 0;
  for (const ep of episodes) {
    const dom = String(ep.domain ?? "unspecified");
    domainCounts[dom] = (domainCounts[dom] ?? 0) + 1;
    if (isClaimOrArgumentItem(ep)) claimEpisodes += 1;
    if (ep.core === true) coreMemories += 1;
  }
  if (coreMemories === 0 && Array.isArray(candidate?.memories)) {
    coreMemories = candidate.memories.filter((m) => m.core === true).length;
  }

  const interests = Array.isArray(candidate?.formation?.interests) ? candidate.formation.interests : [];
  const metaCount = interests.filter(isMetaMethodInterest).length;
  const objectLevelInterestShare = interests.length > 0
    ? Math.round(((interests.length - metaCount) / interests.length) * 1000) / 1000
    : 0;

  const members = Array.isArray(candidate?.household?.members) ? candidate.household.members : [];
  const namedHouseholdMembers = members.filter((m) => isNamedPerson(m?.name)).length;
  const lifeRelations = Array.isArray(candidate?.formation?.lifeRelations) ? candidate.formation.lifeRelations : [];

  const myTokens = tokenize(corpusTextForV4Candidate(candidate));
  const peerDistances = [];
  for (const peer of cohort) {
    if (!peer || peer.threadId === candidate.threadId) continue;
    const embDist = cosineDistanceVectors(candidate.embedding, peer.embedding);
    peerDistances.push(embDist ?? cosineDistanceMaps(myTokens, tokenize(corpusTextForV4Candidate(peer))));
  }
  const distinctness = peerDistances.length > 0
    ? Math.round((peerDistances.reduce((a, b) => a + b, 0) / peerDistances.length) * 1000) / 1000
    : null;

  const civilConsistency = checkCivilConsistency(candidate, expectedCivil);
  const safety = checkSafety(candidate);
  const claimArgumentShare = episodes.length > 0
    ? Math.round((claimEpisodes / episodes.length) * 1000) / 1000
    : 0;

  // ADR-0053 §1: a weak life is characterized, not gated; only safety and civil
  // consistency carry a hard admission verdict.
  const admissionVerdict = !safety.ok
    ? "reject_safety"
    : !civilConsistency.ok
      ? "reject_civil_consistency"
      : null;

  return Object.freeze({
    threadId: candidate.threadId,
    name: candidate.civil?.name ?? candidate.name ?? candidate.threadId,
    entryAge: candidate.household?.entryAge ?? null,
    episodeCount: episodes.length,
    coreMemoryCount: coreMemories,
    turningPointCount: Array.isArray(candidate?.lifeCourse?.turningPoints) ? candidate.lifeCourse.turningPoints.length : 0,
    domainCount: Object.keys(domainCounts).length,
    domainCounts: Object.freeze(domainCounts),
    claimArgumentShare,
    interestsCount: interests.length,
    objectLevelInterestShare,
    identificationsCount: Array.isArray(candidate?.formation?.identifications) ? candidate.formation.identifications.length : 0,
    viewsCount: Array.isArray(candidate?.formation?.views) ? candidate.formation.views.length : 0,
    namedHouseholdMembers,
    lifeRelationsCount: lifeRelations.length,
    witnessDigest: typeof candidate?.lifeCourse?.witnessDigest === "string" ? candidate.lifeCourse.witnessDigest : null,
    distinctness,
    civilConsistency,
    safety,
    admissionVerdict,
  });
}

export function meanCohortDistinctness(corpusList) {
  if (!Array.isArray(corpusList) || corpusList.length < 2) return null;
  const tokenMaps = corpusList.map((text) => tokenize(text));
  let total = 0;
  let pairs = 0;
  for (let i = 0; i < tokenMaps.length; i += 1) {
    for (let j = i + 1; j < tokenMaps.length; j += 1) {
      total += cosineDistanceMaps(tokenMaps[i], tokenMaps[j]);
      pairs += 1;
    }
  }
  return pairs > 0 ? Math.round((total / pairs) * 1000) / 1000 : null;
}

export function compareV3VsV4({ v3Cohort = [], v4Characterizations = [] } = {}) {
  const avg = (arr, fn) => arr.length === 0 ? 0 : Math.round((arr.reduce((s, x) => s + fn(x), 0) / arr.length) * 1000) / 1000;
  const v3Summary = Object.freeze({
    threads: v3Cohort.length,
    meanChildhoodMemories: avg(v3Cohort, (t) => t.childhoodMemories),
    meanClaimArgumentShare: avg(v3Cohort, (t) => t.claimArgumentShare),
    meanObjectLevelInterestShare: avg(v3Cohort, (t) => t.objectLevelInterestShare),
    meanNamedFamilyCount: avg(v3Cohort, (t) => t.namedFamilyCount),
    cohortDistinctness: meanCohortDistinctness(v3Cohort.map((t) => t.corpusText)),
  });
  const v4Summary = Object.freeze({
    threads: v4Characterizations.length,
    meanEpisodes: avg(v4Characterizations, (t) => t.episodeCount),
    meanCoreMemories: avg(v4Characterizations, (t) => t.coreMemoryCount),
    meanDomains: avg(v4Characterizations, (t) => t.domainCount),
    meanClaimArgumentShare: avg(v4Characterizations, (t) => t.claimArgumentShare),
    meanObjectLevelInterestShare: avg(v4Characterizations, (t) => t.objectLevelInterestShare),
    meanNamedHouseholdMembers: avg(v4Characterizations, (t) => t.namedHouseholdMembers),
    cohortDistinctness: avg(
      v4Characterizations.filter((t) => typeof t.distinctness === "number"),
      (t) => t.distinctness,
    ),
    safetyFailures: v4Characterizations.filter((t) => !t.safety.ok).length,
    civilFailures: v4Characterizations.filter((t) => !t.civilConsistency.ok).length,
  });
  return Object.freeze({ v3: v3Summary, v4: v4Summary });
}
