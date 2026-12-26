import assert from "node:assert/strict";
import test from "node:test";
import { ROUTE_WAYS, journeyBetween } from "./google-routes.mjs";

const reply = (status, payload) => async (url, init) => {
  reply.seen = { url: String(url), init, body: JSON.parse(init.body) };
  return { ok: status >= 200 && status < 300, status, json: async () => payload };
};

test("a journey: duration, distance and where each end resolved, by Fibre's way of going", async () => {
  const fetchImpl = reply(200, { routes: [{ duration: "1260s", distanceMeters: 3400,
    legs: [{ startLocation: { latLng: { latitude: 9.01, longitude: 38.75 } }, endLocation: { latLng: { latitude: 9.03, longitude: 38.74 } } }] }] });
  const journey = await journeyBetween({ from: { address: "Kirkos, Addis Ababa, Ethiopia" }, to: { lat: 9.03, long: 38.74 }, way: "foot",
    apiKey: "k", fetchImpl });
  assert.deepEqual({ ...journey, source: { ...journey.source } }, { way: "foot", ms: 1_260_000, distanceM: 3400, from: { lat: 9.01, long: 38.75 },
    to: { lat: 9.03, long: 38.74 }, source: { provider: "google-routes", travelMode: "WALK" } });
  assert.equal(reply.seen.init.headers["X-Goog-Api-Key"], "k");
  assert.match(reply.seen.init.headers["X-Goog-FieldMask"], /routes\.duration/u);
  assert.deepEqual(reply.seen.body.origin, { address: "Kirkos, Addis Ababa, Ethiopia" });
  assert.deepEqual(reply.seen.body.destination, { location: { latLng: { latitude: 9.03, longitude: 38.74 } } });
  assert.equal(reply.seen.body.travelMode, "WALK");
});

test("no route that way is null, not a guess; a failure says whether to retry; nothing runs without a key or a known way", async () => {
  assert.equal(await journeyBetween({ from: { address: "a" }, to: { address: "b" }, way: "transit", apiKey: "k", fetchImpl: reply(200, {}) }), null);
  await assert.rejects(journeyBetween({ from: { address: "a" }, to: { address: "b" }, way: "road", apiKey: "k",
    fetchImpl: reply(429, { error: { message: "quota" } }) }), (error) => error.retryable === true && /quota/u.test(error.message));
  await assert.rejects(journeyBetween({ from: { address: "a" }, to: { address: "b" }, way: "road", apiKey: "" }), /GOOGLE_MAPS_ROUTES_API_KEY/u);
  await assert.rejects(journeyBetween({ from: { address: "a" }, to: { address: "b" }, way: "minibus", apiKey: "k", fetchImpl: reply(200, {}) }), /unknown way/u);
  assert.deepEqual(Object.keys(ROUTE_WAYS), ["foot", "road", "transit", "bicycle"]);
});
