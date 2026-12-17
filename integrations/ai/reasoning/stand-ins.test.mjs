import assert from "node:assert/strict";
import test from "node:test";
import { standInsFor } from "./stand-ins.mjs";
import { routedReasoningIntegration } from "#infra/deployments/routing/integration-selection.mjs";

const THREAD = "thr_1a2b000000000000000000000000000000000001", OTHER = "thr_2c3d000000000000000000000000000000000002";
const MEMORY = "mem_9a8b7c6d5e4f30211203f4e5d6c7b8a9";

// A model reads no opaque reference: each is a short stand-in made of its
// own first hex characters (no order among them), the same wherever it recurs
// and in every request, and what the model answers comes back with the
// World's own references.
test("the model sees short stand-ins for the World's references and its answer comes back with the real ones", () => {
  const twin = "thr_1a2b99999999999999999999999999999999999a";
  const input = { thread: { threadId: THREAD }, knownParties: [{ partyId: OTHER, factualRoleRefs: [MEMORY, MEMORY] }, { partyId: twin }],
    heardSoFar: { [OTHER]: { text: "Hello" } } };
  const seen = standInsFor(input);
  assert.doesNotMatch(JSON.stringify(seen.input), /[0-9a-f]{16,}/u, "an opaque reference reached the model");
  assert.equal(seen.input.knownParties[0].partyId, Object.keys(seen.input.heardSoFar)[0], "one reference became two different stand-ins");
  assert.equal(seen.input.knownParties[0].partyId, "thr_2c3d", "a stand-in was not the reference's own short form");
  assert.notEqual(seen.input.thread.threadId, seen.input.knownParties[1].partyId, "two references that begin alike read the same");
  assert.deepEqual(seen.restore({ recipientPartyId: seen.input.knownParties[1].partyId, evidenceRefs: seen.input.knownParties[0].factualRoleRefs.slice(0, 1),
    text: "unrelated thr_abcd stays" }), { recipientPartyId: twin, evidenceRefs: [MEMORY], text: "unrelated thr_abcd stays" },
    "the model's answer did not come back with the World's references");
  const elsewhere = standInsFor({ people: [{ evt: "evt_aaaaaaaaaaaaaaaaaaaa" }, { partyId: OTHER }] });
  assert.equal(elsewhere.input.people[1].partyId, seen.input.knownParties[0].partyId, "a reference read differently in another request");
});

test("every World model call through its routed port sends stand-ins and answers with real references", async () => {
  const sent = [];
  const environment = { AI: { run: async (model, body) => { sent.push(JSON.stringify(body)); const party = body.messages.at(-1).content.match(/thr_[0-9a-f]{4,15}\b/u)[0];
    return { choices: [{ message: { content: JSON.stringify({ recipientPartyId: party }) }, finish_reason: "stop" }], usage: { prompt_tokens: 1, completion_tokens: 1 } }; } } };
  const adapter = routedReasoningIntegration({ encounter: { kind: "ai.reasoning", provider: "cloudflare", config: { model: "@cf/test", binding: "AI" } } },
    "encounter", { environment });
  const { output } = await adapter.invoke({ systemPrompt: "Choose.", input: { parties: [OTHER] }, clientRequestId: "contact_test",
    responseSchema: { type: "object", properties: { recipientPartyId: { type: "string" } }, required: ["recipientPartyId"], additionalProperties: false } });
  assert.doesNotMatch(sent[0], /[0-9a-f]{16,}/u, "the provider was sent an opaque reference");
  assert.equal(output.recipientPartyId, OTHER, "the World read the model's stand-in instead of its own reference");
  await adapter.invoke({ promptRef: "body.interoception@1", systemPrompt: "Feel.", input: { parties: [OTHER] }, clientRequestId: "interoception_test",
    responseSchema: { type: "object", properties: { recipientPartyId: { type: "string" } }, required: ["recipientPartyId"], additionalProperties: false } })
    .catch(() => null);
  assert.match(sent[1], new RegExp(OTHER.slice(4)), "a job whose choices stand-ins changed was not asked in full");
});

test("standInsFor also shortens sha256 digests and restores them losslessly", () => {
  const digest = "sha256:0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";
  const seen = standInsFor({ offerDigest: digest, threadId: THREAD });
  assert.doesNotMatch(JSON.stringify(seen.input), /[0-9a-f]{16,}/u);
  assert.equal(seen.input.offerDigest, "sha256:0123");
  assert.deepEqual(
    seen.restore({ offerDigest: seen.input.offerDigest, threadId: seen.input.threadId }),
    { offerDigest: digest, threadId: THREAD },
  );
});
