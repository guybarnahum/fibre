// Role in Fibre: the Living Loop's light tier in the World (design §4.6,
// §1.1; implementation plan P2). A decision call that already exists (whom to
// approach, how to answer a request, what to do with an offer) also hears the
// Thread's own Mind (the self-images that bear on this kind of decision) and
// its habit here (what it usually chose in the same situation), under the
// fidelity framing; what it chose is recorded, so habit and outcomes can grow
// from it. Body lines, Self-interest facts and Their shoes reach these calls
// by the paths they already have.
//
// Key invariants (for humans & AI):
//   - Off unless the organism policy turns livingLoopDecisions on; off, the
//     call is exactly as before and nothing is recorded.
//   - A voice with nothing of the Thread's own is left out (I9): no self-image
//     that bears on it, no Mind; no history here, no habit.
//   - No voice weight, no model-written number (I4, G2): the voices are its
//     own words; the choice is the call's own result.
import { habitFor } from "./decision-habit.mjs";
import { situationOf } from "./decision-situations.mjs";
import { identificationsOf, mindVoice, viewsOf, withFidelity } from "./decision-voices.mjs";
import { livingLoopDecisionsOn } from "./living-loop-policy.mjs";

// Habit in plain words: what it chose, and how often, here before.
export function habitWords({ usual, times, of }) {
  if (of === 1) return `${usual} (the one time before)`;
  if (times === of) return `${usual} (each of the last ${of} times)`;
  return `${usual} (${times} of the last ${of} times)`;
}

// decision: { callKind, context, subjectRef?, options: [id], choiceOf(result), whyOf(result) }.
// options null: a call that is not one choice among options (the day's
// plan): it hears the Mind and the framing, and nothing is recorded.
export function prepareDecision({ threadId, at, decision, sourceStores }) {
  if (!decision || !livingLoopDecisionsOn()) return null;
  const situation = situationOf({ callKind: decision.callKind, context: decision.context ?? {} });
  const identityView = sourceStores.identityStore?.getCurrentIdentityView?.(threadId);
  const mind = mindVoice(identificationsOf(identityView), situation.concerns);
  // What it holds true about the world, where the decision touches it, heard
  // apart from who it takes itself to be (views design; Gemini, Dec 26).
  const held = mindVoice(viewsOf(identityView), situation.concerns);
  const options = Array.isArray(decision.options) ? decision.options : null;
  const records = options === null ? [] : sourceStores.experienceStore?.listDecisions?.(threadId, { situationKey: situation.key, before: at, limit: 20 }) ?? [];
  const habit = habitFor(records);
  const heard = {
    ...(mind.length > 0 ? { whoYouTakeYourselfToBe: mind } : {}),
    ...(held.length > 0 ? { whatYouHoldTrue: held } : {}),
    ...(habit === null || !options.includes(habit.usual) ? {}
      : { whatYouUsuallyDoHere: habitWords(habit) }),
  };
  return Object.freeze({ situation, mind, held, habit, input: Object.keys(heard).length === 0 ? null : Object.freeze(heard) });
}

export const decisionSystemPrompt = (prepared, prompt) => (prepared === null ? prompt : { ...prompt, systemPrompt: withFidelity(prompt.systemPrompt) });

// What it chose, as a record; a choice outside its options is not recorded.
export function recordLightDecision({ prepared, threadId, at, decision, result, sourceStores }) {
  if (prepared === null || !Array.isArray(decision.options) || typeof sourceStores.experienceStore?.recordDecision !== "function") return null;
  const choice = decision.choiceOf(result);
  if (typeof choice !== "string" || !decision.options.includes(choice)) return null;
  const why = decision.whyOf?.(result) ?? null;
  return sourceStores.experienceStore.recordDecision({
    threadId, callKind: decision.callKind, situationKey: prepared.situation.key, subjectRef: decision.subjectRef ?? null, at,
    tier: "light", options: decision.options.map((id) => ({ id, source: id === prepared.habit?.usual ? "habit" : "world" })),
    voices: { ...(prepared.mind.length > 0 ? { mind: prepared.mind } : {}), ...(prepared.held?.length > 0 ? { held: prepared.held } : {}), ...(prepared.input?.whatYouUsuallyDoHere ? { habit: prepared.input.whatYouUsuallyDoHere } : {}) },
    choice, why: typeof why === "string" && why.trim() ? why.trim().slice(0, 600) : null,
  });
}

// Live talk's small Mind block (design D13): a few of its self-images, so
// what it values can show in what it says. Nothing when the flag is off.
export const LIVE_MIND_LIMIT = 3;
export function liveMindBlock({ threadId, sourceStores }) {
  if (!livingLoopDecisionsOn()) return [];
  return mindVoice(identificationsOf(sourceStores.identityStore?.getCurrentIdentityView?.(threadId)), null).slice(0, LIVE_MIND_LIMIT);
}
// And its views, in a slot of their own so self-images never crowd them out:
// talk can touch anything, so all of them, as all self-images are.
export const LIVE_VIEWS_LIMIT = 4;
export function liveViewsBlock({ threadId, sourceStores }) {
  if (!livingLoopDecisionsOn()) return [];
  return mindVoice(viewsOf(sourceStores.identityStore?.getCurrentIdentityView?.(threadId)), null).slice(0, LIVE_VIEWS_LIMIT);
}
