import { localWorldStateStorage } from "./support/world-state-storage-fixture.mjs";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import { openWorldStore } from "../src/persistence.mjs";
import { IDENTITY_ATOMIC_CLAIM_POLICY } from "../src/identity-claim-discipline.mjs";
import { identityDomainV2Definition } from "../src/identity-domain-registry-definition.mjs";
import { identityAssertionId, identityClaimId } from "../src/identity-provenance-domain.mjs";
import { openIdentityStore } from "../src/identity-store.mjs";
import { lifeRelationId } from "../src/situated-life-domain.mjs";
import { openSituatedLifeStore } from "../src/situated-life-store.mjs";

function culturalAssertion({ threadId, kind, claimPredicate, meaning, eventReferences, recordedAt }) {
  const claimId = identityClaimId({ threadId, kind, claimPredicate });
  return {
    assertionId: identityAssertionId({ claimId, revision: 1, recordedAt, meaning }),
    claimId,
    revision: 1,
    threadId,
    domain: "cultural_formation",
    kind,
    claimPredicate,
    meaning,
    provenanceClass: "upbringing_cultural",
    authorship: { kind: "fibre_policy_derived", entityId: "fibre.world-kernel" },
    sourceReferences: [...eventReferences],
    effectiveAt: recordedAt,
    recordedAt,
    visibility: "private",
    status: "current",
    projectionClass: identityDomainV2Definition("cultural_formation").projectionSection,
    behavioralStatus: "context_only",
    admission: {
      policy: { id: "situated_identity_projection", version: "1" },
      claimDiscipline: { ...IDENTITY_ATOMIC_CLAIM_POLICY },
      admittedBy: { entityId: "fibre.world-kernel", kind: "institution", displayName: "Fibre World Kernel" },
      evidenceClassification: "exogenous",
      sourceMode: "fibre_derivation",
    },
  };
}

const fixture = JSON.parse(readFileSync(new URL("../../../fixtures/threads/mina.thread.json", import.meta.url), "utf8"));

function withDb(run) {
  const dir = mkdtempSync(join(tmpdir(), "fibre-situated-grounding-"));
  const db = join(dir, "world.sqlite");
  try { return run(db); } finally { rmSync(dir, { recursive: true, force: true }); }
}

test("situated-life writer requires a persisted evidence reference", () => withDb((db) => {
  const world = openWorldStore(localWorldStateStorage(db));
  world.seedThread(structuredClone(fixture));
  world.close();
  const situated = openSituatedLifeStore(localWorldStateStorage(db));
  const relationId = lifeRelationId({ child: fixture.threadId, parent: "synthetic_mother" });
  assert.throws(() => situated.recordLifeRelation({
    relationId,
    revision: 1,
    threadId: fixture.threadId,
    relatedParty: { partyId: "ancestor.synthetic.mother", kind: "synthetic_ancestor", displayName: "Ji-eun Park" },
    relationKind: "biological_parent",
    geneticContributionRole: "parent_genome_source",
    sourceReferences: ["evt_missing_reference"],
    validFrom: null,
    validTo: null,
    visibility: "private",
    provenance: "genesis_created",
    recordedAt: "2026-08-13T16:00:00Z",
  }), /unresolved evidence reference/i);
  assert.deepEqual(situated.listCurrentLifeRelations(fixture.threadId), []);
  situated.close();
}));

test("direct IdentityStore requires a real lived-event witness", () => withDb((db) => {
  const world = openWorldStore(localWorldStateStorage(db));
  world.seedThread(structuredClone(fixture));
  world.close();
  const identity = openIdentityStore(localWorldStateStorage(db));
  const candidate = culturalAssertion({
    threadId: fixture.threadId,
    kind: "cultural_practice",
    claimPredicate: { subject: "self", predicate: "participated_in_ritual", object: "Seollal" },
    meaning: "Mina participated in Seollal observances during childhood.",
    eventReferences: ["evt_missing_reference"],
    recordedAt: "2026-08-13T16:02:00Z",
  });
  assert.throws(() => identity.recordAssertion(candidate), /unresolved evidence reference|lived Thread-event witness/i);
  identity.close();
}));

test("THREAD_SEEDED bookkeeping cannot establish lived cultural formation", () => withDb((db) => {
  const world = openWorldStore(localWorldStateStorage(db));
  world.seedThread(structuredClone(fixture));
  const seedEvent = world.listEvents(fixture.threadId).find((event) => event.eventType === "THREAD_SEEDED");
  assert.ok(seedEvent, "fixture seed event must exist");
  world.close();

  const identity = openIdentityStore(localWorldStateStorage(db));
  const candidate = culturalAssertion({
    threadId: fixture.threadId,
    kind: "cultural_practice",
    claimPredicate: { subject: "self", predicate: "participated_in_ritual", object: "Seollal" },
    meaning: "Mina participated in Seollal observances during childhood.",
    eventReferences: [seedEvent.eventId],
    recordedAt: "2026-08-13T16:03:00Z",
  });
  assert.throws(() => identity.recordAssertion(candidate), /unresolved evidence reference|lived Thread-event witness/i);
  identity.close();
}));
