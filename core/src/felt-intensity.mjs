// Role in Fibre: how strongly a Body was moved in one lived moment, read off
// its regulation frame (ADR-0052, ADR-0053). One measure for every life: the
// weight a childhood memory carries and the weight an adult memory carries
// are both how strongly the Body was moved, never a model's opinion.
//
// The strongest felt drive, as satisfaction (attained: progress past the set
// point, or, for the joy of someone here again, the pressure the core gives
// it) or as pressure. What the Body carries between moments is not this
// moment's doing: the standing hunger for something new or for company,
// having had enough, mood, the talk battery, missing someone who is not part
// of this moment, and steadiness (the
// stability dry run on adult memories, Dec 21: steadiness alone put 642 of
// 1,118 memories at the top).
const round = (value) => Math.round(value * 1000) / 1000;

// How strongly one felt drive moves the Body.
const strength = (item) => Math.max(item.pressure ?? 0, item.attained ? (item.progressError ?? 0) : 0);

// concerned: the person refs this moment is about (present, lost or met again).
export function feltIntensity(frame, { concerned = new Set() } = {}) {
  return round(Math.min(1, movingDrives(frame, { concerned }).reduce((peak, item) => Math.max(peak, strength(item)), 0)));
}

// The felt drives this moment moved, strongest first.
export function movingDrives(frame, { concerned = new Set() } = {}) {
  const moving = [];
  for (const item of frame?.drives ?? []) {
    if (item.felt === false) continue;
    if (item.family === "exploration" && item.targetRef === "world:novelty" && !item.attained) continue;
    if (item.targetRef === "self:weariness") continue;
    // How life has been going, how worn out by talk, and the hunger for
    // company are the day's, carried from moment to moment.
    if (item.family === "mood" || item.family === "social_energy" || item.targetRef === "self:connection") continue;
    if (item.family === "attachment_proximity" && !item.attained && item.targetRef?.startsWith("person:")
      && !concerned.has(item.targetRef.slice("person:".length))) continue;
    // Knowing what to expect of someone or somewhere is the Body at rest, not
    // a moment (ADR-0050): only unsettledness about who or where the moment
    // is about counts.
    if (item.family === "stability" && (item.attained || !concerned.has(String(item.targetRef).replace(/^[a-z]+:/u, "")))) continue;
    if (strength(item) > 0) moving.push(item);
  }
  return moving.sort((a, b) => strength(b) - strength(a));
}
