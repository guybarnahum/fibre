// Role in Fibre: a neighbourhood's common places, the ones everyone who lives
// there knows and uses, authored once per neighbourhood and kept beside Fibre
// as data a person can read and correct (life-around design, N0). Nothing about
// which neighbourhoods exist or what kinds of place they hold is in code: the
// neighbourhoods are the ones Fibre's lives were born into (the lab's
// candidates: each household's structured neighbourhood and birthplace), and
// what each holds is the World's authoring, as data. World admits them as
// shared public places under the shared neighbourhood (Gemini's loader).
//
//   node --env-file-if-exists=.env tools/world/author-neighbourhood-places.mjs --lab <genesis-lab dir> [--model provider:model] [--force]
//
// Writes data/world/places/<city>/<sub-city>/<neighbourhood>.json (schema
// fibre.neighbourhood-places.v1). An existing file is kept unless --force.
// Descriptive names, never invented proper names; a proper name only for a
// real place the model is certain of, with its evidence when it has one.
import { existsSync } from "node:fs";
import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { loadDeploymentManifest, resolveServiceDeployment } from "../deployment/deployment-manifest.mjs";
import { reasoningIntegrationFor, selectReasoningIntegration } from "#infra/deployments/routing/integration-selection.mjs";
import { parseModelSpec } from "#infra/deployments/routing/model-certifications.mjs";
import { normalizeVenueSchedule } from "#services/world-kernel/src/venue-schedule.mjs";
import { resolveLocalityGeography } from "#core/src/locality-geography.mjs";

export const SCHEMA = "fibre.neighbourhood-places.v1";
const WINDOW = { type: "object", additionalProperties: false, required: ["days", "from", "to"],
  properties: { days: { type: "array", minItems: 1, maxItems: 7, items: { type: "integer", minimum: 0, maximum: 6 } },
    from: { type: "string", pattern: "^([01]\\d|2[0-3]):[0-5]\\d$" }, to: { type: "string", pattern: "^([01]\\d|2[0-3]):[0-5]\\d$" } } };
export const PLACES_SCHEMA = Object.freeze({
  type: "object", additionalProperties: false, required: ["places"],
  properties: { places: { type: "array", minItems: 4, maxItems: 10, items: {
    type: "object", additionalProperties: false,
    required: ["displayName", "kind", "description", "affordances", "pursuits", "openingHours", "programs", "properName", "evidenceRef"],
    properties: {
      displayName: { type: "string", minLength: 3, maxLength: 80 },
      kind: { type: "string", minLength: 3, maxLength: 40 },
      description: { type: "string", minLength: 20, maxLength: 300 },
      affordances: { type: "array", minItems: 2, maxItems: 6, items: { type: "string", minLength: 2, maxLength: 40 } },
      pursuits: { type: "array", maxItems: 6, items: { type: "string", minLength: 2, maxLength: 40 } },
      openingHours: { type: "array", minItems: 1, maxItems: 7, items: WINDOW },
      programs: { type: "array", maxItems: 4, items: { ...WINDOW, required: ["what", "days", "from", "to"],
        properties: { what: { type: "string", minLength: 3, maxLength: 120 }, ...WINDOW.properties } } },
      properName: { type: "boolean" },
      evidenceRef: { anyOf: [{ type: "string", pattern: "^https://\\S+$" }, { type: "null" }] },
    } } } },
});

export const SYSTEM_PROMPT = `You are Fibre's World. Name the common places of one neighbourhood of a real city: the places everyone who lives there knows and uses in ordinary life, where neighbours run into each other.
The neighbourhood is a few streets people call by one name, inside the sub-city given (when one is given), not the sub-city or the city as a whole: its own small places, a short walk from its homes, not the city's landmarks.
residentsSay is how households living there describe their neighbourhood: what they say is there is there, so the places you name agree with it.
Give four to ten, whatever this neighbourhood really has and its people really use, as they would be in this city: not tourist sites, not places in other neighbourhoods, not anyone's home, and none of cityVenues, which the World already holds.
displayName: as residents would say it, descriptive unless you are certain of the real proper name. Never invent a proper name. properName: true only when the displayName is a real place's real name you are certain of; then evidenceRef is an https link to a page about that very place when you know one, never a search or map query, otherwise null.
kind: what kind of place it is, in a word or two, as people there would say.
description: one or two sentences of what it is like and who is there, concretely.
affordances: what people do there, a few short phrases.
pursuits: the subset of affordances that are genuine pursuits (craft, repair, art, music, learning, sport, or a practice a person can try or grow at); empty when all affordances are everyday errands, transit, shopping, or ordinary coffee/tea.
openingHours: its local hours as it really runs, days 0 (Sunday) to 6, 24-hour HH:MM.
programs: what happens there at set times, at their real hours, when it has any; empty when none.
Return JSON matching the supplied schema.`;

const slug = (text) => String(text).toLowerCase().normalize("NFKD").replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-|-$/gu, "");

// The authored places, checked as World will check them; throws on any defect.
export function checkedPlaces(output, { neighbourhood }) {
  const seen = new Set();
  return output.places.map((place, i) => {
    const key = place.displayName.trim().toLowerCase();
    if (seen.has(key)) throw new TypeError(`places[${i}] repeats ${place.displayName}`);
    seen.add(key);
    if (place.properName === false && place.evidenceRef !== null) throw new TypeError(`places[${i}] has evidence but no proper name`);
    // A search is not evidence: it attests nothing about the place.
    if (place.evidenceRef !== null && /[?&](q|query|api)=|\/search\b/iu.test(place.evidenceRef)) throw new TypeError(`places[${i}] evidence is a search, not a page about ${place.displayName}`);
    const schedule = normalizeVenueSchedule({ openingHours: place.openingHours, ...(place.programs.length > 0 ? { programs: place.programs } : {}) });
    const affordances = place.affordances.map((item) => item.trim());
    const offered = new Set(affordances);
    const pursuits = Array.isArray(place.pursuits) ? [...new Set(place.pursuits.map((item) => item.trim()))] : [];
    for (const item of pursuits) {
      if (!offered.has(item)) throw new TypeError(`places[${i}] pursuit "${item}" is not in affordances`);
    }
    return { displayName: place.displayName.trim(), kind: place.kind.trim(), neighbourhood, description: place.description.trim(),
      affordances, pursuits, ...schedule, properName: place.properName, evidenceRef: place.evidenceRef };
  });
}

// The neighbourhoods Fibre's lives were born into, from structured fields only:
// city (the child's birthplace, through Fibre's locality dataset), sub-city
// (the household's subCityName, or the sub-city Fibre fixed in its strata) and
// neighbourhood (its neighbourhoodName). A neighbourhood named as its own
// sub-city is not a neighbourhood (households authored before Dec 28) and is
// skipped; draw the lab again to name it.
export function neighbourhoodsOf(candidates) {
  const found = new Map();
  for (const candidate of candidates) {
    const home = candidate?.household?.home ?? {};
    const neighbourhood = home.neighbourhoodName?.trim();
    const subCity = (home.subCityName ?? candidate?.household?.strata?.subCity ?? "").trim() || null;
    const city = resolveLocalityGeography(candidate?.civil?.birthPlace ?? "");
    if (!neighbourhood || city === null) continue;
    if (neighbourhood.toLowerCase() === subCity?.toLowerCase() || neighbourhood.toLowerCase() === city.city.toLowerCase()) continue;
    const key = `${city.place}|${subCity?.toLowerCase() ?? ""}|${neighbourhood.toLowerCase()}`;
    if (!found.has(key)) found.set(key, { neighbourhood, subCity, locality: city.city, country: city.country, countryCode: city.countryCode, residentsSay: [] });
    const said = home.neighbourhood?.trim();
    if (said && found.get(key).residentsSay.length < 4 && !found.get(key).residentsSay.includes(said)) found.get(key).residentsSay.push(said);
  }
  return [...found.values()];
}

// The city's venues the World already holds (data/world/places/*.json), by
// name and street, so a neighbourhood's authoring does not repeat them.
export async function cityVenuesOf(root, { locality, countryCode }) {
  const dir = join(root, "data/world/places");
  const files = (await readdir(dir, { withFileTypes: true })).filter((entry) => entry.isFile() && /(?<!\.discovery)\.json$/u.test(entry.name));
  const venues = [];
  for (const entry of files) {
    const record = JSON.parse(await readFile(join(dir, entry.name), "utf8"));
    if (record.locality === locality && record.countryCode === countryCode) venues.push(`${record.displayName} (${record.streetAddress ?? locality})`);
  }
  return venues;
}

// One neighbourhood's common places, authored and checked (no file written).
export async function authorNeighbourhoodPlaces({ neighbourhood, subCity = null, locality, country, cityVenues = [], residentsSay = [], adapter }) {
  const result = await adapter.invoke({ systemPrompt: SYSTEM_PROMPT, input: { neighbourhood, subCity, city: locality, country, residentsSay, cityVenues },
    responseSchema: PLACES_SCHEMA, promptRef: "world.neighbourhood-places@3", latency: "minutes",
    clientRequestId: `neighbourhood-places_${slug(`${country}-${locality}-${subCity ?? ""}-${neighbourhood}`).slice(0, 80)}` });
  return checkedPlaces(result.output, { neighbourhood });
}

async function main(argv) {
  const arg = (name, fallback = null) => { const i = argv.indexOf(name); return i < 0 ? fallback : argv[i + 1]; };
  const lab = arg("--lab");
  if (!lab) throw new Error("usage: author-neighbourhood-places --lab <genesis-lab dir> [--model provider:model] [--force]");
  const raw = JSON.parse(await readFile(join(resolve(lab), "candidates.json"), "utf8"));
  const neighbourhoods = neighbourhoodsOf(Array.isArray(raw) ? raw : raw.candidates ?? []);
  if (neighbourhoods.length === 0) throw new Error("no neighbourhoods below their sub-city with a known city in that lab (a lab drawn before Dec 28 names sub-cities; draw again)");
  const root = resolve(new URL("../..", import.meta.url).pathname);
  const manifest = await loadDeploymentManifest(join(root, "infra/deployments/environments/cloudflare.yaml"));
  const base = resolveServiceDeployment(manifest, "world-kernel").integrations.encounter;
  const spec = parseModelSpec(arg("--model") ?? `${base.provider}:${base.config.model}`);
  const { deferredServiceTier: _deferred, ...config } = spec.provider === base.provider ? base.config : {};
  const adapter = selectReasoningIntegration(reasoningIntegrationFor(spec.provider, spec.model, { ...config, maxOutputTokens: 12000, ...spec.settings }),
    { environment: process.env });
  for (const at of neighbourhoods) {
    const dir = join(root, "data/world/places", slug(at.locality), ...(at.subCity === null ? [] : [slug(at.subCity)]));
    const file = join(dir, `${slug(at.neighbourhood)}.json`);
    if (existsSync(file) && !argv.includes("--force")) { console.log(`kept     ${file.replace(`${root}/`, "")} (exists; --force to author again)`); continue; }
    const places = await authorNeighbourhoodPlaces({ ...at, cityVenues: await cityVenuesOf(root, at), adapter });
    await mkdir(dir, { recursive: true });
    const { residentsSay: _said, ...area } = at;
    const record = { schema: SCHEMA, ...area, mapPrecision: "neighbourhood",
      evidence: `authored by ${spec.provider}:${spec.model} on ${new Date().toISOString().slice(0, 10)}; descriptive names unless properName; review and correct freely`, places };
    await writeFile(file, `${JSON.stringify(record, null, 2)}\n`);
    console.log(`authored ${file.replace(`${root}/`, "")}: ${places.map((place) => place.displayName).join("; ")}`);
  }
}

if (process.argv[1] && import.meta.url === new URL(`file://${resolve(process.argv[1])}`).href) {
  main(process.argv.slice(2)).catch((error) => { console.error(error.message); process.exitCode = 1; });
}
