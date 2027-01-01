import assert from "node:assert/strict";
import test from "node:test";

import { extractPendingProposalDecisions, formatProbeReport } from "./proposal-reply-probe.mjs";

test("extractPendingProposalDecisions selects only contact.decision captures carrying pendingProposalFromThem", () => {
  const lines = [
    JSON.stringify({
      event: "model-capture",
      prompt: "contact.decision@7",
      capture: JSON.stringify({
        input: {
          thread: { threadId: "thr_syn_a", name: "Abel Ali" },
          currentSituation: { establishedAt: "2026-12-27T11:05:00.000Z" },
          routableKnownParties: [{ partyId: "thr_syn_b", displayName: "Tigist Noor", canWrite: true }],
        },
        output: { decision: "keep_private", recipientPartyId: null, reason: "Nothing to add." },
      }),
    }),
    JSON.stringify({
      event: "model-capture",
      prompt: "contact.decision@7",
      capture: JSON.stringify({
        input: {
          thread: { threadId: "thr_syn_a", name: "Abel Ali" },
          currentSituation: { establishedAt: "2026-12-27T11:10:00.000Z" },
          routableKnownParties: [{
            partyId: "thr_syn_b",
            displayName: "Tigist Noor",
            canWrite: true,
            pendingProposalFromThem: { placeName: "Unity Park", localStart: "Sunday 2026-12-27 16:00" },
          }],
        },
        output: { decision: "keep_private", recipientPartyId: null, reason: "We already have a plan." },
      }),
    }),
  ];
  const extracted = extractPendingProposalDecisions(lines);
  assert.equal(extracted.length, 1);
  assert.equal(extracted[0].threadId, "thr_syn_a");
  assert.equal(extracted[0].proposers[0].pendingProposalFromThem.placeName, "Unity Park");
});

test("formatProbeReport summarizes $0 World physics and live replay outcomes cleanly", () => {
  const report = formatProbeReport({
    runDir: ".fibre/fast-forward/sample-run",
    decisionVersion: 8,
    messageVersion: 4,
    worldAudit: {
      placesAudit: { totalNeighbourhood: 4, qualified: 3, alreadyNamed: 1, unqualified: [] },
      inboxAudit: { total: 10, reofferedMessages: 2, totalReoffers: 3, asleepNotNoticed: 0, transitNotNoticed: 0 },
      proposals: [{
        from: "Abel", to: "Tigist", storedPlaceName: "Unity Park", qualifiedPlaceName: "Unity Park",
        startsAt: "2026-12-27T13:00:00.000Z", noticedAt: "2026-12-27T05:00:00.000Z", marginMin: 120, keepableAtNotice: true,
      }],
    },
    replays: [{
      threadName: "Tigist",
      proposerName: "Abel",
      placeName: "Unity Park",
      originalDecision: "keep_private",
      replayedDecision: { decision: "contact", recipientPartyId: "thr_syn_a", reason: "Answer their proposal." },
      toProposer: true,
      message: { meetingIntent: "agree", messageText: "Yes, Sunday at 4 works well for me." },
      agreementKeepable: true,
    }],
  });
  assert.match(report, /Neighbourhood qualification: 3 qualified, 1 already named, 0 unqualified/u);
  assert.match(report, /chose contact->proposer=1\/1 · meetingIntent=agree=1 \(keepable=1\)/u);
  assert.match(report, /Tigist \(from Abel, Unity Park\): keep_private -> contact -> msg intent=agree \(keepable\)/u);
});
