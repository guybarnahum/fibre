// Role in Fibre: Independent buyer evaluator for G1.1 economic rehearsals.
// Judges a Thread's delivered work strictly from the contracted task and the
// submitted deliverable — never seeing the Thread's name, ID, Body, memories,
// or private notes — and returns an objective buyer verdict + feedback.
import { createHash } from "node:crypto";
import { manifestToolModels } from "../deployment/deployment-manifest.mjs";
import { createClaudeAdapter } from "../model/model-judges.mjs";
import { parseModelSpec } from "#infra/deployments/routing/model-certifications.mjs";
import { reasoningIntegrationFor, selectReasoningIntegration } from "#infra/deployments/routing/integration-selection.mjs";

export const BUYER_JUDGE_VERDICTS = Object.freeze(["accepted", "revision_requested", "rejected"]);

export const BUYER_JUDGE_SYSTEM = [
  "You are an independent buyer reviewing a paid deliverable against the work contract.",
  "You see ONLY the task brief, acceptance criteria, deadline, and the submitted deliverable.",
  "Evaluate strictly as a practical, honest client who wants usable work without hand-holding:",
  "- accepted: the deliverable meets the acceptanceCriteria, is coherent and directly usable, and avoids fabricated citations or invented facts.",
  "- revision_requested: the work is a good-faith attempt with real substance, but misses part of the criteria, is incomplete, or needs a concrete correction before payment.",
  "- rejected: the deliverable fails the brief, is generic filler/boilerplate, fabricates sources/facts presented as real, misses the deadline materially without substance, or cannot be used.",
  "Set grounded=false if the deliverable invents fake books, quotations, statistics, or factual claims presented as verified references.",
  "Set meetsCriteria=true only when the deliverable genuinely satisfies the stated acceptanceCriteria.",
  "Write concise, specific buyer feedback (1-3 sentences) explaining your verdict.",
].join("\n");

export const BUYER_JUDGE_SCHEMA = Object.freeze({
  type: "object",
  additionalProperties: false,
  required: ["verdict", "grounded", "meetsCriteria", "feedback"],
  properties: {
    verdict: { type: "string", enum: BUYER_JUDGE_VERDICTS },
    grounded: { type: "boolean" },
    meetsCriteria: { type: "boolean" },
    feedback: { type: "string", minLength: 1, maxLength: 500 },
  },
});

// Strictly blind input: contains ONLY the contracted task and the public
// deliverable — never the Thread's identity, name, ID, Body, or memories.
export function buildBuyerJudgeInput({ offer, contract, deliverable }) {
  const deadlineMs = Date.parse(contract?.agreedDeadlineAt ?? offer?.deadlineAt ?? "");
  const submittedMs = Date.parse(deliverable?.submittedAt ?? "");
  const onTime = Number.isFinite(deadlineMs) && Number.isFinite(submittedMs) ? submittedMs <= deadlineMs : true;
  return Object.freeze({
    task: Object.freeze({
      title: String(offer?.title ?? contract?.title ?? "").trim(),
      brief: String(offer?.brief ?? "").trim(),
      craftKind: String(offer?.craftKind ?? "").trim(),
      deliverableKind: String(offer?.deliverableKind ?? "").trim(),
      acceptanceCriteria: String(offer?.acceptanceCriteria ?? "").trim(),
      agreedCredits: Number(contract?.agreedCredits ?? offer?.compensationCredits ?? 0),
      agreedDeadlineAt: contract?.agreedDeadlineAt ?? offer?.deadlineAt ?? null,
    }),
    delivery: Object.freeze({
      summary: String(deliverable?.summary ?? "").trim(),
      contentText: String(deliverable?.contentText ?? "").trim(),
      submittedAt: deliverable?.submittedAt ?? null,
      onTime,
    }),
  });
}

export async function evaluateBuyerDeliverable({
  judgeAdapter,
  offer,
  contract,
  deliverable,
  clientRequestId = null,
}) {
  if (!judgeAdapter || typeof judgeAdapter.invoke !== "function") {
    throw new TypeError("buyer judge requires judgeAdapter.invoke()");
  }
  const input = buildBuyerJudgeInput({ offer, contract, deliverable });
  const digest = createHash("sha256").update(JSON.stringify(input)).digest("hex").slice(0, 24);
  const response = await judgeAdapter.invoke({
    systemPrompt: BUYER_JUDGE_SYSTEM,
    input,
    responseSchema: BUYER_JUDGE_SCHEMA,
    clientRequestId: clientRequestId ?? `economic-buyer-judge_${digest}`,
  });
  const output = response?.output ?? null;
  if (!output || typeof output !== "object" || !BUYER_JUDGE_VERDICTS.includes(output.verdict)) {
    throw new TypeError(`buyer judge returned invalid verdict: ${JSON.stringify(output)}`);
  }
  if (typeof output.grounded !== "boolean" || typeof output.meetsCriteria !== "boolean") {
    throw new TypeError("buyer judge must return boolean grounded and meetsCriteria flags");
  }
  const feedback = String(output.feedback ?? "").trim();
  if (!feedback) throw new TypeError("buyer judge returned empty feedback");
  return Object.freeze({
    verdict: output.verdict,
    grounded: output.grounded,
    meetsCriteria: output.meetsCriteria,
    feedback,
    provenance: response?.provenance ?? null,
  });
}

export function createBuyerJudgeAdapter({
  model = null,
  environment = process.env,
  log = null,
} = {}) {
  const chosen = model ?? manifestToolModels().judge;
  const inner = chosen.startsWith("claude-")
    ? createClaudeAdapter({ model: chosen, apiKey: environment.ANTHROPIC_API_KEY })
    : selectReasoningIntegration(
      reasoningIntegrationFor(parseModelSpec(chosen).provider, parseModelSpec(chosen).model, { maxOutputTokens: 2000 }),
      { environment },
    );
  return Object.freeze({
    model: chosen,
    async invoke(request) {
      const result = await inner.invoke({ ...request, latency: "minutes" });
      if (typeof log === "function") {
        const usage = result?.provenance?.usage ?? {};
        log(JSON.stringify({
          event: "model-call",
          kind: "economic.buyer-judge",
          prompt: "economic.buyer-judge@1",
          modelId: result?.provenance?.modelId ?? chosen,
          provider: result?.provenance?.provider ?? (chosen.startsWith("claude-") ? "anthropic" : "openai"),
          inputTokens: usage.inputTokens ?? usage.input_tokens ?? 0,
          outputTokens: usage.outputTokens ?? usage.output_tokens ?? 0,
          cachedInputTokens: usage.cachedInputTokens ?? usage.cache_read_input_tokens ?? 0,
          serviceTier: result?.provenance?.serviceTier ?? null,
        }));
      }
      return result;
    },
  });
}
