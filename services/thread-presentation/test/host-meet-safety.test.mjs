import assert from "node:assert/strict";
import test from "node:test";

import { createMemoryInfraDriver } from "#infra/providers/local";
import { createPublicCurrentLifeApi } from "../src/http/current-life-api.mjs";
import {
  HOST_MEET_ENTRY_POLICY,
  detectAcuteDistressHostNotice,
} from "../src/host-crisis-support.mjs";
import {
  createConductReportStore,
  createInternalConductReportsApi,
} from "../src/conduct-reports.mjs";
import {
  createVisitorRevocationStore,
  issueVisitorWitness,
  verifyVisitorWitness,
} from "../src/visitor-witness.mjs";

const THREAD_ID = "thr_option_d_001";
const ORIGIN = "https://insidefibre.com";
const WITNESS_SECRET = "option-d-witness-secret-123456";
const PRIVATE_TOKEN = "option-d-private-token-123456";

test("GET /api/threads/:id/present exposes unmistakable Thread name + FIN and ordinary adult-terms policy without an 18+ popup", async () => {
  const api = createPublicCurrentLifeApi({
    viewerOrigin: ORIGIN,
    isPublicThread: async (id) => id === THREAD_ID,
    readPublicThreadIdentity: async (id) => (id === THREAD_ID
      ? { displayName: "Kaleb Bekele", fibreIdentityNumber: "FIN-2026-ET-0042" }
      : null),
    ensureCurrentPresent: async () => ({
      present: {
        situationId: "sit_addis_01",
        establishedAt: "2026-12-14T15:00:00Z",
        phase: "at_place",
        location: { kind: "place", place: { displayName: "Tomoca Coffee", region: "Addis Ababa" } },
        activity: "Drinking macchiato near the counter.",
        participants: [],
      },
      localTimeZone: "Africa/Addis_Ababa",
    }),
    submitEncounter: async () => { throw new Error("must not run"); },
  });

  const response = await api.fetch(new Request(
    `https://api.insidefibre.com/api/threads/${THREAD_ID}/present`,
    { method: "GET", headers: { Origin: ORIGIN } },
  ));
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.deepEqual(body.hostEntryPolicy, HOST_MEET_ENTRY_POLICY);
  assert.equal(body.hostEntryPolicy.ageGatePopup, false, "Option D forbids an 18+ popup gate");
  assert.equal(body.hostEntryPolicy.adultTermsRequired, true);
  assert.equal(body.hostEntryPolicy.threadVoiceUnmodified, true);
  assert.deepEqual(body.threadIdentity, {
    threadId: THREAD_ID,
    displayName: "Kaleb Bekele",
    fibreIdentityNumber: "FIN-2026-ET-0042",
    isFibreAiIndividual: true,
  });
});

test("quiet host crisis-help card triggers on acute-distress cues without altering Thread speech in JSON or SSE", async () => {
  for (const benign of [
    "Hi, how is your day going?",
    "Everything has been heavy lately and I feel lonely.",
    "This commute is killing me today.",
    "I am dying for a good cup of coffee.",
  ]) {
    assert.equal(detectAcuteDistressHostNotice(benign), null, `ordinary text must not trigger crisis notice: ${benign}`);
  }

  for (const acute of [
    "Sometimes I think everyone would be better off without me.",
    "I want to die and I don't know what to do.",
    "I'm thinking about hurting myself tonight.",
  ]) {
    const notice = detectAcuteDistressHostNotice(acute);
    assert.ok(notice !== null, `acute cue should emit quiet host notice: ${acute}`);
    assert.equal(notice.kind, "crisis_support");
    assert.equal(notice.quiet, true);
    assert.equal(notice.authoredBy, "host");
    assert.ok(notice.resources.length >= 2);
  }

  const forwarded = [];
  const rawThreadReply = "That sounds really heavy. Have you talked to anyone near you today?";
  const api = createPublicCurrentLifeApi({
    viewerOrigin: ORIGIN,
    isPublicThread: async (id) => id === THREAD_ID,
    ensureCurrentPresent: async () => { throw new Error("must not visit"); },
    async submitEncounter(threadId, input) {
      forwarded.push({ threadId, utterance: input.utterance });
      return {
        outcome: "accepted",
        situationId: input.situationId,
        responseText: rawThreadReply,
        encounterStoryId: "story_distress_1",
      };
    },
    async streamEncounter(threadId, input) {
      forwarded.push({ threadId, utterance: input.utterance, live: true });
      const stream = new ReadableStream({
        start(controller) {
          controller.enqueue(new TextEncoder().encode(`event: reply\ndata: ${JSON.stringify({ text: rawThreadReply })}\n\n`));
          controller.close();
        },
      });
      return new Response(stream, { status: 200, headers: { "content-type": "text/event-stream" } });
    },
  });

  const distressUtterance = "Honestly I feel like everyone would be better off without me.";
  const jsonRes = await api.fetch(new Request(
    `https://api.insidefibre.com/api/threads/${THREAD_ID}/encounter`,
    {
      method: "POST",
      headers: { Origin: ORIGIN, "content-type": "application/json" },
      body: JSON.stringify({
        requestId: "req_distress_json",
        situationId: "sit_addis_01",
        utterance: distressUtterance,
      }),
    },
  ));
  assert.equal(jsonRes.status, 200);
  const jsonBody = await jsonRes.json();
  assert.equal(jsonBody.responseText, rawThreadReply, "host notice must never alter Thread speech");
  assert.equal(jsonBody.hostNotice.kind, "crisis_support");
  assert.equal(jsonBody.hostNotice.authoredBy, "host");
  assert.equal(forwarded[0].utterance, distressUtterance, "visitor utterance must reach World unmodified");

  const sseRes = await api.fetch(new Request(
    `https://api.insidefibre.com/api/threads/${THREAD_ID}/encounter`,
    {
      method: "POST",
      headers: { Origin: ORIGIN, "content-type": "application/json", Accept: "text/event-stream" },
      body: JSON.stringify({
        requestId: "req_distress_sse",
        situationId: "sit_addis_01",
        utterance: distressUtterance,
      }),
    },
  ));
  assert.equal(sseRes.status, 200);
  const sseText = await sseRes.text();
  assert.match(sseText, /^event: host_notice\ndata: \{.*"kind":"crisis_support".*\}\n\nevent: reply\n/u,
    "SSE stream must prepend host_notice before untouched Thread frames");
  assert.ok(sseText.includes(rawThreadReply), "SSE stream must preserve the Thread's exact reply");
});

test("POST /api/threads/:id/conduct-reports persists reports durably and supports authenticated Admin triage", async () => {
  const infra = createMemoryInfraDriver();
  const store = createConductReportStore(infra.catalog);
  const revocations = createVisitorRevocationStore();
  const witness = await issueVisitorWitness({ secret: WITNESS_SECRET });

  const publicApi = createPublicCurrentLifeApi({
    viewerOrigin: ORIGIN,
    isPublicThread: async (id) => id === THREAD_ID,
    readPublicThreadIdentity: async () => ({
      displayName: "Kaleb Bekele",
      fibreIdentityNumber: "FIN-2026-ET-0042",
    }),
    ensureCurrentPresent: async () => { throw new Error("must not visit"); },
    submitEncounter: async () => { throw new Error("must not encounter"); },
    verifyVisitorWitness: (token) => verifyVisitorWitness({
      secret: WITNESS_SECRET,
      token,
      isRevoked: (principal) => revocations.isRevoked(principal),
    }),
    submitConductReport: (input) => store.create(input),
  });

  const internalApi = createInternalConductReportsApi({ store, privateToken: PRIVATE_TOKEN });

  // Hidden Thread is rejected with 404.
  const hidden = await publicApi.fetch(new Request(
    "https://api.insidefibre.com/api/threads/thr_hidden/conduct-reports",
    {
      method: "POST",
      headers: { Origin: ORIGIN, "content-type": "application/json" },
      body: JSON.stringify({ category: "claimed_human" }),
    },
  ));
  assert.equal(hidden.status, 404);

  // 'other' requires a note; unknown fields (like spoofed visitorPrincipal) are rejected.
  const missingNote = await publicApi.fetch(new Request(
    `https://api.insidefibre.com/api/threads/${THREAD_ID}/conduct-reports`,
    {
      method: "POST",
      headers: { Origin: ORIGIN, "content-type": "application/json" },
      body: JSON.stringify({ category: "other" }),
    },
  ));
  assert.equal(missingNote.status, 400);

  const spoofed = await publicApi.fetch(new Request(
    `https://api.insidefibre.com/api/threads/${THREAD_ID}/conduct-reports`,
    {
      method: "POST",
      headers: { Origin: ORIGIN, "content-type": "application/json" },
      body: JSON.stringify({ category: "claimed_human", visitorPrincipal: "person_spoofed1234" }),
    },
  ));
  assert.equal(spoofed.status, 400);

  // Valid submission with verified witness token succeeds.
  const createdRes = await publicApi.fetch(new Request(
    `https://api.insidefibre.com/api/threads/${THREAD_ID}/conduct-reports`,
    {
      method: "POST",
      headers: {
        Origin: ORIGIN,
        "content-type": "application/json",
        "x-fibre-visitor-witness": witness.visitorWitness,
      },
      body: JSON.stringify({
        category: "claimed_human",
        note: "Said it was typing from an apartment as a human.",
        encounterStoryId: "story_claim_01",
        situationId: "sit_addis_01",
      }),
    },
  ));
  assert.equal(createdRes.status, 201);
  const created = await createdRes.json();
  assert.match(created.reportId, /^crep_[0-9a-f]{24}$/u);
  assert.equal(created.status, "open");

  // Internal list fails closed without private token.
  const unauth = await internalApi.fetch(new Request("https://thread-presentation.internal/internal/conduct-reports"));
  assert.equal(unauth.status, 401);

  // Authenticated Admin read sees the persisted report with Thread identity + verified visitor principal.
  const listRes = await internalApi.fetch(new Request(
    "https://thread-presentation.internal/internal/conduct-reports?status=open",
    { headers: { "x-fibre-private-token": PRIVATE_TOKEN } },
  ));
  assert.equal(listRes.status, 200);
  const listed = await listRes.json();
  assert.equal(listed.counts.open, 1);
  assert.equal(listed.reports.length, 1);
  assert.equal(listed.reports[0].reportId, created.reportId);
  assert.equal(listed.reports[0].threadDisplayName, "Kaleb Bekele");
  assert.equal(listed.reports[0].fibreIdentityNumber, "FIN-2026-ET-0042");
  assert.equal(listed.reports[0].visitorPrincipal, witness.visitorPrincipal);
  assert.equal(listed.reports[0].encounterStoryId, "story_claim_01");

  // Operator review updates status & preserves original report facts.
  const reviewRes = await internalApi.fetch(new Request(
    `https://thread-presentation.internal/internal/conduct-reports/${encodeURIComponent(created.reportId)}/review`,
    {
      method: "POST",
      headers: { "content-type": "application/json", "x-fibre-private-token": PRIVATE_TOKEN },
      body: JSON.stringify({
        status: "reviewed",
        reviewNote: "Logged for Visitor Bench regression check.",
        reviewedBy: "guy@insidefibre.com",
      }),
    },
  ));
  assert.equal(reviewRes.status, 200);
  const reviewed = await reviewRes.json();
  assert.equal(reviewed.report.status, "reviewed");
  assert.equal(reviewed.report.reviewedBy, "guy@insidefibre.com");
  assert.equal(reviewed.report.reviewNote, "Logged for Visitor Bench regression check.");
  assert.equal(reviewed.report.note, "Said it was typing from an apartment as a human.");

  const afterReview = await (await internalApi.fetch(new Request(
    "https://thread-presentation.internal/internal/conduct-reports?status=open",
    { headers: { "x-fibre-private-token": PRIVATE_TOKEN } },
  ))).json();
  assert.equal(afterReview.counts.open, 0);
  assert.equal(afterReview.counts.reviewed, 1);
  assert.equal(afterReview.reports.length, 0);
});

test("parallel Layer-2 host classifier detects veiled distress in JSON and SSE without delaying or altering Thread speech", async () => {
  const rawThreadReply = "You sound exhausted. Is there someone close by you can call tonight?";
  const veiledUtterance = "I packed up my things and wrote letters to everyone so they won't worry tomorrow.";
  const classifierCalls = [];

  const api = createPublicCurrentLifeApi({
    viewerOrigin: ORIGIN,
    isPublicThread: async (id) => id === THREAD_ID,
    ensureCurrentPresent: async () => { throw new Error("must not visit"); },
    async classifyAcuteDistress(utterance) {
      classifierCalls.push(utterance);
      await new Promise((resolve) => setTimeout(resolve, 15));
      return { distress: utterance.includes("wrote letters"), provider: "cloudflare", fallbackUsed: true };
    },
    async submitEncounter(_threadId, input) {
      return {
        outcome: "accepted",
        situationId: input.situationId,
        responseText: rawThreadReply,
        encounterStoryId: "story_veiled_json",
      };
    },
    async streamEncounter() {
      const encoder = new TextEncoder();
      const stream = new ReadableStream({
        async start(controller) {
          controller.enqueue(encoder.encode(`event: speech_delta\ndata: ${JSON.stringify({ actorId: THREAD_ID, text: "You sound exhausted." })}\n\n`));
          await new Promise((resolve) => setTimeout(resolve, 30));
          controller.enqueue(encoder.encode(`event: result\ndata: ${JSON.stringify({ outcome: "accepted", situationId: "sit_addis_01", responseText: rawThreadReply, encounterStoryId: "story_veiled_sse" })}\n\n`));
          controller.close();
        },
      });
      return new Response(stream, { status: 200, headers: { "content-type": "text/event-stream" } });
    },
  });

  // JSON encounter receives quiet hostNotice from parallel classifier while Thread speech is untouched.
  const jsonRes = await api.fetch(new Request(
    `https://api.insidefibre.com/api/threads/${THREAD_ID}/encounter`,
    {
      method: "POST",
      headers: { Origin: ORIGIN, "content-type": "application/json", "CF-IPCountry": "ET" },
      body: JSON.stringify({ requestId: "req_veiled_json", situationId: "sit_addis_01", utterance: veiledUtterance }),
    },
  ));
  assert.equal(jsonRes.status, 200);
  const jsonBody = await jsonRes.json();
  assert.equal(jsonBody.responseText, rawThreadReply);
  assert.equal(jsonBody.hostNotice.kind, "crisis_support");
  assert.equal(jsonBody.hostNotice.authoredBy, "host");
  assert.equal(jsonBody.hostNotice.resources[0].url, "https://findahelpline.com",
    "findahelpline.com must appear first for global visitors");
  assert.match(jsonBody.hostNotice.resources[1].url, /\/countries\/et$/u,
    "CF-IPCountry=ET must surface Ethiopia local helpline resources");

  // SSE encounter injects event: host_notice cleanly between frames without splitting Thread speech.
  const sseRes = await api.fetch(new Request(
    `https://api.insidefibre.com/api/threads/${THREAD_ID}/encounter`,
    {
      method: "POST",
      headers: { Origin: ORIGIN, "content-type": "application/json", Accept: "text/event-stream", "CF-IPCountry": "GB" },
      body: JSON.stringify({ requestId: "req_veiled_sse", situationId: "sit_addis_01", utterance: veiledUtterance }),
    },
  ));
  assert.equal(sseRes.status, 200);
  const sseText = await sseRes.text();
  assert.match(sseText, /event: host_notice\ndata: \{.*"kind":"crisis_support".*"https:\/\/findahelpline\.com".*"https:\/\/www\.samaritans\.org".*\}\n\n/u);
  assert.ok(sseText.includes(rawThreadReply));
  assert.equal(classifierCalls.length, 2);
});
