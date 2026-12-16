// Role in Fibre: Birth Center authority module for genesis memory generation (assertGenesisLifePassBSchedule, generateGenesisPassBMemory).
// Runs provider-facing Thread birth, parentage, and Genesis childhood generation.
import { birthPromptRef } from "./birth-prompts.mjs";
import { birthCenterPromptResolution, birthCenterPromptText } from "./genesis-prompt-bundle.mjs";
import {
  GENESIS_SPARSE_HISTORY_NOTICE,
  canonicalJson,
  normalizePassBInput,
  projectPassBInputForCognition,
  sha256,
} from "fibre/world-kernel/genesis-authority-contracts";
import {
  GENESIS_PASS_B_GENOME_COPY_GATE,
  GenesisPassBAdmissionError,
  normalizeAdmittedPassBModelOutput,
} from "./genesis-memory-admission.mjs";
import { passBResponseSchemaForVisibleEpisodes } from "./genesis-memory-prompts.mjs";

export const GENESIS_LIFE_SPARSE_HISTORY_NOTICE = GENESIS_SPARSE_HISTORY_NOTICE;
export const GENESIS_LIFE_PASS_B_HORIZONS = Object.freeze([4, 6, 8, 10, 12, 14]);
export const GENESIS_LIFE_PASS_B_FORMATION_MODES = Object.freeze([
  "life_only", "life_only", "life_plus_genome", "life_only", "life_only", "life_plus_genome",
]);

export const GENESIS_LIFE_PASS_B_PROMPT_ID = "genesis.memory-formation";
export const GENESIS_LIFE_PASS_B_PROMPT_RESOLUTION = birthCenterPromptResolution(GENESIS_LIFE_PASS_B_PROMPT_ID);
export const GENESIS_LIFE_PASS_B_COGNITION_PROMPT = GENESIS_LIFE_PASS_B_PROMPT_RESOLUTION.text;
export const GENESIS_LIFE_PASS_B_GENOME_COPY_RETRY_PROMPT = birthCenterPromptText("genesis.memory-formation-genome-copy-retry");

const digest = (value) => `sha256:${sha256(typeof value === "string" ? value : canonicalJson(value))}`;

export function assertGenesisLifePassBSchedule({
  horizons = GENESIS_LIFE_PASS_B_HORIZONS,
  formationModes = GENESIS_LIFE_PASS_B_FORMATION_MODES,
  historyLength = 14,
} = {}) {
  if (canonicalJson(horizons) !== canonicalJson(GENESIS_LIFE_PASS_B_HORIZONS)) throw new TypeError("replacement Pass-B history horizons drift");
  if (canonicalJson(formationModes) !== canonicalJson(GENESIS_LIFE_PASS_B_FORMATION_MODES)) throw new TypeError("replacement Pass-B formation modes drift");
  if (historyLength !== GENESIS_LIFE_PASS_B_HORIZONS.at(-1)) throw new TypeError("replacement Pass-B final horizon must consume the complete sparse history");
  return true;
}

export async function generateGenesisPassBMemory({ adapter, input, clientRequestId } = {}) {
  if (adapter === null || typeof adapter?.invoke !== "function") throw new TypeError("replacement Pass-B adapter must expose invoke()");
  if (typeof clientRequestId !== "string" || clientRequestId.trim() === "") throw new TypeError("replacement Pass-B clientRequestId is required");
  const normalizedInput = normalizePassBInput(input);
  const cognitionInput = projectPassBInputForCognition(normalizedInput);
  const responseSchema = passBResponseSchemaForVisibleEpisodes(
    normalizedInput.history.map((episode) => episode.episodeId),
  );
  const calls = [];

  const invoke = async ({ prompt, kind, generatedVersion }) => {
    if (!prompt.includes(GENESIS_LIFE_SPARSE_HISTORY_NOTICE)) throw new TypeError("replacement Pass-B prompt omitted sparse-history authority");
    const result = await adapter.invoke({
      promptRef: birthPromptRef("birth.memory-pass-b"),
      systemPrompt: prompt,
      input: cognitionInput,
      responseSchema,
      clientRequestId: `${clientRequestId}:${kind}`,
    });
    calls.push(Object.freeze({
      kind,
      generatedVersion,
      inputDigest: digest(normalizedInput),
      promptHash: digest(prompt),
      outputDigest: digest(result.output),
      provenance: structuredClone(result.provenance ?? null),
    }));
    return result.output;
  };

  const admittedOutput = (candidate) => {
    try {
      return normalizeAdmittedPassBModelOutput(candidate, normalizedInput);
    } catch (error) {
      if (error instanceof GenesisPassBAdmissionError) throw error;
      if (!(error instanceof TypeError)) throw error;
      const rejected = new GenesisPassBAdmissionError("pass_b_output_validity", error.message);
      rejected.cause = error;
      throw rejected;
    }
  };

  const initial = await invoke({ prompt: GENESIS_LIFE_PASS_B_COGNITION_PROMPT, kind: "initial", generatedVersion: 1 });
  try {
    return Object.freeze({ output: admittedOutput(initial), calls: Object.freeze([...calls]) });
  } catch (error) {
    if (!(error instanceof GenesisPassBAdmissionError) || error.gate !== GENESIS_PASS_B_GENOME_COPY_GATE) throw error;
  }

  const retry = await invoke({
    prompt: GENESIS_LIFE_PASS_B_GENOME_COPY_RETRY_PROMPT,
    kind: "mechanical-genome-copy-retry-1",
    generatedVersion: 2,
  });
  try {
    return Object.freeze({ output: admittedOutput(retry), calls: Object.freeze([...calls]) });
  } catch (error) {
    if (error instanceof GenesisPassBAdmissionError) error.calls = structuredClone(calls);
    throw error;
  }
}
