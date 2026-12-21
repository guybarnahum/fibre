import test from "node:test";
import assert from "node:assert/strict";

import { createFidLifecycleReconciler } from "#services/thread-presentation/src/fid-lifecycle-reconciler.mjs";
import { birthDateFor } from "#services/birth-center/src/childhood-life-course.mjs";
import {
  deriveReGenesisBirthDate,
  executePilotReGenesisCivilReissue,
  needsAgeAnchorForEntryAge,
  planPilotReGenesisCivilReissue,
} from "./pilot-re-genesis-reissue.mjs";

test("deriveReGenesisBirthDate is Birth Center's birthDateFor: a new birthday by seed that hits exact entryAge", () => {
  const at = "2026-12-21T12:00:00.000Z";
  const derived = deriveReGenesisBirthDate({ threadId: "thr_reissue_a", entryAge: 34, reGenesisAt: at });
  assert.equal(derived, birthDateFor({ threadId: "thr_reissue_a", seed: at, entryAge: 34, reGenesisAt: at }));
  assert.equal(Number(derived.slice(0, 4)), 2026 - 34 - (derived.slice(5) <= "12-21" ? 0 : 1));
  assert.notEqual(derived.slice(5), deriveReGenesisBirthDate({ threadId: "thr_reissue_b", entryAge: 34, reGenesisAt: at }).slice(5));
  assert.throws(() => deriveReGenesisBirthDate({ threadId: "thr_reissue_a", entryAge: 15, reGenesisAt: at }), /18\.\.45/u);
});

test("needsAgeAnchorForEntryAge keeps ages 21-29 on canonical 25 portrait and requires anchor for shifted ages", () => {
  assert.equal(needsAgeAnchorForEntryAge({ entryAge: 25 }).required, false);
  assert.equal(needsAgeAnchorForEntryAge({ entryAge: 22 }).required, false);
  assert.equal(needsAgeAnchorForEntryAge({ entryAge: 29 }).required, false);
  assert.deepEqual(needsAgeAnchorForEntryAge({ entryAge: 18 }), {
    required: true,
    reason: "age_shifted_from_canonical_25",
    targetAgeYears: 18,
  });
  assert.deepEqual(needsAgeAnchorForEntryAge({ entryAge: 42 }), {
    required: true,
    reason: "age_shifted_from_canonical_25",
    targetAgeYears: 42,
  });
  // Existing nearby admitted anchor satisfies the gate without re-generating an image
  assert.equal(needsAgeAnchorForEntryAge({ entryAge: 42, existingAnchorAges: [40] }).required, false);
});

test("ADR-0053 civil reissue orchestrates World birthDate, Presentation projection, age-anchor gate, real FID revision N+1, and continuity check", async () => {
  const thread = {
    threadId: "thr_reissue_001",
    fibreIdentityNumber: "K9B2-7X-4M8Q",
    registrationId: "reg_001",
    name: "Synthetic Thread One",
    sex: "female",
    birthDate: "2004-05-10",
    genomeDigest: `sha256:${"a".repeat(64)}`,
  };
  const plan = planPilotReGenesisCivilReissue({
    thread,
    entryAge: 41,
    reGenesisAt: "2026-12-21T12:00:00.000Z",
    priorFid: { credentialId: "fid_cred_rev1", revision: 1 },
  });

  assert.equal(plan.newBirthDate, birthDateFor({ threadId: thread.threadId, seed: "2026-12-21T12:00:00.000Z", entryAge: 41, reGenesisAt: "2026-12-21T12:00:00.000Z" }));
  assert.equal(plan.ageAnchor.required, true);
  assert.deepEqual(plan.steps, [
    "update_world_birth_date",
    "project_presentation_birth_date",
    "admit_visual_age_anchor",
    "reissue_fid_revision",
    "verify_continuity",
  ]);

  const callOrder = [];
  const state = {
    worldBirthDate: thread.birthDate,
    presentationBirthDate: thread.birthDate,
    admittedAnchorRef: null,
    activeFid: {
      credentialId: "fid_cred_rev1",
      revision: 1,
      supersedesCredentialId: null,
      birthDate: thread.birthDate,
      photo: { sourceReferences: ["obj_canonical_25"] },
    },
  };

  const fidReconciler = createFidLifecycleReconciler({
    fidAuthority: {
      async getActive() { return state.activeFid; },
      async cut({ threadId }) {
        callOrder.push("fid_cut");
        assert.equal(state.presentationBirthDate, plan.newBirthDate, "Presentation birthDate must sync before FID cut");
        assert.equal(state.admittedAnchorRef, "obj_anchor_age41", "Age anchor must be admitted before FID cut");
        const next = {
          credentialId: "fid_cred_rev2",
          revision: 2,
          supersedesCredentialId: state.activeFid.credentialId,
          birthDate: state.presentationBirthDate,
          photo: { sourceReferences: [state.admittedAnchorRef] },
          threadId,
        };
        state.activeFid = next;
        return { result: { state: "active" }, active: next };
      },
    },
    presentationProjection: {
      async reconcile({ activeFid }) {
        callOrder.push("fid_project");
        return { reconciled: true, credentialId: activeFid.credentialId };
      },
    },
  });

  const receipt = await executePilotReGenesisCivilReissue({
    plan,
    worldIdentityUpdater: async ({ birthDate }) => {
      callOrder.push("world_identity");
      state.worldBirthDate = birthDate;
    },
    presentationProjector: async ({ birthDate }) => {
      callOrder.push("presentation_birth_date");
      state.presentationBirthDate = birthDate;
    },
    ageAnchorEnsurer: async ({ targetAgeYears }) => {
      callOrder.push(`age_anchor_${targetAgeYears}`);
      state.admittedAnchorRef = `obj_anchor_age${targetAgeYears}`;
      return { admitted: true, objectRef: state.admittedAnchorRef };
    },
    fidReissuer: (args) => fidReconciler.reconcile(args),
    continuityReader: async () => ({
      threadId: thread.threadId,
      fibreIdentityNumber: thread.fibreIdentityNumber,
      registrationId: thread.registrationId,
      name: thread.name,
      sex: thread.sex,
      genomeDigest: thread.genomeDigest,
      worldBirthDate: state.worldBirthDate,
      presentationBirthDate: state.presentationBirthDate,
      fidBirthDate: state.activeFid.birthDate,
      fidRevision: state.activeFid.revision,
      fidSupersedesCredentialId: state.activeFid.supersedesCredentialId,
      admittedAgeAnchorRef: state.admittedAnchorRef,
    }),
  });

  assert.deepEqual(callOrder, [
    "world_identity",
    "presentation_birth_date",
    "age_anchor_41",
    "fid_cut",
    "fid_project",
  ]);
  assert.equal(receipt.fid.revision, 2);
  assert.equal(receipt.fid.supersedesCredentialId, "fid_cred_rev1");
  assert.equal(receipt.continuity.ok, true);

  // Fails closed if required age anchor is not admitted before FID re-issue
  await assert.rejects(
    () => executePilotReGenesisCivilReissue({
      plan,
      worldIdentityUpdater: async () => {},
      presentationProjector: async () => {},
      ageAnchorEnsurer: async () => ({ admitted: false, objectRef: null }),
      fidReissuer: async () => { throw new Error("must not cut FID without admitted age anchor"); },
      continuityReader: async () => ({}),
    }),
    /blocking FID re-issue/u,
  );
});
