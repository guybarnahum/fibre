// Opaque World references in a model's input (`thr_…`, `mem_…`, `evt_…`,
// with 16 or more hex characters) carry no meaning the model can read, yet on
// Dec 3 they were 13–41% of what several jobs sent (contact.decision 34%,
// mostly provenance refs). A model sees each as a short stand-in: the
// reference's own first hex characters (`thr_0d3f`, `mem_9a8b`), longer only
// where another reference in the same input would read the same. They carry
// no order (numbered stand-ins, Dec 6, seemed to nudge whom a Thread chose),
// and a reference reads the same in every request, so a provider's prompt
// cache still matches. What the model answers is translated back before
// anyone reads it, so World checks every reference against what it offered,
// exactly as before. Text, never meaning: nothing is dropped, reordered or
// summarized.
const OPAQUE = /\b(sha256):([0-9a-f]{16,})\b|\b([a-z][a-z0-9]{1,11})_([0-9a-f]{16,})\b/gu;
const STAND_IN = /\b(sha256):([0-9a-f]{4,15})\b|\b([a-z][a-z0-9]{1,11})_([0-9a-f]{4,15})\b/gu;
const SHORTEST = 4;

// The input as the model sees it, and how to read its answer back.
export function standInsFor(input) {
  const original = JSON.stringify(input ?? null);
  const toStandIn = new Map(), toRef = new Map();
  const nameFor = (ref, sep, prefix, hex) => {
    if (!toStandIn.has(ref)) {
      // Its own first hex characters; longer while another reference here,
      // or a name the input already uses, would read the same.
      let length = SHORTEST, standIn;
      do { standIn = `${prefix}${sep}${hex.slice(0, length)}`; length += 2; }
      while (length <= 16 && (toRef.has(standIn) || new RegExp(`\\b${standIn}\\b`, "u").test(original)));
      if (toRef.has(standIn)) standIn = ref;
      toStandIn.set(ref, standIn);
      toRef.set(standIn, ref);
    }
    return toStandIn.get(ref);
  };
  const shown = (value) => typeof value === "string"
    ? value.replace(OPAQUE, (ref, shaPrefix, shaHex, prefix, hex) =>
      shaPrefix ? nameFor(ref, ":", shaPrefix, shaHex) : nameFor(ref, "_", prefix, hex))
    : Array.isArray(value) ? value.map(shown)
      : value !== null && typeof value === "object"
        ? Object.fromEntries(Object.entries(value).map(([key, item]) => [shown(key), shown(item)])) : value;
  const back = (value) => typeof value === "string" ? value.replace(STAND_IN, (text) => toRef.get(text) ?? text)
    : Array.isArray(value) ? value.map(back)
      : value !== null && typeof value === "object"
        ? Object.fromEntries(Object.entries(value).map(([key, item]) => [back(key), back(item)])) : value;
  const seen = shown(input);
  return Object.freeze({ input: seen, standIns: toStandIn.size, restore: (output) => (toRef.size === 0 ? output : back(output)) });
}

// Jobs still asked with the World's references in full, because replay
// showed stand-ins change what they decide: body.interoception wrote 17% more
// states with them (370 against 315 over 200 recorded requests, Dec 6).
export const ASKED_IN_FULL = Object.freeze(["body.interoception"]);
const inFull = (request) => ASKED_IN_FULL.includes(String(request?.promptRef ?? "").split("@")[0]);

// A reasoning adapter whose model sees stand-ins and whose answers come back
// with the World's own references. A live expression streams as spoken; only
// its input is shown with stand-ins.
export function withStandIns(adapter) {
  return Object.freeze({
    ...adapter,
    async invoke(request) {
      if (inFull(request)) return adapter.invoke(request);
      const seen = standInsFor(request?.input);
      const result = await adapter.invoke({ ...request, input: seen.input });
      return { ...result, output: seen.restore(result.output) };
    },
    ...(typeof adapter.streamExpression === "function" ? {
      streamExpression: (request) => adapter.streamExpression(inFull(request) ? request : { ...request, input: standInsFor(request?.input).input }),
    } : {}),
  });
}
