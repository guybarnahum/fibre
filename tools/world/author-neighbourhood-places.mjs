// Role in Fibre: a neighbourhood's common places, the ones everyone who lives
// there knows and uses (its market, its churches and mosque, a café, a youth
// centre, a minibus stop), authored once per neighbourhood and kept beside
// Fibre as data a person can read and correct (life-around design, N0).
// World admits them as shared public places under the shared neighbourhood,
// so neighbours can be co-present in them (Gemini's loader and admission).
//
//   node --env-file-if-exists=.env tools/world/author-neighbourhood-places.mjs \
//     --city "Addis Ababa" --country Ethiopia --country-code ET --time-zone Africa/Addis_Ababa \
//     --neighbourhoods "Kirkos,Lideta,Yeka,Gulele,Akaki Kality" [--model provider:model] [--force]
//
// Writes data/world/places/<city>/<neighbourhood>.json (schema
// fibre.neighbourhood-places.v1). An existing file is kept unless --force.
// Descriptive names, never invented proper names: "the Kirkos market", "the
// neighbourhood's Orthodox church"; a proper name only for a real place the
// model is certain of, with its evidence when it has one.
import { existsSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { loadDeploymentManifest, resolveServiceDeployment } from "../deployment/deployment-manifest.mjs";
import { reasoningIntegrationFor, selectReasoningIntegration } from "#infra/deployments/routing/integration-selection.mjs";
import { parseModelSpec } from "#infra/deployments/routing/model-certifications.mjs";
import { normalizeVenueSchedule } from "#services/world-kernel/src/venue-schedule.mjs";

export const SCHEMA = "fibre.neighbourhood-places.v1";
const WINDOW = { type: "object", additionalProperties: false, required: ["days", "from", "to"],
  properties: { days: { type: "array", minItems: 1, maxItems: 7, items: { type: "integer", minimum: 0, maximum: 6 } },
    from: { type: "string", pattern: "^([01]\\d|2[0-3]):[0-5]\\d$" }, to: { type: "string", pattern: "^([01]\\d|2[0-3]):[0-5]\\d$" } } };
export const PLACES_SCHEMA = Object.freeze({
  type: "object", additionalProperties: false, required: ["places"],
  properties: { places: { type: "array", minItems: 4, maxItems: 10, items: {
    type: "object", additionalProperties: false,
    required: ["displayName", "kind", "description", "affordances", "openingHours", "programs", "properName", "evidenceRef"],
    properties: {
      displayName: { type: "string", minLength: 3, maxLength: 80 },
      kind: { type: "string", minLength: 3, maxLength: 40 },
      description: { type: "string", minLength: 20, maxLength: 300 },
      affordances: { type: "array", minItems: 2, maxItems: 6, items: { type: "string", minLength: 2, maxLength: 40 } },
      openingHours: { type: "array", minItems: 1, maxItems: 7, items: WINDOW },
      programs: { type: "array", maxItems: 4, items: { ...WINDOW, required: ["what", "days", "from", "to"],
        properties: { what: { type: "string", minLength: 3, maxLength: 120 }, ...WINDOW.properties } } },
      properName: { type: "boolean" },
      evidenceRef: { anyOf: [{ type: "string", pattern: "^https://\\S+$" }, { type: "null" }] },
    } } } },
});

export const SYSTEM_PROMPT = `You are Fibre's World. Name the common places of one neighbourhood of a real city: the places everyone who lives there knows and uses in ordinary life, where neighbours run into each other.
Give four to ten: its market or shops, its places of worship as its people actually have them, a café or coffee house or two, a place the young gather, a minibus or bus stop, a clinic or a school if people pass there daily, whatever this neighbourhood really has. Not tourist sites, not places in other neighbourhoods, and not anyone's home.
displayName: as residents would say it, descriptive unless you are certain of the real proper name: "the Kirkos market", "the neighbourhood's Orthodox church", "a coffee house on the main road", "the mosque near the market". Never invent a proper name. properName: true only when the displayName is a real place's real name you are certain of; then evidenceRef is an https link that attests it when you know one, otherwise null.
kind: one or two words (market, church, mosque, café, youth centre, minibus stop, clinic).
description: one or two sentences of what it is like and who is there, concretely.
affordances: what people do there, a few short phrases.
openingHours: its local hours as it really runs, days 0 (Sunday) to 6, 24-hour HH:MM.
programs: what happens there at set times, at their real hours, when it has any: liturgy, Friday prayer, market days, a football screening, a coffee ceremony, choir practice. Empty when none.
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
    const schedule = normalizeVenueSchedule({ openingHours: place.openingHours, ...(place.programs.length > 0 ? { programs: place.programs } : {}) });
    return { displayName: place.displayName.trim(), kind: place.kind.trim(), neighbourhood, description: place.description.trim(),
      affordances: place.affordances.map((item) => item.trim()), ...schedule, properName: place.properName, evidenceRef: place.evidenceRef };
  });
}

function args(argv) {
  const arg = (name, fallback = null) => { const i = argv.indexOf(name); return i < 0 ? fallback : argv[i + 1]; };
  const o = { city: arg("--city"), country: arg("--country"), countryCode: arg("--country-code"), timeZone: arg("--time-zone"),
    neighbourhoods: String(arg("--neighbourhoods", "")).split(",").map((name) => name.trim()).filter(Boolean),
    model: arg("--model"), force: argv.includes("--force") };
  if (!o.city || !o.country || !/^[A-Z]{2}$/u.test(o.countryCode ?? "") || !o.timeZone || o.neighbourhoods.length === 0) {
    throw new Error("usage: author-neighbourhood-places --city <city> --country <country> --country-code XX --time-zone <IANA> --neighbourhoods \"A,B\" [--model provider:model] [--force]");
  }
  return o;
}

async function main(argv) {
  const o = args(argv);
  const root = resolve(new URL("../..", import.meta.url).pathname);
  const manifest = await loadDeploymentManifest(join(root, "infra/deployments/environments/cloudflare.yaml"));
  const base = resolveServiceDeployment(manifest, "world-kernel").integrations.encounter;
  const spec = parseModelSpec(o.model ?? `${base.provider}:${base.config.model}`);
  const { deferredServiceTier: _deferred, ...config } = spec.provider === base.provider ? base.config : {};
  const adapter = selectReasoningIntegration(reasoningIntegrationFor(spec.provider, spec.model, { ...config, maxOutputTokens: 12000, ...spec.settings }),
    { environment: process.env });
  const dir = join(root, "data/world/places", slug(o.city));
  await mkdir(dir, { recursive: true });
  for (const neighbourhood of o.neighbourhoods) {
    const file = join(dir, `${slug(neighbourhood)}.json`);
    if (existsSync(file) && !o.force) { console.log(`kept     ${file.replace(`${root}/`, "")} (exists; --force to author again)`); continue; }
    const input = { neighbourhood, city: o.city, country: o.country };
    const result = await adapter.invoke({ systemPrompt: SYSTEM_PROMPT, input, responseSchema: PLACES_SCHEMA, promptRef: "world.neighbourhood-places@1",
      clientRequestId: `neighbourhood-places_${slug(`${o.countryCode}-${o.city}-${neighbourhood}`).slice(0, 80)}`, latency: "minutes" });
    const places = checkedPlaces(result.output, { neighbourhood });
    const record = { schema: SCHEMA, neighbourhood, locality: o.city, country: o.country, countryCode: o.countryCode, timeZone: o.timeZone,
      mapPrecision: "neighbourhood", evidence: `authored by ${spec.label ?? `${spec.provider}:${spec.model}`} on ${new Date().toISOString().slice(0, 10)}; descriptive names unless properName; review and correct freely`,
      places };
    await writeFile(file, `${JSON.stringify(record, null, 2)}\n`);
    console.log(`authored ${file.replace(`${root}/`, "")}: ${places.map((place) => place.displayName).join("; ")}`);
  }
}

if (process.argv[1] && import.meta.url === new URL(`file://${resolve(process.argv[1])}`).href) {
  main(process.argv.slice(2)).catch((error) => { console.error(error.message); process.exitCode = 1; });
}
