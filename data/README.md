# Reference data

Static, publicly verifiable reference data kept out of runtime code and loaded via `#data/*` (never live Thread state). Every file declares its `schema` and `evidence` provenance.

- `world/places/` — Reference venue JSON files (e.g. `tbilisi-national-library-building-iii.json`) documenting the exact schema accepted by `npm run world-place -- admit-public`.
- `world/locality-geography.json` — ISO 3166-1 alpha-2 country codes, WGS84 locality coordinates, and birthplace aliases consumed by `core/src/locality-geography.mjs`.
- `world/birthplace-sampler.json` — Macro-region birth share weights and urban/long-tail locality catalog consumed by `services/birth-center/src/birthplace-sampler.mjs`.
- `world/ways.json` — How people get around each city (each way's road or foot class, its stops and its wait), consumed by `services/world-kernel/src/journeys.mjs`; route times come from Google Maps Routes, this file adds what no service knows (open-world plan, O6).
- `world/thread-nature.json` — What every Thread knows of what it is (an artificial person born in Fibre, met by humans through insidefibre.com), facts only, in its own words; consumed by `services/world-kernel/src/thread-nature.mjs` into visitor and interior cognition.
- `world/appearance-country-defaults.json` — Coarse birth-country to physical reference-population priors consumed by `services/world-kernel/src/thread-appearance-defaults.mjs`.
- `host/crisis-helplines.json` — Publicly verified global and country crisis helplines for host-edge UI notices consumed by `services/thread-presentation/src/host-crisis-support.mjs` (ADR-0049).
- `library/wikipedia-seeds.json` — Fixed, Thread-blind CC BY-SA 4.0 Wikipedia seed catalog consumed by `tools/library/fill-library.mjs` (ADR-0042).
- `library/venue-shelves.json` — Thread-blind physical venue reading shelf profiles and topic affinity keywords consumed by `integrations/library/venue-shelves.mjs` (ADR-0042).
