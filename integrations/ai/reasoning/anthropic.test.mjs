import assert from "node:assert/strict";
import test from "node:test";
import {
  reasoningIntegrationFor,
  selectReasoningIntegration,
  withReasoningFallback,
} from "#infra/deployments/routing/integration-selection.mjs";
import { anthropicSchema } from "./anthropic.mjs";

const SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["answer", "note"],
  properties: {
    answer: { type: "string", minLength: 1, maxLength: 120 },
    note: { type: ["string", "null"], maxLength: 80 },
    score: { type: "integer", minimum: 1, maximum: 5 },
  },
};

function mockAnthropic(handler, config = {}) {
  const sent = [];
  const adapter = selectReasoningIntegration(reasoningIntegrationFor("anthropic", "claude-opus-5-5", config), {
    environment: { ANTHROPIC_API_KEY: "test-anthropic-key" },
    fetchImpl: async (url, init) => {
      sent.push({ url, headers: init.headers, body: JSON.parse(init.body) });
      return handler(sent.length);
    },
  });
  return { adapter, sent };
}

function sseStream(events) {
  const encoder = new TextEncoder();
  const payload = events.map((event) => `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`).join("");
  return new ReadableStream({
    start(controller) {
      controller.enqueue(encoder.encode(payload));
      controller.close();
    },
  });
}

test("Anthropic reasoning adapter translates schemas, caches system prompts, forwards reasoningEffort, and counts cached tokens", async () => {
  const translated = anthropicSchema(SCHEMA);
  assert.equal(Object.hasOwn(translated.properties.answer, "minLength"), false);
  assert.equal(Object.hasOwn(translated.properties.score, "minimum"), false);
  assert.deepEqual(translated.properties.note, { anyOf: [{ type: "string" }, { type: "null" }] });

  const { adapter, sent } = mockAnthropic(() => Response.json({
    id: "msg_01",
    model: "claude-opus-5-5",
    stop_reason: "end_turn",
    content: [{ type: "text", text: JSON.stringify({ answer: "yes", note: null }) }],
    usage: { input_tokens: 40, cache_read_input_tokens: 160, cache_creation_input_tokens: 20, output_tokens: 18 },
  }), { reasoningEffort: "low", maxOutputTokens: 2048 });

  const { output, provenance } = await adapter.invoke({
    systemPrompt: "You are a Thread.",
    input: { q: "stay?" },
    responseSchema: SCHEMA,
    clientRequestId: "anthropic_test_1",
  });

  assert.deepEqual(output, { answer: "yes", note: null });
  assert.equal(sent[0].headers["x-api-key"], "test-anthropic-key");
  assert.equal(sent[0].headers["anthropic-version"], "2023-06-01");
  assert.deepEqual(sent[0].body.system, [{ type: "text", text: "You are a Thread.", cache_control: { type: "ephemeral" } }]);
  assert.equal(sent[0].body.output_config.effort, "low");
  assert.equal(sent[0].body.output_config.format.type, "json_schema");
  assert.equal(sent[0].body.max_tokens, 2048);
  assert.deepEqual(provenance.usage, { inputTokens: 220, cachedInputTokens: 160, outputTokens: 18, totalTokens: 238 });
});

test("Anthropic adapter reports max_tokens cut-offs as incomplete and retries 529 overloaded responses", async () => {
  const cutOff = mockAnthropic(() => Response.json({
    id: "msg_cut",
    model: "claude-opus-5-5",
    stop_reason: "max_tokens",
    content: [{ type: "text", text: "{\"answer\":" }],
    usage: { input_tokens: 50, output_tokens: 200 },
  }));
  await assert.rejects(
    cutOff.adapter.invoke({ systemPrompt: "Answer.", input: { q: 1 }, responseSchema: SCHEMA, clientRequestId: "cut_1" }),
    (error) => error.code === "MODEL_INCOMPLETE_RESPONSE" && error.providerErrorCode === "max_tokens",
  );

  const retried = mockAnthropic((attempt) => (attempt === 1
    ? Response.json({ error: { type: "overloaded_error", message: "Overloaded" } }, { status: 529 })
    : Response.json({
        id: "msg_ok",
        model: "claude-opus-5-5",
        stop_reason: "end_turn",
        content: [{ type: "text", text: JSON.stringify({ answer: "recovered", note: null }) }],
        usage: { input_tokens: 10, output_tokens: 5 },
      })), { retryLimit: 1, retryDelayMs: 1 });
  const result = await retried.adapter.invoke({
    systemPrompt: "Answer.",
    input: { q: 1 },
    responseSchema: SCHEMA,
    clientRequestId: "retry_529",
  });
  assert.equal(result.output.answer, "recovered");
  assert.equal(result.provenance.invocationAttempts, 2);
});

test("Anthropic billing exhaustion triggers ADR-0049 availability failover while invalid requests do not", async () => {
  const billingDown = mockAnthropic(() => Response.json(
    { error: { type: "invalid_request_error", message: "Your credit balance is too low to access the Anthropic API." } },
    { status: 400 },
  )).adapter;
  const badRequest = mockAnthropic(() => Response.json(
    { error: { type: "invalid_request_error", message: "max_tokens must be positive" } },
    { status: 400 },
  )).adapter;
  const backup = mockAnthropic(() => Response.json({
    id: "msg_backup",
    model: "claude-opus-5-5",
    stop_reason: "end_turn",
    content: [{ type: "text", text: JSON.stringify({ answer: "from_backup", note: null }) }],
    usage: { input_tokens: 12, output_tokens: 8 },
  })).adapter;

  const failover = withReasoningFallback({ primary: billingDown, secondary: backup, log: () => {} });
  const recovered = await failover.invoke({
    systemPrompt: "Answer.",
    input: { q: 1 },
    responseSchema: SCHEMA,
    clientRequestId: "failover_1",
  });
  assert.equal(recovered.output.answer, "from_backup");

  const noFailover = withReasoningFallback({ primary: badRequest, secondary: backup, log: () => {} });
  await assert.rejects(
    noFailover.invoke({ systemPrompt: "Answer.", input: { q: 1 }, responseSchema: SCHEMA, clientRequestId: "failover_2" }),
    (error) => error.code === "MODEL_REQUEST_CONFIGURATION_ERROR",
  );
});

test("Anthropic streamExpression streams text deltas and emits completion provenance", async () => {
  const { adapter } = mockAnthropic(() => new Response(sseStream([
    { type: "message_start", message: { id: "msg_stream_1", model: "claude-opus-5-5", usage: { input_tokens: 30, cache_read_input_tokens: 10 } } },
    { type: "content_block_delta", delta: { type: "text_delta", text: "Good " } },
    { type: "content_block_delta", delta: { type: "text_delta", text: "morning." } },
    { type: "message_delta", delta: { stop_reason: "end_turn" }, usage: { output_tokens: 6 } },
    { type: "message_stop" },
  ]), { status: 200, headers: { "content-type": "text/event-stream", "request-id": "req_stream_1" } }));

  const deltas = [];
  let complete = null;
  for await (const event of adapter.streamExpression({
    systemPrompt: "Speak.",
    input: { greeting: true },
    clientRequestId: "stream_1",
  })) {
    if (event.type === "expression_delta") deltas.push(event.text);
    if (event.type === "expression_complete") complete = event.provenance;
  }
  assert.equal(deltas.join(""), "Good morning.");
  assert.equal(complete.provider, "anthropic");
  assert.equal(complete.transport, "anthropic-messages-stream");
  assert.equal(complete.providerRequestId, "req_stream_1");
  assert.deepEqual(complete.usage, { inputTokens: 40, cachedInputTokens: 10, outputTokens: 6, totalTokens: 46 });
});
