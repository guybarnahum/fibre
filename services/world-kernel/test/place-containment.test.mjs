import assert from "node:assert/strict";
import test from "node:test";

import { checkPlanTravel } from "../src/lived-plan-cognition.mjs";
import { FOLD_MS, MOVE_MS, moveWithin, partOf } from "../src/place-containment.mjs";

// Places hold places: a walk inside one takes real time, set by the
// smallest place holding both ends; across town it is a journey.
const PLACES = {
  wpl_city:{ displayName:"Addis Ababa" },
  wpl_kirkos:{ displayName:"Kirkos", parentRef:"wpl_city" },
  wpl_home:{ displayName:"the family's two rooms in Kirkos", parentRef:"wpl_kirkos" },
  wpl_yard:{ displayName:"the shared cooking yard", parentRef:"wpl_home" },
  wpl_room:{ displayName:"the back room", parentRef:"wpl_home" },
  wpl_cafe:{ displayName:"a café", parentRef:"wpl_kirkos", physicalVenue:{ ref:"wpl_cafe", displayName:"a café" } },
  wpl_museum:{ displayName:"the National Museum", parentRef:"wpl_city", physicalVenue:{ ref:"wpl_museum", displayName:"the National Museum" } },
  wpl_egypt:{ displayName:"the Egypt room", parentRef:"wpl_museum" },
  wpl_cafeteria:{ displayName:"the cafeteria", parentRef:"wpl_museum" },
  wpl_station:{ displayName:"the station", parentRef:"wpl_city", scale:"complex" },
  wpl_hall:{ displayName:"the ticket hall", parentRef:"wpl_station" },
  wpl_platform:{ displayName:"platform 4", parentRef:"wpl_station" },
};
const livedNowStore = {
  getWorldPlace:(threadId, ref) => PLACES[ref] ?? null,
  getPrivatePlace:(threadId, ref) => ref === "wpl_home" ? { timeZone:"Africa/Addis_Ababa" } : null,
};
const move = (fromRef, toRef) => moveWithin({ threadId:"thr_x", fromRef, toRef, livedNowStore });

test("a walk inside a place takes time by how large the place is; between places it is a journey", () => {
  assert.equal(move("wpl_room", "wpl_yard").ms, MOVE_MS.dwelling, "room to yard is a walk within home");
  assert.equal(move("wpl_home", "wpl_yard").containerRef, "wpl_home");
  assert.equal(move("wpl_cafeteria", "wpl_egypt").ms, MOVE_MS.building, "a museum's galleries are a walk within it");
  assert.ok(move("wpl_hall", "wpl_platform").ms >= FOLD_MS, "a large station takes long enough to be lived");
  assert.equal(move("wpl_home", "wpl_cafe"), null, "home to a café in the same area is a journey");
  assert.equal(partOf({ threadId:"thr_x", ref:"wpl_yard", livedNowStore }), "your home");
  assert.equal(partOf({ threadId:"thr_x", ref:"wpl_egypt", livedNowStore }), "the National Museum");
  assert.equal(partOf({ threadId:"thr_x", ref:"wpl_home", livedNowStore }), null);
});

test("a plan may go from a room to the yard without a gap; to a café it must leave time to get there", () => {
  const stop = (ref, startAt, endAt, travel = null) => ({ physicalPlaceRef:ref, startAt, endAt, travelFromPrevious:travel });
  const home = checkPlanTravel({ threadId:"thr_x", livedNowStore, stops:[
    stop("wpl_room", "2026-12-24T04:00:00.000Z", "2026-12-24T05:00:00.000Z"),
    stop("wpl_yard", "2026-12-24T05:00:00.000Z", "2026-12-24T06:00:00.000Z")] });
  assert.equal(home[1].travelFromPrevious, "A few steps within home.");
  assert.throws(() => checkPlanTravel({ threadId:"thr_x", livedNowStore, stops:[
    stop("wpl_home", "2026-12-24T04:00:00.000Z", "2026-12-24T05:00:00.000Z"),
    stop("wpl_cafe", "2026-12-24T05:00:00.000Z", "2026-12-24T06:00:00.000Z", "Walk there.")] }), /without elapsed transit time/u);
  assert.throws(() => checkPlanTravel({ threadId:"thr_x", livedNowStore, stops:[
    stop("wpl_hall", "2026-12-24T04:00:00.000Z", "2026-12-24T05:00:00.000Z"),
    stop("wpl_platform", "2026-12-24T05:00:00.000Z", "2026-12-24T06:00:00.000Z")] }), /without elapsed transit time/u,
    "a walk long enough to be lived needs its own time");
});
