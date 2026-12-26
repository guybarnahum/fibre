// Role in Fibre: the Living Loop's voices (docs/architecture/living-loop-decisions.md
// §4.1, §1.1). A decision call hears a Thread's own competing voices, each
// assembled by Fibre from the Thread's own records, never written by the
// choosing call:
//   Body          its felt lines that bear on the decision (the regulation core's words);
//   Mind          its identifications (self_authored_identity / identification) whose
//                 concerns meet the decision's, in its own words;
//   Self-interest its own stakes and facts (World records);
//   Their shoes   how the decision lands for others, felt through its own core.
// Key invariants (for humans & AI):
//   - A voice with nothing of the Thread's own is silent, never filled (I9, W3):
//     an empty Mind handed to the model was filled with the model's values.
//   - Only the self-images that bear on the decision speak (W5): given all of
//     them, the chooser stretched unrelated ones into honesty.
//   - Every decision call carries the fidelity framing (W2). It names no voice
//     and prescribes no conduct.
//   - No voice weights and no model-written numbers anywhere (I4, G2).

// P0b (design §8.1): with it, a Thread's own facts and voices count; without
// it, the model's own judgment overrides them.
export const DECISION_FIDELITY = "This is another person's life, not yours. Decide as this person would, from what is given about them. Do not put your own judgment, values or caution in place of theirs; they may choose what you would not.";

export const MIND_VOICE_LIMIT = 5;
const lines = (list) => (Array.isArray(list) ? list.map((line) => String(line ?? "").trim()).filter(Boolean) : []);

// A Thread's current identifications, in its own words, with what each is
// about (concerns, when admission kept them).
export function identificationsOf(identityView) {
  return Object.freeze((identityView?.assertions ?? [])
    .filter((a) => a.domain === "self_authored_identity" && a.kind === "identification" && (a.status ?? "current") === "current")
    .map((a) => Object.freeze({ claim: String(a.meaning ?? "").trim(), concerns: Array.isArray(a.concerns) ? Object.freeze([...a.concerns]) : null,
      assertionId: a.assertionId ?? null }))
    .filter((a) => a.claim.length > 0));
}

// A Thread's current views (docs/operations/views-design.md): what it holds
// true about the world, in its own words, with what each is about. Admitted
// beside its self-images; heard the same way, under their own name.
export function viewsOf(identityView) {
  return Object.freeze((identityView?.assertions ?? [])
    .filter((a) => a.domain === "self_authored_identity" && a.kind === "view" && (a.status ?? "current") === "current")
    .map((a) => Object.freeze({ claim: String(a.meaning ?? "").trim(), concerns: Array.isArray(a.concerns) ? Object.freeze([...a.concerns]) : null,
      assertionId: a.assertionId ?? null }))
    .filter((a) => a.claim.length > 0));
}

// The Mind for one decision: the identifications whose concerns meet the
// decision's. One without recorded concerns speaks only where the decision
// asks for every self-image (concerns null: live talk's small Mind block).
export function mindVoice(identifications, concerns) {
  const all = concerns === null || concerns === undefined;
  return Object.freeze(identifications
    .filter((item) => all || (Array.isArray(item.concerns) && item.concerns.some((c) => concerns.includes(c))))
    .slice(0, MIND_VOICE_LIMIT).map((item) => item.claim));
}

// The voices for one decision; any voice with nothing of the Thread's own is
// left out rather than given a placeholder.
export function assembleVoices({ body = [], mind = [], selfInterest = [], theirShoes = [] } = {}) {
  const voices = { body: lines(body), mind: lines(mind), selfInterest: lines(selfInterest), theirShoes: lines(theirShoes) };
  return Object.freeze(Object.fromEntries(Object.entries(voices).filter(([, said]) => said.length > 0).map(([voice, said]) => [voice, Object.freeze(said)])));
}

// A decision call's system prompt with the fidelity framing added.
export function withFidelity(systemPrompt) {
  const text = String(systemPrompt ?? "").trimEnd();
  return text.includes(DECISION_FIDELITY) ? text : `${text}\n${DECISION_FIDELITY}`;
}
