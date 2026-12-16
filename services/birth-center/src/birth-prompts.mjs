// Role in Fibre: Canonical Birth Center prompt registry (BIRTH_PROMPTS, birthPromptRef, birthPromptVersion).
// Single source of truth for genesis prompt IDs and versions used by model routing, captures, live override certification, and manifest validation.

export const BIRTH_PROMPTS = Object.freeze({
  "birth.history-pass-a": Object.freeze({ id: "birth.history-pass-a", version: 1 }),
  "birth.history-pass-a-repair": Object.freeze({ id: "birth.history-pass-a-repair", version: 1 }),
  "birth.meaning-initial": Object.freeze({ id: "birth.meaning-initial", version: 1 }),
  "birth.meaning-reinterpretation": Object.freeze({ id: "birth.meaning-reinterpretation", version: 1 }),
  "birth.memory-pass-b": Object.freeze({ id: "birth.memory-pass-b", version: 1 }),
  "birth.world-authoring": Object.freeze({ id: "birth.world-authoring", version: 1 }),
  "birth.place-population": Object.freeze({ id: "birth.place-population", version: 1 }),
  "birth.naming-tradition": Object.freeze({ id: "birth.naming-tradition", version: 1 }),
});

export function birthPromptVersion(id) {
  return BIRTH_PROMPTS[id]?.version ?? null;
}

export function birthPromptRef(id) {
  const entry = BIRTH_PROMPTS[id];
  if (!entry) throw new TypeError(`unknown birth-center prompt id ${String(id)}`);
  return `${entry.id}@${entry.version}`;
}
