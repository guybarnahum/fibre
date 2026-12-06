// Opaque World references in a model's input (`thr_…`, `mem_…`, `evt_…`,
// with 16 or more hex characters) carry no meaning the model can read, yet on
// Dec 3 they were 13–41% of what several jobs sent (contact.decision 34%,
// mostly provenance refs). A model sees each as a short stand-in, numbered in
// order of first appearance (`thr_1`, `mem_2`, …), so an unchanged prefix of
// the input keeps the same stand-ins and still matches a provider's prompt
// cache. What the model answers is translated back before anyone reads it,
// so World checks every reference against what it offered, exactly as before.
// Text, never meaning: nothing is dropped, reordered or summarized.
const OPAQUE = /\b([a-z][a-z0-9]{1,11})_([0-9a-f]{16,})\b/gu;
const STAND_IN = /\b([a-z][a-z0-9]{1,11})_(\d{1,5})\b/gu;

// The input as the model sees it, and how to read its answer back.
export function standInsFor(input) {
  const original = JSON.stringify(input ?? null);
  const toStandIn = new Map(), toRef = new Map();
  let next = 0;
  const nameFor = (ref, prefix) => {
    if (!toStandIn.has(ref)) {
      let standIn;
      // A stand-in never borrows a name the input already uses.
      do { next += 1; standIn = `${prefix}_${next}`; } while (new RegExp(`\\b${standIn}\\b`, "u").test(original));
      toStandIn.set(ref, standIn);
      toRef.set(standIn, ref);
    }
    return toStandIn.get(ref);
  };
  const shown = (value) => typeof value === "string" ? value.replace(OPAQUE, (ref, prefix) => nameFor(ref, prefix))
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

// A reasoning adapter whose model sees stand-ins and whose answers come back
// with the World's own references. A live expression streams as spoken; only
// its input is shown with stand-ins.
export function withStandIns(adapter) {
  return Object.freeze({
    ...adapter,
    async invoke(request) {
      const seen = standInsFor(request?.input);
      const result = await adapter.invoke({ ...request, input: seen.input });
      return { ...result, output: seen.restore(result.output) };
    },
    ...(typeof adapter.streamExpression === "function" ? {
      streamExpression: (request) => adapter.streamExpression({ ...request, input: standInsFor(request?.input).input }),
    } : {}),
  });
}
