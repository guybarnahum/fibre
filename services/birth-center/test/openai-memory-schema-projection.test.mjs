// fibre-test-lifecycle: regression
// fibre-test-scope: birth-center
// fibre-test-purpose: prevent-structured-output-provider-schema-regression

import assert from "node:assert/strict";
import test from "node:test";

import { recoverModelOutput } from "#integrations/ai/reasoning/output-recovery.mjs";
import {
  assertOpenAIProjectedSchemaConstraints,
  assertOpenAIStrictResponseSchema,
  createOpenAIModelAdapter,
  projectOpenAIStructuredOutputSchema,
} from "#integrations/ai/reasoning/openai.mjs";
import {
  GENESIS_PASS_B_RESPONSE_SCHEMA,
  passBResponseSchemaHash,
} from "fibre/birth-center/genesis-development";
import { assertUniquePassBEpisodeRefs } from "fibre/world-kernel/genesis-authority-contracts";

function response(status, body) {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: () => "req_schema_projection_test" },
    async json() { return structuredClone(body); },
  };
}

test("OpenAI transport preserves supported bounds and recovers unsupported uniqueness", async () => {
  const frozenHash = passBResponseSchemaHash();
  const canonicalBefore = structuredClone(GENESIS_PASS_B_RESPONSE_SCHEMA);
  const projected = projectOpenAIStructuredOutputSchema(GENESIS_PASS_B_RESPONSE_SCHEMA);

  assert.equal(GENESIS_PASS_B_RESPONSE_SCHEMA.properties.episodeRefs.uniqueItems, true);
  assert.equal(GENESIS_PASS_B_RESPONSE_SCHEMA.properties.rememberedContent.maxLength, 600);
  assert.equal(GENESIS_PASS_B_RESPONSE_SCHEMA.properties.uncertainty.items.maxLength, 120);
  assert.equal(GENESIS_PASS_B_RESPONSE_SCHEMA.properties.uncertainty.maxItems, 8);
  assert.equal(Object.hasOwn(projected.properties.episodeRefs, "uniqueItems"), false);
  assert.equal(projected.properties.rememberedContent.maxLength, 600);
  assert.equal(projected.properties.uncertainty.items.maxLength, 120);
  assert.equal(projected.properties.uncertainty.maxItems, 8);
  assert.deepEqual(GENESIS_PASS_B_RESPONSE_SCHEMA, canonicalBefore);
  assert.equal(passBResponseSchemaHash(), frozenHash);

  let requestBody = null;
  const adapter = createOpenAIModelAdapter({
    environment: { OPENAI_API_KEY: "test-key" },
    modelId: "gpt-test",
    fetchImpl: async (_url, init) => {
      requestBody = JSON.parse(init.body);
      return response(200, {
        id: "resp_schema_projection_test",
        status: "completed",
        model: "gpt-test",
        output_text: JSON.stringify({
          outcome: "remembered",
          episodeRefs: ["ep_1", "ep_2", "ep_1"],
          rememberedContent: "A remembered event.",
          uncertainty: [],
        }),
        usage: { input_tokens: 1, output_tokens: 1, total_tokens: 2 },
      });
    },
  });

  const result = await adapter.invoke({
    systemPrompt: "Return one Pass-B record.",
    input: { fixture: true },
    responseSchema: GENESIS_PASS_B_RESPONSE_SCHEMA,
    clientRequestId: "openai-schema-projection-test",
  });

  const sent = requestBody.text.format.schema;
  assert.equal(Object.hasOwn(sent.properties.episodeRefs, "uniqueItems"), false);
  assert.equal(sent.properties.rememberedContent.maxLength, 600);
  assert.equal(sent.properties.uncertainty.items.maxLength, 120);
  assert.equal(sent.properties.uncertainty.maxItems, 8);
  assert.deepEqual(result.output.episodeRefs, ["ep_1", "ep_2"]);
  assert.equal(passBResponseSchemaHash(), frozenHash, "transport recovery must not change Fibre canonical schema identity");
});

test("OpenAI adapter re-enforces projected uniqueness, length and maxItems constraints locally", () => {
  assert.throws(
    () => assertOpenAIProjectedSchemaConstraints({
      outcome: "remembered",
      episodeRefs: ["ep_1", "ep_1"],
      rememberedContent: "A remembered event.",
      uncertainty: [],
    }, GENESIS_PASS_B_RESPONSE_SCHEMA),
    (error) => error?.code === "MODEL_OUTPUT_SCHEMA_CONSTRAINT_ERROR" && error?.providerErrorCode === "uniqueItems",
  );
  assert.throws(
    () => assertOpenAIProjectedSchemaConstraints({
      outcome: "remembered",
      episodeRefs: ["ep_1"],
      rememberedContent: "x".repeat(601),
      uncertainty: [],
    }, GENESIS_PASS_B_RESPONSE_SCHEMA),
    (error) => error?.code === "MODEL_OUTPUT_SCHEMA_CONSTRAINT_ERROR" && error?.providerErrorCode === "maxLength",
  );
  assert.throws(
    () => assertOpenAIProjectedSchemaConstraints({
      outcome: "remembered",
      episodeRefs: ["ep_1"],
      rememberedContent: "A remembered event.",
      uncertainty: Array.from({ length: 9 }, (_, index) => `uncertainty_${index}`),
    }, GENESIS_PASS_B_RESPONSE_SCHEMA),
    (error) => error?.code === "MODEL_OUTPUT_SCHEMA_CONSTRAINT_ERROR" && error?.providerErrorCode === "maxItems",
  );
});

test("model output recovery normalizes uniqueItems mechanically and idempotently", () => {
  const raw = {
    outcome: "remembered",
    episodeRefs: ["ep_1", "ep_2", "ep_1"],
    rememberedContent: "A remembered event.",
    uncertainty: [],
  };
  const before = structuredClone(raw);
  const recovered = recoverModelOutput({ output: raw, responseSchema: GENESIS_PASS_B_RESPONSE_SCHEMA });
  assert.deepEqual(raw, before, "recovery must not mutate provider output");
  assert.deepEqual(recovered.output.episodeRefs, ["ep_1", "ep_2"]);
  assert.doesNotThrow(() => assertOpenAIProjectedSchemaConstraints(recovered.output, GENESIS_PASS_B_RESPONSE_SCHEMA));
  const second = recoverModelOutput({ output: recovered.output, responseSchema: GENESIS_PASS_B_RESPONSE_SCHEMA });
  assert.deepEqual(second.output, recovered.output);
  assert.deepEqual(second.recoveries, []);
});

test("World autobiographical-memory domain independently rejects duplicate episodeRefs after provider projection", () => {
  assert.throws(
    () => assertUniquePassBEpisodeRefs(["ep_1", "ep_1"]),
    /must contain unique references/,
  );
  assert.deepEqual(assertUniquePassBEpisodeRefs(["ep_1", "ep_2"]), ["ep_1", "ep_2"]);
});

test("strict OpenAI schema fails locally at the nested field before provider I/O",async()=>{
  let requests=0;
  const adapter=createOpenAIModelAdapter({
    environment:{OPENAI_API_KEY:"fixture"},modelId:"gpt-test",
    fetchImpl:async()=>{requests++;throw new Error("provider must not be called");},
  });
  const invalid={
    type:"object",additionalProperties:false,required:["result"],
    properties:{result:{
      type:"object",additionalProperties:false,required:["act"],
      properties:{act:{type:"string"},introducesSelf:{type:"boolean"}},
    }},
  };
  await assert.rejects(adapter.invoke({
    systemPrompt:"Validate first.",input:{},responseSchema:invalid,
    clientRequestId:"strict-schema-fail-fast",
  }),(error)=>error?.code==="MODEL_RESPONSE_SCHEMA_INVALID"
    &&error?.retryable===false
    &&error.message.includes("$.properties.result")
    &&error.message.includes("introducesSelf"));
  assert.equal(requests,0,"invalid strict schema reached the provider");
  assert.doesNotThrow(()=>assertOpenAIStrictResponseSchema(
    projectOpenAIStructuredOutputSchema(GENESIS_PASS_B_RESPONSE_SCHEMA),
  ),"a previously valid genesis schema became invalid");
});
