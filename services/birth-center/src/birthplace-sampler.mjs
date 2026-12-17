// Role in Fibre: Birth Center authority module for birthplace sampler (sampleBirthplace).
// Runs provider-facing Thread birth, parentage, and Genesis childhood generation.
import { localityCoordinates } from "#core/src/locality-geography.mjs";
import birthplaceSamplerData from "#data/world/birthplace-sampler.json" with { type: "json" };
import { sha256 } from "./genesis-development-contracts.mjs";

const LONG_TAIL_SHARE = birthplaceSamplerData.longTailShare;
const LOCALITY_POPULATION_EXPONENT = birthplaceSamplerData.localityPopulationExponent;

// Macro-region birth weights and locality catalog loaded from data/world/birthplace-sampler.json.
const REGIONS = Object.freeze(
  birthplaceSamplerData.regions.map((region) => Object.freeze({
    id: region.id,
    weight: region.weight,
    anchors: Object.freeze(region.anchors.map((entry) => Object.freeze({ place: entry.place, populationK: entry.populationK }))),
    longTail: Object.freeze(region.longTail.map((entry) => Object.freeze({ place: entry.place, populationK: entry.populationK }))),
  })),
);

export const BIRTHPLACE_ANCHOR_COUNT = REGIONS.reduce((sum, region) => sum + region.anchors.length, 0);
export const BIRTHPLACE_LONG_TAIL_SHARE = LONG_TAIL_SHARE;
export const BIRTHPLACES = Object.freeze(REGIONS.flatMap((region) => (
  [["anchor", region.anchors], ["long_tail", region.longTail]].flatMap(([tier, localities]) =>
    localities.map((locality) => {
      const coordinates = localityCoordinates(locality.place);
      if (!coordinates) throw new Error(`missing coordinates for birthplace ${locality.place}`);
      const slash = locality.place.indexOf("/");
      return Object.freeze({
        place: locality.place,
        country: locality.place.slice(0, slash),
        city: locality.place.slice(slash + 1),
        lat: coordinates.lat,
        long: coordinates.long,
        populationK: locality.populationK,
        region: region.id,
        tier,
      });
    }),
  )
)));

function unit(requestId, label) {
  // Historical deterministic namespace: keep stable unless birthplace sampling is intentionally reseeded.
  const digest = sha256(`fibre-modern-birthplace:${label}:${requestId}`);
  return Number.parseInt(digest.slice(0, 12), 16) / 0xffffffffffff;
}

function weightedChoice(values, weightOf, draw) {
  const weights = values.map(weightOf);
  const total = weights.reduce((sum, value) => sum + value, 0);
  let cursor = draw * total;
  for (let index = 0; index < values.length; index += 1) {
    cursor -= weights[index];
    if (cursor <= 0) return values[index];
  }
  return values.at(-1);
}

export function sampleBirthplace(requestId) {
  if (typeof requestId !== "string" || requestId.trim() === "") throw new TypeError("Genesis requestId is required");
  const region = weightedChoice(REGIONS, (candidate) => candidate.weight, unit(requestId, "region"));
  const kind = unit(requestId, "kind") < LONG_TAIL_SHARE ? "long_tail" : "anchor";
  const localities = kind === "long_tail" ? region.longTail : region.anchors;
  const locality = weightedChoice(
    localities,
    (candidate) => candidate.populationK ** LOCALITY_POPULATION_EXPONENT,
    unit(requestId, "locality"),
  );
  return Object.freeze({ place: locality.place, kind, region: region.id });
}
