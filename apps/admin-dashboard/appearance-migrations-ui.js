import { populationLabAffectedThreadIds } from "./population-lab-adoption.js";
import { actionFields, openThreadActionDialog } from "./thread-action-dialog.js";
import { watchAdminLive } from "./admin-live.js";
import { decorateActionButton } from "./fa-icons.js";
import { createThreadLocation } from "./thread-person-ui.js";
import {
  postThreadAppearanceRepair,
  requestThreadAppearanceHealth,
  threadAppearanceState,
} from "./thread-appearance-ui.js";
import { threadViewKey } from "./view-invalidation.js";
import {
  defaultMigrationInputFromFields,
  mergePendingMigrationCandidates,
  migrationOrigin,
  migrationReason,
} from "./appearance-coverage-model.mjs";
import { el, threadIdentity } from "./appearance-dom-ui.js";

export function createAppearanceMigrationsController({
  migrations,
  getSnapshot,
  getCurrentCalibrationAdoptions,
  loadAppearanceCoverage,
  renderAppearanceExperiments,
  renderCalibrationAdoptions,
  renderMap,
  setAdoptionFailureTitle,
}) {
  const pendingMigrations = new Map();
  const busyThreads = new Set();
  let migrationBatch = null;

  function pendingCandidateList() {
    return mergePendingMigrationCandidates(getSnapshot(), pendingMigrations);
  }

  function isThreadPendingOrBusy(threadId) {
    return pendingMigrations.has(threadId) || busyThreads.has(threadId);
  }

  function migrationIsBusy(candidate) {
    return isThreadPendingOrBusy(candidate.threadId) || candidate.active === true;
  }

  function clearMigrationPending(threadId) {
    const current = pendingMigrations.get(threadId);
    current?.stop?.();
    pendingMigrations.delete(threadId);
    renderMigrations();
    renderAppearanceExperiments();
    renderMap();
  }

  async function reconcilePendingMigration(threadId) {
    if (!pendingMigrations.has(threadId)) return;
    try {
      const health = await requestThreadAppearanceHealth(threadId);
      const state = threadAppearanceState(health.diagnosis);
      if (
        state.appearanceReady
        || state.appearanceBlocked
        || health.reconciliation?.state === "dead_letter"
        || (!state.appearancePending && !state.canMigrate)
      ) {
        clearMigrationPending(threadId);
        await loadAppearanceCoverage({ quiet: true });
      }
    } catch (error) {
      console.warn("Appearance migration reconciliation failed", error);
    }
  }

  function watchMigration(threadId) {
    const current = pendingMigrations.get(threadId);
    if (!current || current.stop) return;
    const stop = watchAdminLive(
      threadViewKey(threadId, "presentation"),
      () => reconcilePendingMigration(threadId),
      {
        active: () => pendingMigrations.has(threadId),
        reconcileOnSubscribe: true,
      },
    );
    pendingMigrations.set(threadId, { ...current, stop });
  }

  function setMigrationPending(candidate) {
    const current = pendingMigrations.get(candidate.threadId);
    pendingMigrations.set(candidate.threadId, { candidate, stop: current?.stop ?? null });
    renderMigrations();
    renderCalibrationAdoptions();
    renderMap();
  }

  async function openMigrationAction(candidate, button) {
    button.disabled = true;
    decorateActionButton(button, {
      icon: "rotate",
      label: "Checking calibration",
      tooltip: "Reading current Appearance authority",
      iconOnly: true,
      spinning: true,
    });
    try {
      const health = await requestThreadAppearanceHealth(candidate.threadId);
      const state = threadAppearanceState(health.diagnosis);
      const migration = state.migration;
      if (!migration) throw new Error("Appearance recalibration is no longer required for this Thread.");
      const label = migration.label ?? "Update appearance calibration";
      openThreadActionDialog({
        threadId: candidate.threadId,
        threadName: candidate.threadName,
        label,
        eyebrow: "Appearance authority",
        description: "Recalculate this Thread from its durable physical ancestry against the current versioned appearance calibration, then let the normal canonical publication path converge.",
        fields: actionFields(migration),
        run: async (input) => {
          setMigrationPending(candidate);
          try {
            const payload = await postThreadAppearanceRepair(candidate.threadId, {
              action: "migrate",
              migrationId: migration.id,
              migrationKey: `admin_appearance_calibration_${Date.now().toString(36)}`,
              input,
            });
            const after = threadAppearanceState(payload?.migration?.after);
            if (after.appearancePending) {
              watchMigration(candidate.threadId);
            } else {
              clearMigrationPending(candidate.threadId);
            }
            await loadAppearanceCoverage({ quiet: true });
          } catch (error) {
            clearMigrationPending(candidate.threadId);
            throw error;
          }
        },
      });
    } finally {
      button.disabled = false;
      decorateActionButton(button, {
        icon: "wrench",
        label: "Update calibration",
        tooltip: "Recalculate this Thread from durable ancestry against the current appearance calibration.",
      });
    }
  }

  async function migrateAffectedThreads(targetThreadIds = null) {
    if (migrationBatch) return;
    const candidates = pendingCandidateList().filter((candidate) =>
      !migrationIsBusy(candidate)
      && (targetThreadIds === null || targetThreadIds.has(candidate.threadId)),
    );
    if (candidates.length === 0) return;
    if (!window.confirm(
      `Migrate ${candidates.length} affected Thread${candidates.length === 1 ? "" : "s"}`
      + " to the current approved appearance calibration?\n\n"
      + "Each Thread keeps its durable ancestry and existing history. Migrations launch sequentially through the same World authority path used by the individual action.",
    )) return;

    migrationBatch = {
      completed: 0,
      total: candidates.length,
      failures: [],
      threadIds: candidates.map((candidate) => candidate.threadId),
    };
    renderMigrations();
    renderCalibrationAdoptions();
    const batchKey = Date.now().toString(36);
    try {
      for (const [index, candidate] of candidates.entries()) {
        try {
          const health = await requestThreadAppearanceHealth(candidate.threadId);
          const migration = threadAppearanceState(health.diagnosis).migration;
          if (!migration) {
            migrationBatch.completed = index + 1;
            renderMigrations();
            renderCalibrationAdoptions();
            continue;
          }
          const input = defaultMigrationInputFromFields(actionFields(migration));
          setMigrationPending(candidate);
          const payload = await postThreadAppearanceRepair(candidate.threadId, {
            action: "migrate",
            migrationId: migration.id,
            migrationKey: `admin_appearance_workset_${batchKey}_${String(index + 1)}`,
            input,
          });
          const after = threadAppearanceState(payload?.migration?.after);
          if (after.appearancePending) watchMigration(candidate.threadId);
          else clearMigrationPending(candidate.threadId);
        } catch (error) {
          clearMigrationPending(candidate.threadId);
          migrationBatch.failures.push({
            threadId: candidate.threadId,
            message: error instanceof Error ? error.message : String(error),
          });
        }
        migrationBatch.completed = index + 1;
        renderMigrations();
        renderCalibrationAdoptions();
      }
      await loadAppearanceCoverage({ quiet: true });
    } finally {
      const failures = migrationBatch?.failures ?? [];
      migrationBatch = null;
      renderMigrations();
      renderCalibrationAdoptions();
      if (failures.length > 0) {
        setAdoptionFailureTitle(
          `${failures.length} migration launch failure${failures.length === 1 ? "" : "s"}: `
          + failures.map((item) => `${item.threadId} · ${item.message}`).join(" | "),
        );
      }
    }
  }

  function renderMigrations() {
    if (!migrations) return;
    migrations.replaceChildren();
    const candidates = pendingCandidateList();
    const affectedIds = populationLabAffectedThreadIds(getCurrentCalibrationAdoptions());
    if (candidates.length === 0) {
      migrations.append(el("p", "thread-repair-note", "No admitted Thread with durable ancestry evidence is stale against the current versioned calibration dependencies."));
      return;
    }

    for (const candidate of candidates) {
      const calibrationPending = pendingMigrations.has(candidate.threadId);
      const localBusy = busyThreads.has(candidate.threadId);
      const worldBusy = candidate.active === true;
      const busy = calibrationPending || localBusy || worldBusy;
      const row = el("div", "appearance-migration-row");
      row.dataset.threadId = candidate.threadId;
      const affected = affectedIds.has(candidate.threadId);
      if (affected) row.classList.add("is-affected");
      if (busy) row.classList.add("is-pending");

      const person = threadIdentity(candidate);
      const meta = el("div", "appearance-migration-meta");
      const origin = el("div", "appearance-migration-origin");
      origin.append(el("strong", null, "Ethnicity"), el("span", null, migrationOrigin(candidate)));
      const birthplace = el("div", "appearance-migration-place");
      birthplace.append(
        el("strong", null, "Birth place"),
        createThreadLocation(candidate.birthLocation, { className: "appearance-migration-place-value" }),
      );
      meta.append(origin, birthplace);

      const status = el("div", "appearance-migration-status");
      if (affected) status.append(el("span", "appearance-affected-tag", "Affected"));
      const tag = el("span", "thread-health-tag warn",
        calibrationPending ? "Updating calibration" : localBusy ? "Repair / migration active" : worldBusy ? "Reconciliation active" : "Needs recalibration",
      );
      if (busy) tag.classList.add("thread-pending-throb");
      const reason = el("p", null,
        calibrationPending
          ? "Appearance authority is updating and canonical publication is converging."
          : localBusy
            ? "This Thread currently has an operator repair or migration in progress."
            : worldBusy
              ? "World reconciliation for this Thread is still active."
              : migrationReason(candidate),
      );
      status.append(tag, reason);
      const changes = el("div", "appearance-migration-changes");
      for (const change of candidate.changes ?? []) {
        const from = change.from?.dependencyChain?.at(-1);
        const to = change.to?.dependencyChain?.at(-1);
        changes.append(el("span", null, `${from ? `${from.id}@${from.version}` : "unversioned"} → ${to ? `${to.id}@${to.version}` : "removed"}`));
      }
      if (changes.childElementCount > 0) status.append(changes);

      const actions = el("div", "appearance-migration-actions");
      const action = el("button", "secondary");
      action.type = "button";
      if (busy) {
        action.disabled = true;
        decorateActionButton(action, {
          icon: "rotate",
          label: calibrationPending ? "Updating" : worldBusy && !localBusy ? "Reconciling" : "Working",
          tooltip: calibrationPending
            ? "Appearance recalibration is in progress"
            : worldBusy && !localBusy
              ? "World reconciliation is in progress"
              : "Thread repair or migration is in progress",
          spinning: true,
        });
      } else {
        decorateActionButton(action, {
          icon: "wrench",
          label: "Update calibration",
          tooltip: "Recalculate this Thread from durable ancestry against the current appearance calibration.",
        });
        action.addEventListener("click", () => void openMigrationAction(candidate, action));
      }
      actions.append(action);

      const identity = el("div", "appearance-migration-identity");
      identity.append(person, meta);
      row.append(identity, status, actions);
      migrations.append(row);
    }
  }

  function scrollToMigrationThread(threadId) {
    const row = migrations?.querySelector(`[data-thread-id="${CSS.escape(threadId)}"]`);
    row?.scrollIntoView({ behavior: "smooth", block: "center" });
  }

  window.addEventListener("fibre:thread-action-busy", (event) => {
    const threadId = event?.detail?.threadId;
    if (typeof threadId !== "string" || threadId === "") return;
    if (event.detail?.busy === true) busyThreads.add(threadId);
    else busyThreads.delete(threadId);
    if (getSnapshot() !== null) {
      renderMigrations();
      renderMap();
    }
  });

  return Object.freeze({
    pendingCandidateList,
    getMigrationBatch: () => migrationBatch,
    isThreadPendingOrBusy,
    migrateAffectedThreads,
    renderMigrations,
    scrollToMigrationThread,
  });
}
