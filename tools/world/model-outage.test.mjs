import assert from "node:assert/strict";
import test from "node:test";
import { isOutage, outageWaiter, waitingThroughOutages } from "./model-availability.mjs";

// A laptop that sleeps takes the network with it; a rehearsal waits it out
// and goes on, instead of ending or living through failed calls.
const clock = () => { let t = 0; return { now: () => t, sleep: async (ms) => { t += ms; } }; };
const fetchFailed = Object.assign(new Error("OpenAI model request failed: fetch failed"), { code: "MODEL_TRANSPORT_ERROR" });

test("a call that cannot reach its model is asked again until the network is back", async () => {
  const c = clock(), said = [], logged = [];
  const waiter = outageWaiter({ ...c, say: (line) => said.push(line), log: (event) => logged.push(event.event) });
  let tries = 0;
  const adapter = waitingThroughOutages({ async invoke() { tries += 1; if (tries < 4) throw fetchFailed; return { output: { ok: true } }; } }, waiter, "encounter");
  assert.deepEqual(await adapter.invoke({}), { output: { ok: true } });
  assert.equal(tries, 4);
  assert.ok(said.some((line) => /waiting for the models/u.test(line)) && said.some((line) => /reachable again/u.test(line)));
  assert.deepEqual([...new Set(logged)], ["model-outage-wait", "model-outage-ended"]);
});

test("a refused key, a bad answer, or an outage past its limit is not waited out", async () => {
  const c = clock();
  const waiter = outageWaiter({ ...c, say: () => {}, wait: { firstMs: 1000, longestMs: 1000, maxWaitMs: 5000 } });
  const refused = Object.assign(new Error("bad key"), { code: "MODEL_AUTHENTICATION_ERROR" });
  assert.equal(isOutage(refused), false);
  await assert.rejects(waitingThroughOutages({ async invoke() { throw refused; } }, waiter).invoke({}), /bad key/u);
  await assert.rejects(waitingThroughOutages({ async invoke() { throw new Error("schema mismatch"); } }, waiter).invoke({}), /schema/u);
  await assert.rejects(waitingThroughOutages({ async invoke() { throw fetchFailed; } }, waiter).invoke({}), /fetch failed/u);
  assert.ok(isOutage(Object.assign(new TypeError("fetch failed"), { cause: { code: "ENOTFOUND" } })));
});

test("a spoken turn is asked again only if nothing of it had arrived", async () => {
  const c = clock();
  const waiter = outageWaiter({ ...c, say: () => {} });
  let tries = 0;
  const adapter = waitingThroughOutages({ async *streamExpression() {
    tries += 1;
    if (tries < 3) throw fetchFailed;
    yield { type: "expression_delta", text: "Hello" };
  } }, waiter);
  const events = [];
  for await (const event of adapter.streamExpression({})) events.push(event);
  assert.equal(events.length, 1);
  let mid = 0;
  const broken = waitingThroughOutages({ async *streamExpression() { mid += 1; yield { type: "expression_delta", text: "Hel" }; throw fetchFailed; } }, waiter);
  await assert.rejects((async () => { for await (const _ of broken.streamExpression({})) { /* half a turn */ } })(), /fetch failed/u);
  assert.equal(mid, 1, "half a spoken turn is never spoken again");
});
