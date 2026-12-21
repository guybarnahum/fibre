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

test("deriveReGenesisBirthDate preserves calendar birthday across leap years and hits exact entryAge", () => {
  assert.equal(
    deriveReGenesisBirthDate({
      priorBirthDate: "2004-03-18",
      entryAge: 34,
      reGenesisAt: "2026-12-21T12:00:00.000Z",
    }),
    "1992-03-18",
  );
  // Birthday later in the calendar year than reGenesisAt shifts birthYear back by 1
  assert.equal(
    deriveReGenesisBirthDate({
      priorBirthDate: "2004-12-28",
      entryAge: 19,
      reGenesisAt: "2026-12-21T12:00:00.000Z",
    }),
    "2006-12-28",
  );
  // Feb 29 clamps cleanly to Feb 28 on non-leap years and matches Birth Center's birthDateFor
  const leapDerived = deriveReGenesisBirthDate({
    priorBirthDate: "2004-02-29",
    entryAge: 33,
    reGenesisAt: "2026-12-21T12:00:00.000Z",
  });
  assert.equal(leapDerived, "1993-02-28");
  assert.equal(
    leapDerived,
    birthDateFor({ civilBirthDate: "2004-02-29", entryAge: 33, reGenesisAt: "2026-12-21T12:00:00.000Z" }),
  );
  assert.throws(() => deriveReGenesisBirthDate({ entryAge: 15, reGenesisAt: "2026-12-21T12:00:00.000Z" }), /18\.\.45/u);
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

  assert.equal(plan.newBirthDate, "1985-05-10");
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
        assert.equal(state.presentationBirthDate, "1985-05-10", "Presentation birthDate must sync before FID cut");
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
