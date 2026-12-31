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
// Neither the lift of a life lately full nor the pull to tell of it is this
// moment's doing: both are carried from what was lived before, and counting
// them made a full life weigh every quiet moment heavily and an empty one
// weigh none (Gemini, lived-out-2 rehearsal, Dec 30: the lived -> share ->
// intensity -> lived loop).
const carriedLift = (item) => item.targetRef === "self:share" || (item.targetRef === "world:novelty" && item.attained);
export function feltIntensity(frame, { concerned = new Set() } = {}) {
  return round(Math.min(1, movingDrives(frame, { concerned }).filter((item) => !carriedLift(item))
    .reduce((peak, item) => Math.max(peak, strength(item)), 0)));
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
    // Liking someone, glad of them here or wanting them apart, is carried from
    // what was lived with them before (Gemini's liking audit, Dec 30); what
    // this moment with them does is its moment's own (moodMoved).
    if (item.liked) continue;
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

// How strongly a moment moved the mood, read off the Body before and after
// it (the world's moments, Dec 30): mood is carried from moment to moment, so
// only its change is this moment's doing. A swing across half the mood's
// range (-1..1) weighs fully; one delight swings it about 0.6 (dry run:
// moodOf, 2 delights a day for 3 days).
const MOOD_SWING = 1;
export function moodMoved(before, after) {
  const level = (frame) => frame?.drives?.find((item) => item.family === "mood")?.mood?.level ?? 0;
  return round(Math.min(1, Math.abs(level(after) - level(before)) / MOOD_SWING));
}
