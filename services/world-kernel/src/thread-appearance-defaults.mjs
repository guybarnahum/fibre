// Role in Fibre: World Kernel embodiment & visual publication module for thread appearance defaults (birthplacePhysicalMigrationSuggestion).
// Enforces provenance, rights authority, and canonical visual lineage for Threads.
import { resolveLocalityGeographyEvidence } from "#core/src/locality-geography.mjs";
import appearanceDefaultsData from "#data/world/appearance-country-defaults.json" with { type: "json" };

const COUNTRY_DEFAULTS = Object.freeze(
  Object.fromEntries(
    Object.entries(appearanceDefaultsData.countryDefaults).map(([country, spec]) => [
      country,
      Object.freeze({ ...spec }),
    ]),
  ),
);

function birthCountry(identity) {
  const structured = identity?.birthPlace;
  if (structured && typeof structured === "object" && !Array.isArray(structured)) {
    const country = typeof structured.country === "string" ? structured.country.trim() : "";
    if (country !== "") return country;
  }
  const resolved = resolveLocalityGeographyEvidence([
    identity?.birthCity,
    structured?.displayName,
  ]);
  return resolved?.country ?? null;
}

export function birthplacePhysicalMigrationSuggestion(identity) {
  const country = birthCountry(identity);
  const suggested = country === null ? null : COUNTRY_DEFAULTS[country] ?? null;
  if (suggested === null) return null;
  return Object.freeze({
    source: "birthplace",
    country,
    maternal: Object.freeze({ ...suggested }),
    paternal: Object.freeze({ ...suggested }),
  });
}
