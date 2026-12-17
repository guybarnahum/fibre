// Role in Fibre: Birth Center authority module for genesis prompt bundle (birthCenterPromptText, birthCenterPromptResolution).
// Runs provider-facing Thread birth, parentage, and Genesis childhood generation.
import { PROMPTS } from "./generated/prompts.mjs";

export const BIRTH_CENTER_PROMPT_IDS = Object.freeze(Object.keys(PROMPTS));

export function birthCenterPromptText(id) {
  const entry = PROMPTS[id];
  if (typeof entry?.text !== "string") throw new TypeError(`unknown Birth Center prompt ${String(id)}`);
  return entry.text;
}

export function birthCenterPromptResolution(id) {
  const entry = PROMPTS[id];
  if (typeof entry?.text !== "string") throw new TypeError(`unknown Birth Center prompt ${String(id)}`);
  return Object.freeze({
    id,
    profile: null,
    text: entry.text,
    digest: entry.digest,
    baseDigest: entry.digest,
    profileDigest: null,
    asset: `${id}.md`,
    profileAsset: null,
  });
}
