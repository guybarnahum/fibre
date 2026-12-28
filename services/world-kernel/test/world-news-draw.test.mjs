import assert from "node:assert/strict";
import test from "node:test";
import { heardProvenance, newsAsHeard, nextNewsFor } from "../src/world-news-draw.mjs";

const AT = "2026-12-23T09:00:00.000Z";
const item = (newsId, scope, extra = {}) => ({ newsId, scope, headline: `${scope} headline`, summary: "s", isReal: false, sourceRef: "fibre:x", ...extra });
const store = (offered, heard) => ({
  listUnheardCityNews: (_t, _l, { countryCode, scopes }) => countryCode ? offered.filter((n) => scopes.includes(n.scope)) : offered.filter((n) => n.scope === "city"),
  listHeardCityNews: () => heard.map((scope) => ({ scope })),
});

test("the news that reaches a Thread next is of the kind it has heard least lately: its city, its country, or the world", () => {
  const offered = [item("n_city", "city"), item("n_country", "country"), item("n_world", "world")];
  assert.equal(nextNewsFor({ experienceStore: store(offered, ["city", "city", "country"]), threadId: "thr_a", locality: "Addis Ababa", countryCode: "ET", at: AT }).newsId, "n_world");
  assert.equal(nextNewsFor({ experienceStore: store(offered, ["world", "country"]), threadId: "thr_a", locality: "Addis Ababa", countryCode: "ET", at: AT }).newsId, "n_city");
  assert.equal(nextNewsFor({ experienceStore: store(offered, []), threadId: "thr_a", locality: "Addis Ababa", countryCode: null, at: AT }).newsId, "n_city",
    "without a known country, only the city's talk");
  assert.equal(nextNewsFor({ experienceStore: store([], []), threadId: "thr_a", locality: "Addis Ababa", countryCode: "ET", at: AT }), null);
});

test("a real report keeps its source and attribution through hearing; the town's own talk carries none", () => {
  const real = item("n_gv", "world", { isReal: true, attribution: "Global Voices (CC BY 3.0)", license: "CC-BY-3.0", url: "https://globalvoices.org/x", sourceRef: "global-voices:1" });
  assert.deepEqual(newsAsHeard(real), { headline: "world headline", summary: "s", scope: "world", real: true, source: "global-voices:1", attribution: "Global Voices (CC BY 3.0)" });
  assert.deepEqual(heardProvenance(real), { scope: "world", isReal: true, attribution: "Global Voices (CC BY 3.0)", license: "CC-BY-3.0", url: "https://globalvoices.org/x" });
  assert.deepEqual(newsAsHeard(item("n_city", "city")), { headline: "city headline", summary: "s", scope: "city" });
});

test("a venue's country is known for its news even though the venue projection carries no code", async () => {
  const { countryCodeOf } = await import("../src/world-environment-opportunity.mjs");
  assert.equal(countryCodeOf({ origin: null, physicalVenue: { locality: "Addis Ababa", country: "Ethiopia" } }), "ET");
  assert.equal(countryCodeOf({ origin: { countryCode: "GE" }, physicalVenue: { locality: "Addis Ababa", country: "Ethiopia" } }), "GE");
  assert.equal(countryCodeOf({ origin: null, physicalVenue: { locality: "Atlantis", country: "Sea" } }), null);
});
