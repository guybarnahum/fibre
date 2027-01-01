// Role in Fibre: a Body signal that is not a number is a fault upstream, never
// a feeling (rehearsal regenesis-lived-day, Dec 24: one non-finite standing
// drive blocked a Thread's planning). The frame goes on without that one
// drive, and the fault is named with what fed it, so World can report it and
// a person can find its cause: the drive's numbers, the inherited direction,
// the percept slice it was computed from, and the frame's moment.
const NUMBERS = ["pressure", "urgency", "progressError", "predictionError"];
const INPUTS = Object.freeze({
  exploration: "exploration", mastery_itch: "mastery", closure: "closure", social_contact: "contact",
  social_energy: "socialEnergy", trust: "trust", attachment_proximity: "bonds", standing: "standing",
  stability: "stability", mood: "mood", sensory_load: "internal", thermal_comfort: "environment", provocation: "provocation",
});
const MAX_INPUT_CHARS = 900;

const slice = (value) => {
  let text;
  try { text = JSON.stringify(value, (key, item) => (typeof item === "number" && !Number.isFinite(item) ? String(item) : item)); }
  catch { text = "unserializable"; }
  return text === undefined ? null : text.length > MAX_INPUT_CHARS ? `${text.slice(0, MAX_INPUT_CHARS)}…` : text;
};

// -0 is a number that rounds to nothing: passed on as 0, never a fault and
// never through (m1-gate-5, Jan 1: -0 blocked a Thread's planning while no
// fault was named).
const unsigned = (item) => (NUMBERS.some((key) => Object.is(item[key], -0))
  ? { ...item, ...Object.fromEntries(NUMBERS.filter((key) => Object.is(item[key], -0)).map((key) => [key, 0])) } : item);
export function withoutFaults(drives, percept) {
  const faults = [];
  const sound = drives.map(unsigned).filter((item) => {
    const bad = NUMBERS.filter((key) => !Number.isFinite(item[key]));
    if (bad.length === 0) return true;
    const input = item.vicarious ? "others" : INPUTS[item.family] ?? null;
    faults.push(Object.freeze({
      family: item.family, targetRef: item.targetRef, fields: bad,
      values: Object.fromEntries(NUMBERS.map((key) => [key, Number.isFinite(item[key]) ? item[key] : String(item[key])])),
      inheritedDirection: item.inheritedDirection ?? null, attained: item.attained ?? null,
      input, percept: input === null ? null : slice(percept?.[input] ?? null),
    }));
    return false;
  });
  return { drives: sound, faults: Object.freeze(faults) };
}
