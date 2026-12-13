// Role in Fibre: Explicit operator-confirmed Thread migration executors
// (`physical_embodiment_v2`, `symbolic_genome_v1_to_v2`, `genesis_sex_v1`).
//
// Where this sits in Fibre:
//   Layer 5 (Birth, Lineage & Genesis). Invoked exclusively by
//   `thread-genesis-repair-service.mjs` after validating an operator's
//   `migrationKey` and checking that `diagnose()` advertises the migration.
//
// Key invariants (for humans & AI):
//   - Migrations are idempotent per `migrationKey` and append-only in World
//     history; they NEVER silently rewrite historical Genesis records.
//   - `physical_embodiment_v2` has two distinct branches:
//       1. Visual-model-only upgrade (`CANONICAL_VISUAL_MODEL_OUTDATED`):
//          regenerates the geometry-first visual specification WITHOUT mutating
//          the Thread's current physical genome.
//       2. Full physical genome + canonical visual migration: upgrades or
//          recalculates the physical genome from durable/supplied parental
//          ancestry, then establishes or repairs the canonical visual root.
//   - `symbolic_genome_v1_to_v2` and `genesis_sex_v1` reject unexpected
//     operator input so authority stays strictly grounded in recorded provenance.
import { PHYSICAL_GENOME_VERSION } from "#core/src/human-appearance/index.mjs";
import { canonicalVisualSpecificationFromPhysicalGenome } from "./canonical-visual-identity-from-physical-genome.mjs";
import { embodimentSpecificationDigest } from "./embodiment-domain.mjs";
import { birthplacePhysicalMigrationSuggestion } from "./thread-appearance-defaults.mjs";
import {
  currentCanonicalPortrait,
  latestPhysicalEvidence,
} from "./thread-genesis-repair-diagnostics.mjs";

function childOperation(root, child) {
  return `${root}.${child}`;
}

function migrationInput(value) {
  if (value === null || value === undefined) return null;
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new TypeError("migration input must be an object or null");
  }
  return value;
}

async function migrateVisualModelOnly({
  threadId,
  migrationId,
  root,
  suppliedInput,
  before,
  worldReader,
  embodimentReader,
  visualIdentityRepairService,
  diagnose,
  recordActivity,
}) {
  if (typeof suppliedInput?.reason !== "string" || suppliedInput.reason.trim().length < 16) {
    throw new TypeError("visual appearance model upgrade requires a meaningful reason");
  }
  const current = worldReader.getThread(threadId);
  if (current.genome?.physical?.version !== PHYSICAL_GENOME_VERSION) {
    throw new TypeError("visual appearance model upgrade requires the current physical genome");
  }
  if (typeof current.identity?.sex !== "string" || current.identity.sex.trim() === "") {
    throw new TypeError("visual appearance model upgrade requires authoritative Thread sex");
  }
  const currentPortrait = currentCanonicalPortrait(embodimentReader, threadId);
  if (currentPortrait?.status !== "available" || typeof currentPortrait?.asset?.referenceObjectRef !== "string") {
    throw new TypeError("visual appearance model upgrade requires the admitted canonical root");
  }
  const specification = canonicalVisualSpecificationFromPhysicalGenome({
    threadId,
    sex: current.identity.sex,
    physicalGenome: current.genome.physical,
  });
  const specificationDigest = embodimentSpecificationDigest(specification);

  await recordActivity({
    threadId,
    operationId: root,
    stage: "thread.migration.start",
    status: "succeeded",
    attempt: 1,
    evidence: { migrationId, scope: "canonical_visual_model" },
  });
  const visualResult = visualIdentityRepairService.repair({
    threadId,
    operationKey: childOperation(root, "canonical_visual"),
    correctedSpecification: specification,
    reason: suppliedInput.reason.trim(),
    evidenceReferences: [],
  });
  await recordActivity({
    threadId,
    operationId: childOperation(root, "canonical_visual"),
    parentOperationId: root,
    stage: "thread.migration.canonical_visual",
    status: "succeeded",
    attempt: 1,
    evidence: {
      migrationId,
      specificationDigest,
      reused: visualResult.reused === true,
      physicalGenomeChanged: false,
    },
  });
  const after = await diagnose(threadId);
  await recordActivity({
    threadId,
    operationId: childOperation(root, "complete"),
    parentOperationId: root,
    stage: "thread.migration.complete",
    status: "succeeded",
    attempt: 1,
    evidence: { migrationId, health: after.health },
  });
  return Object.freeze({
    threadId,
    migrationId,
    migrationKey: root,
    before,
    after,
    migrated: false,
    physicalMigrated: false,
    visualMigrated: visualResult.reused !== true,
    result: null,
    visualIdentityCorrection: visualResult,
  });
}

async function migratePhysicalEmbodiment({
  threadId,
  migrationId,
  root,
  suppliedInput,
  worldReader,
  embodimentReader,
  physicalGenomeMigrator,
  visualIdentityRepairService,
  diagnose,
  recordActivity,
}) {
  if (visualIdentityRepairService === null) {
    throw new TypeError("physical appearance migration is unavailable");
  }
  const before = await diagnose(threadId);
  if (!before.exists) {
    return Object.freeze({ threadId, migrationId, migrationKey: root, before, after: before, migrated: false });
  }

  const visualModelUpgrade = before.findings.find((entry) => entry.code === "CANONICAL_VISUAL_MODEL_OUTDATED") ?? null;
  if (visualModelUpgrade !== null) {
    return migrateVisualModelOnly({
      threadId,
      migrationId,
      root,
      suppliedInput,
      before,
      worldReader,
      embodimentReader,
      visualIdentityRepairService,
      diagnose,
      recordActivity,
    });
  }

  if (physicalGenomeMigrator === null) {
    throw new TypeError("physical appearance migration is unavailable");
  }
  const priorEvidence = latestPhysicalEvidence(physicalGenomeMigrator, threadId);
  const currentThread = worldReader.getThread(threadId);
  const suggestion = birthplacePhysicalMigrationSuggestion(currentThread.identity);
  const acceptedSuggestion = suggestion !== null
    && suppliedInput?.maternalOrigin === suggestion.maternal.origin
    && suppliedInput?.maternalReferencePopulation === suggestion.maternal.referencePopulation
    && suppliedInput?.paternalOrigin === suggestion.paternal.origin
    && suppliedInput?.paternalReferencePopulation === suggestion.paternal.referencePopulation;
  const physicalAncestry = suppliedInput?.physicalAncestry ?? (
    suppliedInput?.maternalOrigin && suppliedInput?.maternalReferencePopulation
    && suppliedInput?.paternalOrigin && suppliedInput?.paternalReferencePopulation
      ? {
        maternal: [{
          ...(acceptedSuggestion && suggestion.maternal.populationId
            ? { populationId: suggestion.maternal.populationId }
            : {}),
          population: String(suppliedInput.maternalOrigin).trim(),
          share: 1,
          referencePopulation: String(suppliedInput.maternalReferencePopulation).trim(),
        }],
        paternal: [{
          ...(acceptedSuggestion && suggestion.paternal.populationId
            ? { populationId: suggestion.paternal.populationId }
            : {}),
          population: String(suppliedInput.paternalOrigin).trim(),
          share: 1,
          referencePopulation: String(suppliedInput.paternalReferencePopulation).trim(),
        }],
      }
      : priorEvidence?.physicalAncestry ?? null
  );
  if (!physicalAncestry || typeof suppliedInput?.reason !== "string" || suppliedInput.reason.trim().length < 16) {
    throw new TypeError("physical_embodiment_v2 requires durable or supplied maternal/paternal physical ancestry and a meaningful reason");
  }
  const available = before.findings.some((entry) => entry.migration?.id === migrationId);
  if (!available && worldReader.getThread(threadId).genome?.physical?.version !== PHYSICAL_GENOME_VERSION) {
    throw new TypeError(`migration ${migrationId} is not available for Thread ${threadId}`);
  }

  await recordActivity({
    threadId,
    operationId: root,
    stage: "thread.migration.start",
    status: "succeeded",
    attempt: 1,
    evidence: { migrationId },
  });

  const current = worldReader.getThread(threadId);
  if (typeof current.identity?.sex !== "string" || current.identity.sex.trim() === "") {
    throw new TypeError("physical appearance migration requires authoritative Thread sex");
  }
  const currentPortrait = currentCanonicalPortrait(embodimentReader, threadId);
  if (currentPortrait !== null
    && current.genome?.physical?.version !== PHYSICAL_GENOME_VERSION
    && (currentPortrait.status !== "available" || typeof currentPortrait.asset?.referenceObjectRef !== "string")
  ) {
    throw new TypeError("physical appearance migration requires the admitted canonical root");
  }
  const genomeResult = physicalGenomeMigrator.migrate(current, {
    physicalAncestry,
    operationKey: root,
  });
  const specification = canonicalVisualSpecificationFromPhysicalGenome({
    threadId,
    sex: genomeResult.thread.identity.sex,
    physicalGenome: genomeResult.physicalGenome,
  });
  const specificationDigest = embodimentSpecificationDigest(specification);
  let visualResult;
  if (currentPortrait?.specificationDigest === specificationDigest) {
    visualResult = Object.freeze({
      threadId,
      operationKey: childOperation(root, "canonical_visual"),
      reused: true,
      embodiment: currentPortrait,
    });
  } else if (currentPortrait === null) {
    visualResult = visualIdentityRepairService.establish({
      threadId,
      operationKey: childOperation(root, "canonical_visual"),
      specification,
      reason: suppliedInput.reason.trim(),
      evidenceReferences: [genomeResult.eventId],
    });
  } else {
    if (currentPortrait.status !== "available" || typeof currentPortrait.asset?.referenceObjectRef !== "string") {
      throw new TypeError("physical appearance migration can resume only from its matching canonical specification");
    }
    visualResult = visualIdentityRepairService.repair({
      threadId,
      operationKey: childOperation(root, "canonical_visual"),
      correctedSpecification: specification,
      reason: suppliedInput.reason.trim(),
      evidenceReferences: [genomeResult.eventId],
    });
  }

  await recordActivity({
    threadId,
    operationId: childOperation(root, "physical_genome"),
    parentOperationId: root,
    stage: "thread.migration.physical_genome",
    status: "succeeded",
    attempt: 1,
    evidence: {
      migrationId,
      eventId: genomeResult.eventId,
      migrated: genomeResult.migrated === true,
      reusedAncestryEventId: priorEvidence?.eventId ?? null,
    },
  });
  await recordActivity({
    threadId,
    operationId: childOperation(root, "canonical_visual"),
    parentOperationId: root,
    stage: "thread.migration.canonical_visual",
    status: "succeeded",
    attempt: 1,
    evidence: { migrationId, specificationDigest, reused: visualResult.reused === true },
  });

  const after = await diagnose(threadId);
  await recordActivity({
    threadId,
    operationId: childOperation(root, "complete"),
    parentOperationId: root,
    stage: "thread.migration.complete",
    status: "succeeded",
    attempt: 1,
    evidence: { migrationId, health: after.health },
  });
  return Object.freeze({
    threadId,
    migrationId,
    migrationKey: root,
    before,
    after,
    migrated: genomeResult.migrated === true,
    result: genomeResult,
    visualIdentityCorrection: visualResult,
  });
}

async function migrateSymbolicGenome({
  threadId,
  migrationId,
  root,
  suppliedInput,
  symbolicGenomeMigrator,
  diagnose,
  recordActivity,
}) {
  if (symbolicGenomeMigrator === null) throw new TypeError("symbolic genome migration is unavailable");
  if (suppliedInput !== null && Object.keys(suppliedInput).length !== 0) {
    throw new TypeError("symbolic_genome_v1_to_v2 does not accept operator input");
  }
  const before = await diagnose(threadId);
  if (!before.exists) {
    return Object.freeze({ threadId, migrationId, migrationKey: root, before, after: before, migrated: false });
  }
  const available = before.findings.some((entry) => entry.migration?.id === migrationId);
  if (!available) throw new TypeError(`migration ${migrationId} is not available for Thread ${threadId}`);

  await recordActivity({
    threadId,
    operationId: root,
    stage: "thread.migration.start",
    status: "succeeded",
    attempt: 1,
    evidence: { migrationId },
  });
  const result = symbolicGenomeMigrator.migrateThreadGenomeV1ToV2(threadId);
  await recordActivity({
    threadId,
    operationId: childOperation(root, "symbolic_genome"),
    parentOperationId: root,
    stage: "thread.migration.symbolic_genome",
    status: "succeeded",
    attempt: 1,
    evidence: {
      migrationId,
      migrated: result.migrated === true,
      genomes: result.genomes.map(({ genomeId, beforeDigest, afterDigest }) => ({ genomeId, beforeDigest, afterDigest })),
    },
  });
  const after = await diagnose(threadId);
  await recordActivity({
    threadId,
    operationId: childOperation(root, "complete"),
    parentOperationId: root,
    stage: "thread.migration.complete",
    status: "succeeded",
    attempt: 1,
    evidence: { migrationId, health: after.health },
  });
  return Object.freeze({ threadId, migrationId, migrationKey: root, before, after, migrated: result.migrated === true, result });
}

async function migrateGenesisSex({
  threadId,
  migrationId,
  root,
  suppliedInput,
  worldReader,
  genesisSexEvidence,
  genesisSexMigrator,
  diagnose,
  recordActivity,
}) {
  if (suppliedInput !== null && Object.keys(suppliedInput).length !== 0) {
    throw new TypeError("genesis_sex_v1 does not accept operator input");
  }
  const before = await diagnose(threadId);
  if (!before.exists) {
    return Object.freeze({ threadId, migrationId, migrationKey: root, before, after: before, migrated: false });
  }
  const available = before.findings.some((entry) => entry.migration?.id === migrationId);
  if (!available) throw new TypeError(`migration ${migrationId} is not available for Thread ${threadId}`);

  await recordActivity({
    threadId,
    operationId: root,
    stage: "thread.migration.start",
    status: "succeeded",
    attempt: 1,
    evidence: { migrationId },
  });
  const thread = worldReader.getThread(threadId);
  const evidence = genesisSexEvidence.resolve(threadId);
  if (evidence === null) throw new Error(`Thread ${threadId} no longer has authoritative Genesis sex evidence`);
  const result = genesisSexMigrator.migrate(thread, { evidence });
  await recordActivity({
    threadId,
    operationId: childOperation(root, "genesis_sex"),
    parentOperationId: root,
    stage: "thread.migration.genesis_sex",
    status: "succeeded",
    attempt: 1,
    evidence: { migrationId, eventId: result.eventId, genesisId: evidence.genesisId, migrated: result.migrated === true },
  });
  const after = await diagnose(threadId);
  await recordActivity({
    threadId,
    operationId: childOperation(root, "complete"),
    parentOperationId: root,
    stage: "thread.migration.complete",
    status: "succeeded",
    attempt: 1,
    evidence: { migrationId, health: after.health },
  });
  return Object.freeze({ threadId, migrationId, migrationKey: root, before, after, migrated: result.migrated === true, result });
}

export async function runThreadMigration(deps, threadId, { migrationId, root, input = null }) {
  const suppliedInput = migrationInput(input);
  if (migrationId === "physical_embodiment_v2") {
    return migratePhysicalEmbodiment({ ...deps, threadId, migrationId, root, suppliedInput });
  }
  if (migrationId === "symbolic_genome_v1_to_v2") {
    return migrateSymbolicGenome({ ...deps, threadId, migrationId, root, suppliedInput });
  }
  if (migrationId === "genesis_sex_v1") {
    return migrateGenesisSex({ ...deps, threadId, migrationId, root, suppliedInput });
  }
  throw new TypeError("unsupported Thread migration");
}
