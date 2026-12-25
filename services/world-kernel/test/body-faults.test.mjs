import assert from "node:assert/strict";
import test from "node:test";
import { configureBodyFaultSink, reportBodyFaults } from "../src/body-faults.mjs";

test("a frame with a fault is reported once with its Thread and where it was felt; a sound frame is not", () => {
  const seen = [];
  configureBodyFaultSink((event) => seen.push(event));
  try {
    const frame = { asOf:"2026-12-24T12:01:00.000Z", drives:[], faults:[{ family:"standing", targetRef:"self:standing", fields:["progressError"] }] };
    assert.equal(reportBodyFaults(frame, { threadId:"thr_x", where:"lived history" }), frame);
    reportBodyFaults({ asOf:"2026-12-24T12:01:00.000Z", drives:[] }, { threadId:"thr_x" });
    assert.equal(seen.length, 1);
    assert.equal(seen[0].event, "body-drive-fault");
    assert.equal(seen[0].where, "lived history");
    configureBodyFaultSink(() => { throw new Error("sink down"); });
    assert.doesNotThrow(() => reportBodyFaults(frame, { threadId:"thr_x" }), "a report stopped a life");
  } finally { configureBodyFaultSink(() => {}); }
});
