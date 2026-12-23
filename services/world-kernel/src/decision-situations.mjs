// Role in Fibre: the kinds of decision a Thread meets in the World (Living
// Loop design §4.3, §4.6). For each call that is a choice: what it concerns
// (which self-images bear on it), and how its situation key is formed, so the
// same kind of moment with the same person, in the same place or slot, is
// recognized again (habit). Concerns use the self-image vocabulary (identity
// domain self_authored_identity; Birth Center IDENTIFICATION_CONCERNS).
const SITUATIONS = {
  // Approaching someone, or answering their approach, is about where one
  // stands with people; a self-image about family in danger has nothing to
  // say to a remark at a museum (re-genesis rehearsal, Dec 23: with fear and
  // others-in-need here, every approach heard 2-3 such self-images).
  "social-initiation": { concerns: ["respect_and_standing"], key: ["towardThreadId", "placeRef"], fallback: "company" },
  "social-response": { concerns: ["promises_and_loyalty", "respect_and_standing"], key: ["fromThreadId"], fallback: "someone" },
  "contact-decision": { concerns: ["family_and_care", "promises_and_loyalty", "others_in_need"], key: ["towardThreadId"], fallback: "someone" },
  "flight-plan": { concerns: ["work_and_craft", "family_and_care", "promises_and_loyalty"], key: ["slot"], fallback: "day" },
  "commons-entry": { concerns: ["faith_and_belonging", "respect_and_standing"], key: ["placeRef"], fallback: "commons" },
  "work-offer": { concerns: ["work_and_craft", "honesty_and_truth", "money_and_property"], key: ["category"], fallback: "offer" },
  "work-deliver": { concerns: ["work_and_craft", "honesty_and_truth"], key: ["category"], fallback: "delivery" },
  // Live talk is not a choice among options: it hears a small Mind block of
  // every self-image (design D13).
  "live-turn": { concerns: null, key: ["withThreadId"], fallback: "talk" },
};
export const DECISION_SITUATIONS = Object.freeze(Object.fromEntries(Object.entries(SITUATIONS).map(([kind, s]) =>
  [kind, Object.freeze({ concerns: s.concerns === null ? null : Object.freeze([...s.concerns]), key: Object.freeze([...s.key]), fallback: s.fallback })])));

// The situation of one decision: its kind, its key, and what it concerns.
export function situationOf({ callKind, context = {} }) {
  const kind = DECISION_SITUATIONS[callKind];
  if (!kind) throw new TypeError(`unknown decision kind ${callKind}`);
  const part = kind.key.map((field) => context[field]).find((value) => typeof value === "string" && value.length > 0) ?? kind.fallback;
  return Object.freeze({ callKind, key: `${callKind}:${part}`, concerns: kind.concerns });
}
