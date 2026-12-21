// Role in Fibre: Verifies static reference data under data/ carries schema and
// evidence provenance and loads cleanly into every runtime consumer.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { FIBRE_LOCALITY_GEOGRAPHY, resolveLocalityGeography } from "#core/src/locality-geography.mjs";
import { BIRTHPLACES, sampleBirthplace } from "#services/birth-center/src/birthplace-sampler.mjs";
import { birthplacePhysicalMigrationSuggestion } from "#services/world-kernel/src/thread-appearance-defaults.mjs";
import { crisisResourcesForCountry } from "#services/thread-presentation/src/host-crisis-support.mjs";
import { VENUE_SHELF_IDS, resolveVenueShelf } from "#integrations/library/venue-shelves.mjs";
import { DEFAULT_STACK_EXCHANGE_SITES } from "#integrations/library/stack-exchange.mjs";
import {
  DEFAULT_MAX_ARTICLES,
  DEFAULT_MAX_DISCUSSIONS,
  FIXED_WIKIPEDIA_SEEDS,
} from "#tools/library/fill-library.mjs";

const REPO_ROOT = resolve(fileURLToPath(new URL("../..", import.meta.url)));

const REFERENCE_FILES = Object.freeze([
  "data/world/locality-geography.json",
  "data/world/birthplace-sampler.json",
  "data/world/appearance-country-defaults.json",
  "data/host/crisis-helplines.json",
  "data/library/wikipedia-seeds.json",
  "data/library/venue-shelves.json",
]);

test("every reference dataset under data/ declares schema and evidence provenance", () => {
  for (const rel of REFERENCE_FILES) {
    const parsed = JSON.parse(readFileSync(resolve(REPO_ROOT, rel), "utf8"));
    assert.equal(typeof parsed.schema, "string", `${rel} must declare schema`);
    assert.ok(parsed.schema.trim().length > 0, `${rel} schema must be non-empty`);
    assert.ok(parsed.evidence && typeof parsed.evidence === "object", `${rel} must declare evidence provenance`);
    assert.ok(Object.keys(parsed.evidence).length > 0, `${rel} evidence must not be empty`);
  }
});

test("reference data consumers load complete tables cleanly from data/", () => {
  assert.ok(FIBRE_LOCALITY_GEOGRAPHY.length >= 100);
  assert.equal(resolveLocalityGeography("Ethiopia/Addis Ababa")?.countryCode, "ET");
  assert.ok(BIRTHPLACES.length >= 90);
  assert.ok(sampleBirthplace("req_ref_data_check").place.includes("/"));
  assert.equal(birthplacePhysicalMigrationSuggestion({ birthPlace: { country: "Ethiopia" } })?.maternal.referencePopulation, "afr_east");
  assert.equal(crisisResourcesForCountry("ET")[0].url, "https://findahelpline.com");
  assert.ok(VENUE_SHELF_IDS.includes("library") && resolveVenueShelf("cafe")?.kinds.includes("news"));
  for (const id of VENUE_SHELF_IDS) {
    const shelf = resolveVenueShelf(id);
    assert.equal(typeof shelf?.where, "string", `shelf ${id} must declare a natural-language where phrase`);
    assert.ok(shelf.where.trim().length > 0, `shelf ${id} where phrase must be non-empty`);
  }
  assert.equal(resolveVenueShelf("cafe")?.where, "on the café's reading rack");
  assert.equal(resolveVenueShelf("fiction")?.where, "on the stories and plays shelf");
  assert.ok(FIXED_WIKIPEDIA_SEEDS.length >= 100, "curated Thread-blind Wikipedia seed catalog must span everyday domains");
  const normalizedSeeds = FIXED_WIKIPEDIA_SEEDS.map((s) => s.trim().toLowerCase());
  assert.equal(new Set(normalizedSeeds).size, normalizedSeeds.length, "Wikipedia seeds must not contain duplicates");
  for (const domainSeed of [
    "addis ababa",
    "krar",
    "injera",
    "pigeon racing",
    "beekeeping",
    "chess",
    "association football",
    "carpentry",
    "weaving",
    "amateur radio",
    "amateur astronomy",
  ]) {
    assert.ok(normalizedSeeds.includes(domainSeed), `expected everyday seed "${domainSeed}" in data/library/wikipedia-seeds.json`);
  }
  assert.ok(
    DEFAULT_MAX_ARTICLES >= FIXED_WIKIPEDIA_SEEDS.length,
    "library:fill default maxArticles must cover every curated Wikipedia seed before link expansion",
  );
  const totalStackExchangeQuota = DEFAULT_STACK_EXCHANGE_SITES.reduce((sum, s) => sum + (s.count ?? 0), 0);
  assert.ok(
    DEFAULT_MAX_DISCUSSIONS >= totalStackExchangeQuota,
    "library:fill default maxDiscussions must cover every configured Stack Exchange community",
  );
});
