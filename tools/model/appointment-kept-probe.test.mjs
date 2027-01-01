import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";

import { openLivedExperienceStore } from "#services/world-kernel/src/lived-experience-store.mjs";
import { openLivedNowStore } from "#services/world-kernel/src/lived-now-store.mjs";
import { openWorldStore } from "#services/world-kernel/src/persistence.mjs";
import { canonicalJson, sha256 } from "#services/world-kernel/src/persistence-common.mjs";
import { installedWorldStateStorage } from "#services/world-kernel/test/support/world-state-storage-fixture.mjs";
import { SYNTHETIC_THREAD_ROSTER } from "../test-infra/synthetic-threads.mjs";
import {
  chooseAppointmentStart,
  formatAppointmentProbeReport,
  inspectAppointmentOutcome,
  resolveProbeMaxCost,
  selectPairAndSharedVenue,
} from "./appointment-kept-probe.mjs";

const SEED = JSON.parse(readFileSync(
  new URL("../../fixtures/threads/mina.thread.json", import.meta.url), "utf8",
));

test("chooseAppointmentStart shifts pre-dawn starts into open daytime waking hours", () => {
  // 2026-12-28T00:00Z is 03:00 Africa/Addis_Ababa; +4h = 07:00 local -> shifted to 09:00 local (06:00Z).
  assert.equal(
    chooseAppointmentStart({ startIso: "2026-12-28T00:00:00.000Z", aheadHours: 4, timeZone: "Africa/Addis_Ababa" }),
    "2026-12-28T06:00:00.000Z",
  );
  // 2026-12-28T07:00Z is 10:00 Addis; +4h = 14:00 local (11:00Z), stays as-is.
  assert.equal(
    chooseAppointmentStart({ startIso: "2026-12-28T07:00:00.000Z", aheadHours: 4, timeZone: "Africa/Addis_Ababa" }),
    "2026-12-28T11:00:00.000Z",
  );
});

test("selectPairAndSharedVenue and inspectAppointmentOutcome report plan stops, arrivals, overlap, and outcome row", () => {
  const dir = mkdtempSync(join(tmpdir(), "fibre-appt-probe-"));
  const dbPath = join(dir, "world.sqlite");
  const storage = installedWorldStateStorage(dbPath);
  const world = openWorldStore(storage);
  const lived = openLivedNowStore(storage);
  const experience = openLivedExperienceStore(storage);
  try {
    const [aSpec, bSpec] = SYNTHETIC_THREAD_ROSTER;
    for (const spec of [aSpec, bSpec]) {
      const snap = structuredClone(SEED);
      snap.threadId = spec.threadId;
      snap.status = "active";
      snap.identity.name = spec.name;
      snap.provenance.lastEventId = `evt_${spec.threadId}`;
      world.seedThread(snap);
    }
    const lib = lived.admitPublicPlace({
      venueIdentity: "fixture:probe-library",
      displayName: "Abrehot Library",
      streetAddress: "King George VI St",
      locality: "Addis Ababa",
      country: "Ethiopia",
      countryCode: "ET",
      lat: 9.03,
      long: 38.76,
      timeZone: "Africa/Addis_Ababa",
      evidenceRef: "https://example.org/abrehot",
      affordances: ["Reading", "Conversation"],
    });
    lived.learnPublicPlace(aSpec.threadId, lib.ref);
    lived.learnPublicPlace(bSpec.threadId, lib.ref);

    const db = new DatabaseSync(dbPath);
    try {
      const enact = (threadId, id, at) => {
        const sit = {
          situationId: id, threadId, establishedAt: at, phase: "at_place",
          location: { kind: "place", placeRef: lib.ref }, mediatedContext: null,
          activity: "Meeting.", wakefulness: "awake", reason: "Appointment.",
          participantRefs: [], evidenceRefs: [`evt_${threadId}`], sourcePlanRefs: [`plan_${threadId}`],
          resolution: { kind: "personal_plan", conflict: false, observedDivergence: false, governingPlanRef: `plan_${threadId}`, constrainedPlanRef: null, summary: "Enacted." },
          provenance: "world_enacted",
        };
        const json = canonicalJson(sit);
        db.prepare("INSERT INTO current_situation_records(situation_id,thread_id,established_at,record_json,record_digest) VALUES (?,?,?,?,?)")
          .run(id, threadId, at, json, `sha256:${sha256(json)}`);
        db.prepare("INSERT OR REPLACE INTO current_situation_frontier(thread_id,situation_id,established_at,record_json,record_digest,place_ref,wakefulness) VALUES (?,?,?,?,?,?,?)")
          .run(threadId, id, at, json, `sha256:${sha256(json)}`, lib.ref, "awake");
      };
      enact(aSpec.threadId, "sit_a_1", "2026-12-28T06:50:00.000Z");
      enact(bSpec.threadId, "sit_b_1", "2026-12-28T07:05:00.000Z");
    } finally { db.close(); }

    const picked = selectPairAndSharedVenue({
      sqlitePath: dbPath,
      from: "2026-12-28T00:00:00.000Z",
      to: "2026-12-28T08:00:00.000Z",
    });
    assert.equal(picked.venue.ref, lib.ref);

    for (const spec of [aSpec, bSpec]) {
      lived.recordPlan({
        planId: `plan_probe_${spec.threadId}`,
        kind: "personal",
        subjectThreadId: spec.threadId,
        owner: { partyId: spec.threadId, kind: "thread" },
        authoredAt: "2026-12-28T00:01:00.000Z",
        horizonStart: "2026-12-28T00:01:00.000Z",
        horizonEnd: "2026-12-28T12:01:00.000Z",
        stops: [{
          startAt: "2026-12-28T06:45:00.000Z", endAt: "2026-12-28T08:00:00.000Z",
          physicalPlaceRef: lib.ref, mediatedContext: null,
          activity: "Meet.", purpose: "Meet.", wakefulness: "awake",
          companionRefs: [], travelFromPrevious: null,
        }],
        sourceReferences: [world.listEvents(spec.threadId)[0].eventId, lib.ref],
        cognition: { provider: "fixture", modelId: "fixture", providerRequestId: null },
      });
    }

    experience.recordAppointment({
      appointmentId: "appt_probe_unit_1",
      proposerThreadId: aSpec.threadId,
      partnerThreadId: bSpec.threadId,
      placeRef: lib.ref,
      venueRef: lib.physicalVenue.ref,
      placeName: "Abrehot Library",
      startsAt: "2026-12-28T07:00:00.000Z",
      agreedAt: "2026-12-28T00:00:00.000Z",
      encounterRef: "enc_probe_unit_1",
    });
    experience.settleAppointment({
      appointmentId: "appt_probe_unit_1",
      absent: [],
      settledAt: "2026-12-28T07:35:00.000Z",
    });

    const outcome = inspectAppointmentOutcome({
      sqlitePath: dbPath,
      appointmentId: "appt_probe_unit_1",
      from: "2026-12-28T00:00:00.000Z",
      to: "2026-12-28T08:00:00.000Z",
    });
    assert.equal(outcome.perThread.every((t) => t.enteredPlan && t.arrivedInWindow), true);
    assert.equal(outcome.togetherThere, true);
    assert.equal(outcome.overlapMinutes, 55);
    assert.equal(outcome.outcome, "kept");
    const text = formatAppointmentProbeReport(outcome, { costUsd: 0.42, elapsedSec: 95 });
    assert.match(text, /Together there: yes \(overlap=55m/u);
    assert.match(text, /Outcome row: outcome=kept/u);

    const cutShort = formatAppointmentProbeReport(
      { ...outcome, outcome: "pending", settledAt: null },
      { costUsd: 0.81, elapsedSec: 110, stopped: "spending cap $0.8 reached", reachedAt: "2026-12-28T00:01:00.000Z" },
    );
    assert.match(cutShort, /Outcome row: INCOMPLETE \(stopped at 2026-12-28T00:01Z: spending cap \$0\.8 reached; window ends 2026-12-28T07:30Z\)/u);
    assert.doesNotMatch(cutShort, /outcome=pending/u);
    assert.match(cutShort, /stopped=spending cap \$0\.8 reached/u);
  } finally {
    experience.close?.();
    lived.close?.();
    world.close?.();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("resolveProbeMaxCost scales default cap by duration and model and warns on tight explicit caps", () => {
  const sol18 = resolveProbeMaxCost({ model: "openai:gpt-5.6-sol", neededHours: 18 });
  assert.equal(sol18.maxCost, 2.2);
  assert.equal(sol18.warning, null);

  const terra8 = resolveProbeMaxCost({ model: "openai:gpt-5.6-terra", neededHours: 8 });
  assert.equal(terra8.maxCost, 0.8);
  assert.equal(terra8.warning, null);

  const terra20 = resolveProbeMaxCost({ model: "openai:gpt-5.6-terra", neededHours: 20 });
  assert.equal(terra20.maxCost, 1.0);

  const tight = resolveProbeMaxCost({ model: "openai:gpt-5.6-sol", neededHours: 18, explicitMaxCost: 0.8 });
  assert.equal(tight.maxCost, 0.8);
  assert.match(tight.warning, /--max-cost \$0\.80 may stop early for 18h/u);
});
