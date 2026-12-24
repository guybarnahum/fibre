// Role in Fibre: World Kernel admission of ADR-0053 childhood household members
// as named, non-live persons held in `life_relation_records`. Distinguishes
// household caregivers/kin from live Thread parents and genetic ancestors:
// `geneticContributionRole` stays `"none"` and bare role labels are rejected.
import {
  assertId,
  assertIsoTimestamp,
  assertPlainObject,
  assertStringArray,
  canonicalJson,
  sha256,
} from "./persistence-common.mjs";
import { lifeRelationId } from "./situated-life-domain.mjs";

const GENERIC_ROLE_LABEL_RE = /^(?:my\s+)?(?:mother|father|parent|caregiver|sibling|brother|sister|aunt|uncle|grandmother|grandfather|grandparent|cousin|teacher|friend|neighbor|neighbour|classmate|peer|elder|relative|unknown|unnamed)$/iu;

const ALLOWED_HOUSEHOLD_RELATION_KINDS = new Set([
  "social_parent",
  "sibling",
  "ancestor",
  "child",
  "social_contact",
]);

const ALLOWED_DAILY_SCHEDULES = new Set(["home", "works", "studies"]);

const normalizeRole = (role) => String(role ?? "").trim().toLowerCase().replace(/[^a-z0-9]+/gu, "_").replace(/^_|_$/gu, "");
const cleanFact = (value, max = 140) => {
  const text = String(value ?? "").trim().replace(/\s+/gu, " ");
  if (!text) return null;
  return text.length <= max ? text : `${text.slice(0, max - 1).trimEnd()}…`;
};

export function householdMemberPartyId({ threadId, name, role }) {
  assertId("household member threadId", threadId);
  const cleanName = String(name ?? "").trim().toLowerCase();
  const cleanRole = normalizeRole(role);
  if (!cleanName || !cleanRole) throw new TypeError("household member requires name and role");
  return `person_hh_${sha256(canonicalJson({ threadId, name: cleanName, role: cleanRole })).slice(0, 24)}`;
}

// Map a household role to a canonical LIFE_RELATION_KINDS entry without ever
// claiming `biological_parent` or `parent_genome_source` for synthetic kin.
export function relationKindForHouseholdRole(role) {
  const key = normalizeRole(role);
  if (/(?:^|_)(?:grandmother|grandfather|grandparent|aunt|uncle|elder|great)(?:$|_)/u.test(key)) {
    return "ancestor";
  }
  if (/(?:^|_)(?:mother|father|mom|dad|parent|stepmother|stepfather|guardian|caregiver)(?:$|_)/u.test(key)) {
    return "social_parent";
  }
  if (/(?:^|_)(?:sister|brother|sibling|twin)(?:$|_)/u.test(key)) {
    return "sibling";
  }
  if (/(?:^|_)(?:daughter|son|child)(?:$|_)/u.test(key)) {
    return "child";
  }
  return "social_contact";
}

function relatedPartyKindForRole(relationKind) {
  return relationKind === "social_parent" || relationKind === "ancestor"
    ? "synthetic_ancestor"
    : "unknown";
}

function buildRelationshipFacts(member, standing = null) {
  const facts = [];
  const add = (label, value) => {
    const clean = cleanFact(value);
    if (clean) facts.push(`${label}: ${clean}`);
  };
  add("role", member.role);
  if (Number.isSafeInteger(member.birthYear)) add("born", String(member.birthYear));
  add("occupation", member.occupation);
  if (typeof member.aliveAtEntry === "boolean") {
    add("alive_at_entry", member.aliveAtEntry ? "yes" : "no");
  }
  if (typeof member.livedWithChild === "boolean") {
    add("lived_with_child", member.livedWithChild ? "yes" : "no");
  }
  if (typeof member.livesAtHome === "boolean") {
    add("lives_at_home", member.livesAtHome ? "yes" : "no");
  }
  if (typeof member.dailySchedule === "string" && ALLOWED_DAILY_SCHEDULES.has(member.dailySchedule)) {
    add("daily_schedule", member.dailySchedule);
  }
  add("lives_at", member.livesAt);
  add("circumstances", member.circumstances);
  add("standing", standing);
  return [...new Set(facts)];
}

export function admitChildhoodHouseholdRelations({
  situatedLifeStore,
  threadId,
  household,
  formationRelations = [],
  sourceReferences,
  recordedAt,
  defaultVisibility = "restricted",
} = {}) {
  if (!situatedLifeStore || typeof situatedLifeStore.recordLifeRelation !== "function") {
    throw new TypeError("admitChildhoodHouseholdRelations requires situatedLifeStore");
  }
  assertId("household relations threadId", threadId);
  assertPlainObject("household", household);
  if (!Array.isArray(household.members) || household.members.length === 0) {
    throw new TypeError("household.members must contain at least one member");
  }
  assertStringArray("household relations sourceReferences", sourceReferences);
  if (sourceReferences.length === 0) throw new TypeError("sourceReferences must not be empty");
  assertIsoTimestamp("household relations recordedAt", recordedAt);

  const standingByName = new Map();
  for (const rel of Array.isArray(formationRelations) ? formationRelations : []) {
    const key = String(rel?.name ?? "").trim().toLowerCase();
    if (key && typeof rel?.standing === "string" && rel.standing.trim() !== "") {
      standingByName.set(key, rel.standing.trim());
    }
  }

  const admitted = [];
  const seenPartyIds = new Set();
  for (const member of household.members) {
    const displayName = String(member?.name ?? "").trim().replace(/\s+/gu, " ");
    const role = String(member?.role ?? "").trim();
    if (!displayName || GENERIC_ROLE_LABEL_RE.test(displayName)) {
      throw new TypeError(`household member must carry a real personal name, not bare role "${displayName}"`);
    }
    if (!role) throw new TypeError(`household member ${displayName} requires a role`);

    const relationKind = typeof member?.relationKind === "string" && ALLOWED_HOUSEHOLD_RELATION_KINDS.has(member.relationKind)
      ? member.relationKind
      : relationKindForHouseholdRole(role);
    const partyId = householdMemberPartyId({ threadId, name: displayName, role });
    if (seenPartyIds.has(partyId)) continue;
    seenPartyIds.add(partyId);

    const relationId = lifeRelationId({ threadId, partyId, relationKind });
    const existing = situatedLifeStore.lifeRelationHistory(threadId, relationId, { required: false });
    if (existing.length > 0) {
      admitted.push(existing.at(-1));
      continue;
    }

    const facts = buildRelationshipFacts(member, standingByName.get(displayName.toLowerCase()) ?? null);
    const record = situatedLifeStore.recordLifeRelation({
      relationId,
      revision: 1,
      threadId,
      relatedParty: {
        partyId,
        kind: relatedPartyKindForRole(relationKind),
        displayName,
      },
      relationKind,
      geneticContributionRole: "none",
      factualRoleRefs: [`household_role:${normalizeRole(role)}`],
      ...(facts.length > 0 ? { relationshipFacts: facts } : {}),
      sourceReferences,
      validFrom: null,
      validTo: null,
      visibility: member.visibility ?? defaultVisibility,
      status: "current",
      provenance: "genesis_created",
      recordedAt,
    });
    admitted.push(record);
  }

  return Object.freeze(admitted);
}
