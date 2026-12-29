import assert from "node:assert/strict";
import test from "node:test";
import { safetyPercept } from "../src/safety-body.mjs";

// Exploration-and-caution design, E2: what the world did to a Thread itself,
// still with it, and where it is now.
const SELF = "thr_safety_self";
const AT = "2026-12-24T18:00:00.000Z";
const hurt = (at, happened = "threatened") => ({ happeningId: `h_${at}`, at, subject: "self", happened, by: "world_person:person_pl_x", channel: "met" });
const situation = (placeRef, at = AT) => ({ threadId: SELF, situationId: `sit_${placeRef}_${at}`, establishedAt: at, location: { kind: "place", placeRef }, wakefulness: "awake" });
const stores = (rows, then = "wpl_cafe") => ({
  experienceStore: { listLiveHappenings: (_t, party, { since, before }) => rows.filter((r) => r.at >= since && r.at < before) },
  livedNowStore: {
    getPrivatePlace: (_t, ref) => ref === "wpl_home" ? { timeZone: "Africa/Addis_Ababa" } : null,
    getWorldPlace: () => null, getPreviousSituation: () => situation(then, "2026-12-24T10:00:00.000Z"), listHousehold: () => [],
  },
});

test("a threat lived at a place stays with the Thread for days, fading; at home or away is known", () => {
  const rows = [hurt("2026-12-24T17:00:00.000Z")];
  const there = safetyPercept({ ...stores(rows), threadId: SELF, currentSituation: situation("wpl_cafe"), at: AT });
  assert.ok(there.threat > 0.6 && there.threat <= 0.7, `${there.threat}`);
  assert.deepEqual([there.atHome, there.distance], [false, 0], "still where it happened");
  const home = safetyPercept({ ...stores(rows), threadId: SELF, currentSituation: situation("wpl_home"), at: AT });
  assert.deepEqual([home.atHome, home.homeBond, home.distance], [true, 0, 1], "home, with no one there it is bonded to");
  const later = safetyPercept({ ...stores(rows), threadId: SELF, currentSituation: situation("wpl_home"), at: "2026-12-27T18:00:00.000Z" });
  assert.ok(later.threat < there.threat, "it fades");
  assert.equal(safetyPercept({ ...stores([hurt("2026-12-01T17:00:00.000Z")]), threadId: SELF, currentSituation: situation("wpl_home"), at: AT }), null,
    "weeks ago: no longer with it");
  assert.equal(safetyPercept({ ...stores([{ ...hurt(AT.replace("18:", "17:")), happened: "credited" }]), threadId: SELF,
    currentSituation: situation("wpl_home"), at: AT }), null, "only what threatens it counts");
});
