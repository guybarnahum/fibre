// Role in Fibre: Thread Presentation projector for ADR-0053 childhood household
// members as named non-live persons. Enforces ADR-0040 disclosure boundaries:
// public profiles show only explicitly `visibility: "public"` non-live household
// persons without private circumstances, and never mislabel synthetic caregivers
// as live Thread parents.
import {
  normalizeLifeRelation,
  situatedLifeRecordIsCurrent,
} from "fibre/world-kernel/lived-now-contracts";

export const PUBLIC_HOUSEHOLD_PERSONS_CONTRACT = "fibre-public-household-persons-v1";
export const OBSERVATORY_HOUSEHOLD_PERSONS_CONTRACT = "fibre-observatory-household-persons-v1";

const HOUSEHOLD_ROLE_PREFIX = "household_role:";

function householdRoleOf(record) {
  const roleRef = (record.factualRoleRefs ?? []).find(
    (ref) => typeof ref === "string" && ref.startsWith(HOUSEHOLD_ROLE_PREFIX),
  );
  if (roleRef) {
    return roleRef.slice(HOUSEHOLD_ROLE_PREFIX.length).replaceAll("_", " ");
  }
  return record.relationKind.replaceAll("_", " ");
}

function isHouseholdPersonRelation(record) {
  if (!situatedLifeRecordIsCurrent(record)) return false;
  if (record.relatedParty.kind === "thread") return false;
  if (record.geneticContributionRole === "parent_genome_source") return false;
  const hasHouseholdRole = (record.factualRoleRefs ?? []).some(
    (ref) => typeof ref === "string" && ref.startsWith(HOUSEHOLD_ROLE_PREFIX),
  );
  if (hasHouseholdRole) return true;
  return ["social_parent", "adoptive_parent", "sibling", "ancestor", "child"].includes(record.relationKind);
}

function personStatusOf(record) {
  if (record.relatedParty.kind === "human_source") return "human_person";
  return "non_live_household_person";
}

function parseFacts(relationshipFacts = []) {
  const out = {};
  for (const line of Array.isArray(relationshipFacts) ? relationshipFacts : []) {
    const idx = String(line).indexOf(":");
    if (idx <= 0) continue;
    const key = line.slice(0, idx).trim();
    const value = line.slice(idx + 1).trim();
    if (key && value) out[key] = value;
  }
  return Object.freeze(out);
}

// Public projection (ADR-0040): only `visibility === "public"` current non-live
// household persons leave the edge, with private circumstances stripped.
export function projectPublicHouseholdPersons({ lifeRelations = [] } = {}) {
  if (!Array.isArray(lifeRelations)) throw new TypeError("lifeRelations must be an array");
  const persons = [];
  const seen = new Set();
  for (const candidate of lifeRelations) {
    const record = normalizeLifeRelation(candidate);
    if (!isHouseholdPersonRelation(record) || record.visibility !== "public") continue;
    if (seen.has(record.relatedParty.partyId)) continue;
    seen.add(record.relatedParty.partyId);
    persons.push(Object.freeze({
      personId: record.relatedParty.partyId,
      displayName: record.relatedParty.displayName,
      relationKind: record.relationKind,
      householdRole: householdRoleOf(record),
      personStatus: personStatusOf(record),
      isLiveThread: false,
    }));
  }
  return Object.freeze({
    contract: PUBLIC_HOUSEHOLD_PERSONS_CONTRACT,
    persons: Object.freeze(persons),
  });
}

// Operator / Observatory projection: full current non-retracted household cast
// across visibilities with structured life facts for inspection.
export function projectObservatoryHouseholdPersons({ lifeRelations = [] } = {}) {
  if (!Array.isArray(lifeRelations)) throw new TypeError("lifeRelations must be an array");
  const persons = [];
  const seen = new Set();
  for (const candidate of lifeRelations) {
    const record = normalizeLifeRelation(candidate);
    if (!isHouseholdPersonRelation(record)) continue;
    if (seen.has(record.relatedParty.partyId)) continue;
    seen.add(record.relatedParty.partyId);
    const facts = parseFacts(record.relationshipFacts);
    persons.push(Object.freeze({
      relationId: record.relationId,
      personId: record.relatedParty.partyId,
      displayName: record.relatedParty.displayName,
      relationKind: record.relationKind,
      householdRole: householdRoleOf(record),
      personStatus: personStatusOf(record),
      isLiveThread: false,
      visibility: record.visibility,
      provenance: record.provenance,
      aliveAtEntry: facts.alive_at_entry === "yes" ? true : facts.alive_at_entry === "no" ? false : null,
      occupation: facts.occupation ?? null,
      livesAt: facts.lives_at ?? null,
      bornYear: facts.born ? Number(facts.born) : null,
    }));
  }
  return Object.freeze({
    contract: OBSERVATORY_HOUSEHOLD_PERSONS_CONTRACT,
    persons: Object.freeze(persons),
  });
}
