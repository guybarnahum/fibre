import assert from "node:assert/strict";
import test from "node:test";
import { createPublicCurrentLifeApi } from "../src/http/current-life-api.mjs";
import { createVisitorRevocationStore, issueVisitorWitness, verifyVisitorWitness } from "../src/visitor-witness.mjs";

const SECRET = "test-k2-visitor-witness-secret";

function apiFixture() {
  const submitted = [];
  const revocations = createVisitorRevocationStore();
  const api = createPublicCurrentLifeApi({
    viewerOrigin: "https://insidefibre.com",
    isPublicThread: async (id) => id === "thr_live",
    ensureCurrentPresent: async () => ({ situationId: "sit_1" }),
    submitEncounter: async (threadId, input) => {
      submitted.push({ threadId, input });
      return {
        outcome: "accepted",
        situationId: input.situationId,
        responseText: "Hello back.",
        encounterStoryId: "enc_1",
      };
    },
    issueVisitorWitness: () => issueVisitorWitness({ secret: SECRET, issuedAt: "2026-12-12T09:00:00.000Z" }),
    verifyVisitorWitness: (token) => verifyVisitorWitness({
      secret: SECRET,
      token,
      isRevoked: (principal) => revocations.isRevoked(principal),
    }),
    revokeVisitorWitness: ({ visitorPrincipal }) => revocations.revoke(visitorPrincipal),
  });
  return { api, submitted, revocations };
}

test("visitor witness issues signed opt-in tokens, verifies them on /encounter, rejects forged tokens, and keeps anonymous visits working", async () => {
  const { api, submitted } = apiFixture();

  // Opt-in issues a signed person_<id> witness token with plain-English disclosure.
  const issuedRes = await api.fetch(new Request("https://presentation.test/api/visitor/witness", {
    method: "POST",
    headers: { Origin: "https://insidefibre.com" },
  }));
  assert.equal(issuedRes.status, 200);
  const issued = await issuedRes.json();
  assert.match(issued.visitorPrincipal, /^person_[a-f0-9]{32}$/u);
  assert.equal(typeof issued.visitorWitness, "string");
  assert.match(issued.disclosure, /selective memory/u);

  // Valid witness in header forwards only the verified visitorPrincipal to World.
  const viaHeader = await api.fetch(new Request("https://presentation.test/api/threads/thr_live/encounter", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Fibre-Visitor-Witness": issued.visitorWitness,
    },
    body: JSON.stringify({ requestId: "req_1", situationId: "sit_1", utterance: "Hello again." }),
  }));
  assert.equal(viaHeader.status, 200);
  assert.equal(submitted[0].input.visitorPrincipal, issued.visitorPrincipal);

  // Valid witness in body also works.
  const viaBody = await api.fetch(new Request("https://presentation.test/api/threads/thr_live/encounter", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      requestId: "req_2",
      situationId: "sit_1",
      utterance: "Still here.",
      visitorWitness: issued.visitorWitness,
    }),
  }));
  assert.equal(viaBody.status, 200);
  assert.equal(submitted[1].input.visitorPrincipal, issued.visitorPrincipal);

  // Tampered witness token fails closed with 400.
  const forged = await api.fetch(new Request("https://presentation.test/api/threads/thr_live/encounter", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Fibre-Visitor-Witness": `${issued.visitorWitness.slice(0, -4)}AAAA`,
    },
    body: JSON.stringify({ requestId: "req_3", situationId: "sit_1", utterance: "Pretending to be someone." }),
  }));
  assert.equal(forged.status, 400);
  assert.equal((await forged.json()).error, "invalid_visitor_witness");

  // Raw caller-supplied visitorPrincipal in public body is rejected.
  const rawPrincipal = await api.fetch(new Request("https://presentation.test/api/threads/thr_live/encounter", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      requestId: "req_4",
      situationId: "sit_1",
      utterance: "Spoofed principal.",
      visitorPrincipal: "person_spoofed12345",
    }),
  }));
  assert.equal(rawPrincipal.status, 400);

  // Anonymous visit (no witness) still works identically with no visitorPrincipal.
  const anon = await api.fetch(new Request("https://presentation.test/api/threads/thr_live/encounter", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ requestId: "req_5", situationId: "sit_1", utterance: "Anonymous hello." }),
  }));
  assert.equal(anon.status, 200);
  assert.equal(submitted[2].input.visitorPrincipal, undefined);

  // Revoking a witness returns 204 and blocks future linking cleanly.
  const revoked = await api.fetch(new Request("https://presentation.test/api/visitor/revoke", {
    method: "POST",
    headers: {
      Origin: "https://insidefibre.com",
      "X-Fibre-Visitor-Witness": issued.visitorWitness,
    },
  }));
  assert.equal(revoked.status, 204);

  const afterRevoke = await api.fetch(new Request("https://presentation.test/api/threads/thr_live/encounter", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Fibre-Visitor-Witness": issued.visitorWitness,
    },
    body: JSON.stringify({ requestId: "req_6", situationId: "sit_1", utterance: "Back after revoke." }),
  }));
  assert.equal(afterRevoke.status, 400);
  assert.equal((await afterRevoke.json()).error, "invalid_visitor_witness");
});
