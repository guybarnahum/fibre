// Role in Fibre: habit, the first option a Thread considers (Living Loop
// design §4.3; Guy: habit comes first, with its history of outcomes on its
// side, and costs least). A projection of what it actually chose before in
// the same situation, rebuilt from its decision records, never stored as a
// trait: what it usually does, how settled that is, and how often it led
// anywhere the World recorded.
export const HABIT_WINDOW = 20;
// Settled after this many times the same.
const SETTLED_AFTER = 5;
const round = (value) => Math.round(value * 1000) / 1000;

export function habitFor(decisions, { window = HABIT_WINDOW } = {}) {
  const chosen = decisions.filter((d) => d.status === "decided" && d.choice).slice(0, window);
  if (chosen.length === 0) return null;
  const counts = new Map();
  for (const d of chosen) counts.set(d.choice, (counts.get(d.choice) ?? 0) + 1);
  const [usual, times] = [...counts].sort((a, b) => b[1] - a[1] || (a[0] === chosen[0].choice ? -1 : b[0] === chosen[0].choice ? 1 : 0))[0];
  const these = chosen.filter((d) => d.choice === usual);
  return Object.freeze({ usual, times, of: chosen.length,
    strength: round((times / chosen.length) * Math.min(1, times / SETTLED_AFTER)),
    lastAt: these[0].at, ledSomewhere: these.filter((d) => d.outcomeRefs.length > 0).length });
}
