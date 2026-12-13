// Role in Fibre: World Kernel Genesis & Identity repair service
// (`createThreadGenesisRepairService`). Coordinates read-only diagnosis,
// explicit identity/raised-language updates, versioned migrations, and safe
// non-destructive Presentation/visual repairs.
//
// Where this sits in Fibre:
//   Layer 5 (Birth, Lineage & Genesis). Companion modules:
//     - `thread-genesis-repair-diagnostics.mjs` : pure finding & health rules
//     - `thread-genesis-repair-migrations.mjs`  : explicit migration executors
//     - `thread-genesis-repair-api.mjs`         : HTTP adapter for operator calls
//
// Key invariants (for humans & AI):
//   - `repair()` is strictly non-destructive: whenever any finding is
//     `migration_required` or `operator_decision_required`, `repair()` records
//     `blocked: true` and performs zero automated writes.
//   - Every operator mutation requires an idempotent `operationKey` /
//     `migrationKey` / `repairKey` and emits structured audit entries when an
//     `activityRecorder` is configured.
import {
  currentCanonicalPortrait,
  finding,
  identityCompleteness,
  overall,
  physicalAppearanceFindings,
  presentationPortraitObjectRef,
  presentationVisualState,
  symbolicGenomeFindings,
  text,
  visualEmbodimentFindings,
} from "./thread-genesis-repair-diagnostics.mjs";
import { runThreadMigration } from "./thread-genesis-repair-migrations.mjs";

const OPERATION_KEY = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,220}$/u;

function requireMethod(name, value, method) {
  if (!value || typeof value[method] !== "function") throw new TypeError(`${name} must expose ${method}()`);
  return value;
}

function optionalActivity(value) {
  if (value === null || value === undefined) return null;
  if (typeof value.record !== "function") throw new TypeError("repair activity recorder must expose record()");
  return value;
}

async function record(activity, entry) {
  if (activity === null) return;
  try { await activity.record(entry); } catch { /* Best-effort telemetry; never block Genesis repair. */ }
}

function operationKey(name, value) {
  if (typeof value !== "string" || !OPERATION_KEY.test(value)) {
    throw new TypeError(`${name} must be a Fibre identifier up to 221 characters`);
  }
  return value;
}

function childOperation(root, child) {
  return `${root}.${child}`;
}

export function createThreadGenesisRepairService({
  worldReader,
  civilRegistry,
  embodimentReader,
  presentationReader,
  presentationDelivery,
  visualReconciler,
  genesisSexEvidence,
  genesisSexMigrator,
  symbolicGenomeMigrator = null,
  physicalGenomeMigrator = null,
  visualIdentityRepairService = null,
  genesisAuthority,
  identityUpdater,
  activityRecorder = null,
  calibrationModelProvider = null,
} = {}) {
  requireMethod("worldReader", worldReader, "getThread");
  requireMethod("civilRegistry", civilRegistry, "getCivilRegistrationByThreadId");
  requireMethod("embodimentReader", embodimentReader, "listCurrent");
  if (!presentationReader || typeof presentationReader.getSnapshot !== "function") {
    throw new TypeError("presentationReader must expose getSnapshot()");
  }
  requireMethod("presentationDelivery", presentationDelivery, "rebuildThreadPresentation");
  requireMethod("visualReconciler", visualReconciler, "reconcileThread");
  requireMethod("genesisSexEvidence", genesisSexEvidence, "resolve");
  requireMethod("genesisSexMigrator", genesisSexMigrator, "migrate");
  if (symbolicGenomeMigrator !== null) {
    requireMethod("symbolicGenomeMigrator", symbolicGenomeMigrator, "inspectThreadGenomeMigration");
    requireMethod("symbolicGenomeMigrator", symbolicGenomeMigrator, "migrateThreadGenomeV1ToV2");
  }
  if (physicalGenomeMigrator !== null) requireMethod("physicalGenomeMigrator", physicalGenomeMigrator, "migrate");
  if (visualIdentityRepairService !== null) requireMethod("visualIdentityRepairService", visualIdentityRepairService, "repair");
  requireMethod("genesisAuthority", genesisAuthority, "getRaisedLanguagesForThread");
  requireMethod("genesisAuthority", genesisAuthority, "correctRaisedLanguages");
  requireMethod("identityUpdater", identityUpdater, "update");
  if (calibrationModelProvider !== null && typeof calibrationModelProvider !== "function") {
    throw new TypeError("calibrationModelProvider must be a function or null");
  }
  const activity = optionalActivity(activityRecorder);
  const recordActivity = (entry) => record(activity, entry);

  async function diagnose(threadId) {
    const thread = worldReader.getThread(threadId, { required: false });
    if (thread === null) {
      return Object.freeze({
        threadId,
        health: "unrecoverable",
        exists: false,
        identity: null,
        presentation: null,
        findings: Object.freeze([
          finding("THREAD_NOT_FOUND", "unrecoverable", null, {
            reason: "Activity references this identifier, but World has no admitted Thread",
          }),
        ]),
      });
    }

    const registration = civilRegistry.getCivilRegistrationByThreadId(threadId, { required: false });
    const embodiment = currentCanonicalPortrait(embodimentReader, threadId);
    const presentation = await presentationReader.getSnapshot(threadId);
    const sexEvidence = text(thread.identity?.sex) === null ? genesisSexEvidence.resolve(threadId) : null;
    const visualState = presentationVisualState(presentation, embodiment);
    const raisedLanguages = genesisAuthority.getRaisedLanguagesForThread(threadId, { required: false })?.languages ?? [];
    const completeness = identityCompleteness(thread, registration, presentation, sexEvidence, raisedLanguages);

    const findings = [
      ...completeness.findings,
      ...physicalAppearanceFindings({
        thread,
        threadId,
        physicalGenomeMigrator,
        calibrationModel: calibrationModelProvider?.() ?? null,
      }),
      ...symbolicGenomeFindings(symbolicGenomeMigrator, threadId),
      ...visualEmbodimentFindings({ thread, embodiment, presentation, visualState }),
    ];

    return Object.freeze({
      threadId,
      health: overall(findings),
      exists: true,
      identity: completeness.facts,
      presentation: Object.freeze({
        portraitObjectRef: visualState === "projected" ? presentationPortraitObjectRef(presentation, embodiment) : null,
      }),
      findings: Object.freeze(findings),
    });
  }

  async function updateIdentity(threadId, { operationKey: requestedKey, name, sex, birthDate } = {}) {
    const root = operationKey("operationKey", requestedKey);
    const before = await diagnose(threadId);
    if (!before.exists) return Object.freeze({ threadId, operationKey: root, before, after: before, changed: false });
    const thread = worldReader.getThread(threadId);
    const result = identityUpdater.update(thread, { name, sex, birthDate, operationKey: root });
    await recordActivity({
      threadId,
      operationId: root,
      stage: "thread.identity.update",
      status: "succeeded",
      attempt: 1,
      evidence: { eventId: result.eventId, changes: Object.keys(result.changes ?? {}) },
    });
    const after = await diagnose(threadId);
    return Object.freeze({ threadId, operationKey: root, before, after, changed: result.changed === true, result });
  }

  async function updateRaisedLanguages(threadId, { operationKey: requestedKey, languages } = {}) {
    const root = operationKey("operationKey", requestedKey);
    const before = await diagnose(threadId);
    if (!before.exists) return Object.freeze({ threadId, operationKey: root, before, after: before, changed: false });
    const result = genesisAuthority.correctRaisedLanguages(threadId, { languages, operationKey: root });
    await recordActivity({
      threadId,
      operationId: root,
      stage: "thread.genesis.raised_languages.correct",
      status: "succeeded",
      attempt: 1,
      evidence: { correctionId: result.correctionId, changed: result.changed === true },
    });
    const after = await diagnose(threadId);
    return Object.freeze({ threadId, operationKey: root, before, after, changed: result.changed === true, result });
  }

  async function migrate(threadId, { migrationId, migrationKey, input = null } = {}) {
    const root = operationKey("migrationKey", migrationKey);
    return runThreadMigration({
      worldReader,
      embodimentReader,
      genesisSexEvidence,
      genesisSexMigrator,
      symbolicGenomeMigrator,
      physicalGenomeMigrator,
      visualIdentityRepairService,
      diagnose,
      recordActivity,
    }, threadId, { migrationId, root, input });
  }

  async function repair(threadId, { repairKey } = {}) {
    const root = operationKey("repairKey", repairKey);
    const before = await diagnose(threadId);
    if (!before.exists) {
      return Object.freeze({ threadId, repairKey: root, before, after: before, actions: Object.freeze([]) });
    }

    const migrationBlocked = before.findings.some((entry) => entry.state === "migration_required");
    const decisionBlocked = before.findings.some((entry) => entry.state === "operator_decision_required");
    const blocked = migrationBlocked || decisionBlocked;
    const actionable = before.findings
      .filter((entry) => entry.state === "repairable" && entry.action !== null)
      .map((entry) => entry.code);
    await recordActivity({
      threadId,
      operationId: root,
      stage: "thread.repair.start",
      status: "succeeded",
      attempt: 1,
      evidence: { findingCodes: actionable, blocked },
    });

    const actions = [];
    const afterGeography = await diagnose(threadId);
    if (!blocked && afterGeography.findings.some((entry) => entry.action === "rebuild_presentation")) {
      const result = await presentationDelivery.rebuildThreadPresentation(threadId);
      actions.push(Object.freeze({ action: "rebuild_presentation", result }));
      await recordActivity({
        threadId,
        operationId: childOperation(root, "presentation"),
        parentOperationId: root,
        stage: "thread.repair.presentation_rebuild",
        status: "succeeded",
        attempt: 1,
        evidence: { genesisId: result.genesisId, rebuilt: result.rebuilt === true },
      });
    }

    let afterPresentation = await diagnose(threadId);
    if (!blocked && afterPresentation.findings.some((entry) => entry.action === "reconcile_identity_projection")) {
      const identityProjection = requireMethod(
        "presentationDelivery",
        presentationDelivery,
        "reconcileThreadPresentationIdentity",
      );
      const result = await identityProjection.reconcileThreadPresentationIdentity(threadId);
      actions.push(Object.freeze({ action: "reconcile_identity_projection", result }));
      await recordActivity({
        threadId,
        operationId: childOperation(root, "identity_projection"),
        parentOperationId: root,
        stage: "thread.repair.identity_projection",
        status: "succeeded",
        attempt: 1,
        evidence: { reconciled: result.reconciled === true },
      });
      afterPresentation = await diagnose(threadId);
    }

    if (!blocked && afterPresentation.findings.some((entry) => entry.action === "reconcile_visual_publication")) {
      const result = await visualReconciler.reconcileThread({
        threadId,
        regenerationKey: root,
        activityContext: { repairKey: root, parentOperationId: childOperation(root, "visual") },
      });
      actions.push(Object.freeze({ action: "reconcile_visual_publication", result }));
      await recordActivity({
        threadId,
        operationId: childOperation(root, "visual"),
        parentOperationId: root,
        stage: "thread.repair.visual_reconcile",
        status: "succeeded",
        attempt: 1,
        evidence: { stage: result.stage, complete: result.complete === true },
      });
    }

    const after = await diagnose(threadId);
    await recordActivity({
      threadId,
      operationId: childOperation(root, "complete"),
      parentOperationId: root,
      stage: "thread.repair.complete",
      status: "succeeded",
      attempt: 1,
      evidence: {
        health: after.health,
        remaining: after.findings.filter((entry) => entry.state !== "healthy").map((entry) => entry.code),
      },
    });
    return Object.freeze({
      threadId,
      repairKey: root,
      before,
      after,
      actions: Object.freeze(actions),
    });
  }

  return Object.freeze({ diagnose, updateIdentity, updateRaisedLanguages, migrate, repair });
}
