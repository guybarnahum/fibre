// Role in Fibre: where a Body fault goes (core/src/regulation-faults.mjs): a
// drive left out of a frame because it was not a number. Deployed, it is a
// log line for the tail; a rehearsal passes its own log so the fault lands in
// events.jsonl and its summary. Never a feeling, never World history.
let sink = (event) => console.log(JSON.stringify(event));
export function configureBodyFaultSink(fn) {
  if (typeof fn !== "function") throw new TypeError("Body fault sink must be a function");
  sink = fn;
}

// One event per frame with faults: which Thread, where in World it was being
// felt, at what moment, and each fault with what fed it.
export function reportBodyFaults(frame, { threadId = null, where = null } = {}) {
  if (frame?.faults?.length > 0) {
    try { sink({ event: "body-drive-fault", threadId, where, asOf: frame.asOf, faults: frame.faults }); }
    catch { /* a report must never stop a life */ }
  }
  return frame;
}
