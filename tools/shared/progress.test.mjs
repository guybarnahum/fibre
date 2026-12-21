import assert from "node:assert/strict";
import test from "node:test";
import { createProgress } from "./progress.mjs";

// One way to show progress in every long-running tool: in place in a
// terminal, the run-with-progress protocol under npm, plain lines in logs.
const sink = (props = {}) => { const out = []; return { out, stream: { write: (t) => out.push(t), ...props } }; };

test("in a terminal, progress updates one line in place and clears before results", () => {
  const { out, stream } = sink({ isTTY: true, columns: 20 });
  const p = createProgress({ stream, errorStream: stream, environment: {} });
  p.update("Thread 1/8 · episodes window_01 and more text");
  p.note("Nathan: done");
  p.done();
  assert.ok(out[0].startsWith("\r\u001b[2K") && out[0].endsWith("…") && [...out[0].slice(5)].length <= 19);
  assert.deepEqual(out.slice(1), ["\r\u001b[2K", "Nathan: done\n"]);
});

test("under npm run, progress speaks the wrapper's protocol; in a log, plain lines", () => {
  const wrapped = sink();
  createProgress({ stream: wrapped.stream, errorStream: wrapped.stream, environment: { FIBRE_PROGRESS_PROTOCOL: "1" } }).update("2/8");
  assert.deepEqual(wrapped.out, ['{"progress":"2/8"}\n']);
  const log = sink(), err = sink();
  createProgress({ stream: log.stream, errorStream: err.stream, environment: {} }).update("3/8");
  assert.deepEqual([log.out, err.out], [[], ["3/8\n"]]);
});
