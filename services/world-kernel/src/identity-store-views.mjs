// Role in Fibre: Identity view derivation, passport projection, and full
// Thread identity-ledger integrity verification extracted from `IdentityStore`
// (`identity-store.mjs`).
import {
  IDENTITY_DOMAIN_REGISTRY_DIGEST,
  IDENTITY_DOMAIN_REGISTRY_VERSION,
  identityDomainDefinition,
} from "./identity-domain-registry.mjs";
import {
  IDENTITY_DOMAIN_REGISTRY_V2_DIGEST,
  IDENTITY_DOMAIN_REGISTRY_V2_VERSION,
  identityDomainV2Definition,
} from "./identity-domain-registry-definition.mjs";
import { memoryPhotoRequirementSatisfied } from "./memory-visual-companion.mjs";
import { verifyMemoryVisualCompanion } from "./identity-schema.mjs";
import {
  IntegrityError,
  canonicalJson,
  sha256,
} from "./persistence-common.mjs";

export const IDENTITY_VIEW_DERIVATION_POLICY = Object.freeze({
  id: "identity_view_transaction_time",
  version: "1",
});

export const IDENTITY_VIEW_DERIVATION_POLICY_V2 = Object.freeze({
  id: "identity_view_transaction_time",
  version: "2",
});

function definitionForRegistry(domainId, registryVersion) {
  if (registryVersion === IDENTITY_DOMAIN_REGISTRY_V2_VERSION) {
    return identityDomainV2Definition(domainId);
  }
  return identityDomainDefinition(domainId, { registryVersion });
}

function registryDigest(registryVersion) {
  if (registryVersion === IDENTITY_DOMAIN_REGISTRY_V2_VERSION) {
    return IDENTITY_DOMAIN_REGISTRY_V2_DIGEST;
  }
  if (registryVersion === IDENTITY_DOMAIN_REGISTRY_VERSION) {
    return IDENTITY_DOMAIN_REGISTRY_DIGEST;
  }
  throw new IntegrityError(`unknown identity registry version ${registryVersion}`);
}

function registryDomainBinding(registryVersion, domain) {
  const definition = definitionForRegistry(domain, registryVersion);
  return {
    registryVersion,
    domain,
    domainDigest: `sha256:${sha256(canonicalJson({ registryVersion, domain, definition }))}`,
  };
}

function activeForPassport(assertion) {
  return assertion.status === "current" || assertion.status === "corrected";
}

export function buildIdentityView(threadId, records, asOf) {
  const items = records.map(({ assertion, assertionDigest, registryVersion }) => ({
    assertionId: assertion.assertionId,
    claimId: assertion.claimId,
    threadId: assertion.threadId,
    revision: assertion.revision,
    registryVersion,
    isCurrentRevision: true,
    domain: assertion.domain,
    kind: assertion.kind,
    ...(assertion.claimPredicate === undefined ? {} : { claimPredicate: assertion.claimPredicate }),
    ...(assertion.concerns === undefined ? {} : { concerns: assertion.concerns }),
    meaning: assertion.meaning,
    provenanceClass: assertion.provenanceClass,
    authorship: assertion.authorship,
    sourceReferences: assertion.sourceReferences,
    effectiveAt: assertion.effectiveAt,
    recordedAt: assertion.recordedAt,
    visibility: assertion.visibility,
    status: assertion.status,
    projectionClass: assertion.projectionClass,
    behavioralStatus: assertion.behavioralStatus,
    admission: assertion.admission,
    assertionDigest,
  }));
  const registryVersions = [...new Set(records.map(({ registryVersion }) => registryVersion))].sort();
  const pureV1 = registryVersions.length <= 1 &&
    (registryVersions.length === 0 || registryVersions[0] === IDENTITY_DOMAIN_REGISTRY_VERSION);
  if (pureV1) {
    const view = {
      threadId,
      asOf,
      derivationPolicy: IDENTITY_VIEW_DERIVATION_POLICY,
      registry: {
        version: IDENTITY_DOMAIN_REGISTRY_VERSION,
        digest: IDENTITY_DOMAIN_REGISTRY_DIGEST,
      },
      assertions: items,
    };
    return {
      ...view,
      viewDigest: `sha256:${sha256(canonicalJson(view))}`,
    };
  }
  const bindingMap = new Map();
  for (const { assertion, registryVersion } of records) {
    const key = `${registryVersion}:${assertion.domain}`;
    if (!bindingMap.has(key)) {
      bindingMap.set(key, registryDomainBinding(registryVersion, assertion.domain));
    }
  }
  const registryBindings = [...bindingMap.values()].sort((left, right) =>
    `${left.registryVersion}:${left.domain}`.localeCompare(`${right.registryVersion}:${right.domain}`));
  const view = {
    threadId,
    asOf,
    derivationPolicy: IDENTITY_VIEW_DERIVATION_POLICY_V2,
    registryBindings,
    assertions: items,
  };
  return {
    ...view,
    viewDigest: `sha256:${sha256(canonicalJson(view))}`,
  };
}

export function deriveIdentityPassport({
  threadId,
  createdAt,
  view,
  allAssertions,
}) {
  const active = view.assertions.filter(activeForPassport);
  const by = (domain, kind) => active.filter(
    (assertion) => assertion.domain === domain && assertion.kind === kind,
  );
  const names = allAssertions
    .map(({ assertion }) => assertion)
    .filter((assertion) => assertion.domain === "passport_name" && assertion.kind === "canonical_name");
  const canonical = by("passport_name", "canonical_name").at(-1) ?? null;
  const origin = by("passport_origin", "origin_orientation").at(-1) ?? null;
  const birthPlace = by("geography", "birth_place").at(-1) ?? null;
  const selfDescription = active
    .filter((assertion) =>
      assertion.domain === "self_authored_identity" &&
      assertion.kind === "self_description" &&
      assertion.visibility === "public")
    .at(-1) ?? null;
  if (canonical === null) {
    throw new IntegrityError(`Thread ${threadId} identity ledger has no current canonical_name assertion`);
  }
  if (origin === null) {
    throw new IntegrityError(`Thread ${threadId} identity ledger has no current origin_orientation assertion`);
  }
  const priorNames = names
    .filter((assertion) => assertion.assertionId !== canonical.assertionId)
    .map((assertion) => ({
      meaning: assertion.meaning,
      assertionId: assertion.assertionId,
      effectiveAt: assertion.effectiveAt,
      recordedAt: assertion.recordedAt,
    }));
  const common = {
    threadId,
    canonicalName: canonical.meaning,
    canonicalNameAssertionId: canonical.assertionId,
    priorNames,
    originOrientation: origin.meaning,
    originAssertionId: origin.assertionId,
    createdAt,
    birthPlace: birthPlace?.meaning ?? null,
    birthPlaceAssertionId: birthPlace?.assertionId ?? null,
    publicSelfDescription: selfDescription?.meaning ?? null,
    publicSelfDescriptionAssertionId: selfDescription?.assertionId ?? null,
    currentIdentityViewDigest: view.viewDigest,
    derivationPolicy: view.derivationPolicy,
  };
  const passport = view.derivationPolicy.version === "1"
    ? {
        ...common,
        registryVersion: IDENTITY_DOMAIN_REGISTRY_VERSION,
        registryDigest: IDENTITY_DOMAIN_REGISTRY_DIGEST,
      }
    : {
        ...common,
        registryBindings: view.registryBindings,
      };
  return {
    ...passport,
    passportDigest: `sha256:${sha256(canonicalJson(passport))}`,
  };
}

export function verifyThreadIdentityLedgerIntegrity({
  database,
  threadId,
  thread,
  validatedHistory,
  getMemoryVisualCompanionHistory,
  getPassport,
}) {
  const claims = database.prepare(`
    SELECT DISTINCT claim_id FROM identity_assertion_records
    WHERE thread_id=? ORDER BY claim_id
  `).all(threadId);
  let assertions = 0;
  let acceptedCausal = 0;
  let endogenous = 0;
  const registryVersions = new Set();
  for (const { claim_id: claimId } of claims) {
    const history = validatedHistory(threadId, claimId);
    assertions += history.length;
    history.forEach(({ registryVersion }) => registryVersions.add(registryVersion));
    acceptedCausal += history.filter(
      ({ assertion }) => assertion.behavioralStatus === "accepted_causal",
    ).length;
    endogenous += history.filter(
      ({ assertion }) => assertion.admission.evidenceClassification === "endogenous",
    ).length;
  }

  const memoryRefs = new Set(Array.isArray(thread.memoryRefs) ? thread.memoryRefs : []);
  const storedMemories = database.prepare(
    "SELECT memory_id FROM thread_memories WHERE thread_id=?",
  ).all(threadId);
  for (const row of storedMemories) memoryRefs.add(row.memory_id);
  const visualCompanions = [];
  const memoriesMissingPhoto = [];
  for (const memoryRef of [...memoryRefs].sort()) {
    const visual = verifyMemoryVisualCompanion(database, threadId, memoryRef);
    getMemoryVisualCompanionHistory(threadId, memoryRef);
    if (!memoryPhotoRequirementSatisfied(visual.companion)) {
      memoriesMissingPhoto.push(memoryRef);
    }
    visualCompanions.push({
      memoryRef,
      companionId: visual.companion.companionId,
      revision: visual.companion.revision,
      status: visual.companion.status,
      truthStatus: visual.companion.truthStatus,
      photoRequirementSatisfied: memoryPhotoRequirementSatisfied(visual.companion),
    });
  }

  const passport = getPassport(threadId);
  const admittedRegistryVersions = [...registryVersions].sort();
  const singleRegistryVersion = admittedRegistryVersions.length === 1
    ? admittedRegistryVersions[0]
    : null;
  return {
    ok: true,
    threadId,
    registryVersion: singleRegistryVersion,
    registryDigest: singleRegistryVersion === null ? null : registryDigest(singleRegistryVersion),
    admittedRegistryVersions,
    admittedRegistries: admittedRegistryVersions.map((version) => ({
      version,
      digest: registryDigest(version),
    })),
    derivationPolicy: passport.derivationPolicy,
    claimCount: claims.length,
    assertionCount: assertions,
    acceptedCausalAssertions: acceptedCausal,
    endogenousEvidenceAssertions: endogenous,
    memoryVisualCompanionCount: visualCompanions.length,
    memoryVisualCompanions: visualCompanions,
    memoryPhotoRequirementSatisfied: memoriesMissingPhoto.length === 0,
    memoriesMissingPhotoCount: memoriesMissingPhoto.length,
    memoriesMissingPhoto,
    passportDigest: passport.passportDigest,
    identityViewDigest: passport.currentIdentityViewDigest,
  };
}
