// Role in Fibre: a neighbourhood's regulars, the people who are always at its
// common places (the woman who keeps the coffee room, the kiosk keeper, the
// men at the minibus stop), authored once per neighbourhood as data a person
// can read and correct, beside its places file (life-around design, P1b;
// world-people design: a World person is a small record, not a mind). Nothing
// about who they are or when they are there is in code: the World authors
// them, as data; World holds only where they are (Gemini's loader admits the
// file into world_people, checking every window against its place's hours).
//
//   node --env-file-if-exists=.env tools/world/author-neighbourhood-people.mjs [--lab <genesis-lab dir>] [--model provider:model] [--force]
//
// --lab gives the authoring how the households living there describe their
// neighbourhood (as the places were authored).
//
// For each data/world/places/<city>/[<sub-city>/]<neighbourhood>.json writes
// <neighbourhood>.people.json beside it (schema fibre.neighbourhood-people.v1).
// An existing file is kept unless --force. Invented ordinary people, never
// real private persons.
import { existsSync } from "node:fs";
import { readFile, readdir, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { loadDeploymentManifest, resolveServiceDeployment } from "../deployment/deployment-manifest.mjs";
import { reasoningIntegrationFor, selectReasoningIntegration } from "#infra/deployments/routing/integration-selection.mjs";
import { parseModelSpec } from "#infra/deployments/routing/model-certifications.mjs";
import { IDENTITY_CONCERNS } from "#services/world-kernel/src/identity-provenance-domain.mjs";
import { windowsWithinOpeningHours } from "#services/world-kernel/src/world-people-store.mjs";
import { neighbourhoodsOf } from "./author-neighbourhood-places.mjs";

export const SCHEMA = "fibre.neighbourhood-people.v1";
const PLACES_SCHEMA_ID = "fibre.neighbourhood-places.v1";
const CLOCK = { type: "string", pattern: "^([01]\\d|2[0-3]):[0-5]\\d$" };
const WINDOW = { type: "object", additionalProperties: false, required: ["days", "from", "to"],
  properties: { days: { type: "array", minItems: 1, maxItems: 7, items: { type: "integer", minimum: 0, maximum: 6 } }, from: CLOCK, to: CLOCK } };
export const PEOPLE_SCHEMA = Object.freeze({
  type: "object", additionalProperties: false, required: ["people"],
  properties: { people: { type: "array", minItems: 2, maxItems: 14, items: {
    type: "object", additionalProperties: false,
    required: ["placeDisplayName", "displayName", "role", "manner", "occupation", "birthYear", "presenceWindows", "holds"],
    properties: {
      placeDisplayName: { type: "string", minLength: 3, maxLength: 80 },
      displayName: { type: "string", minLength: 2, maxLength: 60 },
      role: { type: "string", minLength: 3, maxLength: 60 },
      manner: { type: "string", minLength: 10, maxLength: 160 },
      occupation: { type: "string", minLength: 2, maxLength: 120 },
      birthYear: { type: "integer", minimum: 1930, maximum: 2012 },
      presenceWindows: { type: "array", minItems: 1, maxItems: 7, items: WINDOW },
      holds: { type: "array", maxItems: 2, items: { type: "object", additionalProperties: false, required: ["claim", "concerns"],
        properties: { claim: { type: "string", minLength: 10, maxLength: 240 },
          concerns: { type: "array", minItems: 1, maxItems: 2, items: { type: "string", enum: [...IDENTITY_CONCERNS] } } } } },
    } } } },
});

export const SYSTEM_PROMPT = `You are Fibre's World. Name the regulars of one neighbourhood of a real city: the people who are at its common places day after day, whom anyone who lives there comes to know by sight and then by name.
places are the neighbourhood's common places with their hours; residentsSay is how households living there describe it. For the places that have them, give the one to three people who keep or work them or are always there, as this city's people really are: not every place has regulars, and not every regular works there.
Invent ordinary people with names that fit this city, its faiths and its languages; never a real private person, and never a famous one. Every name is new: no given name and family name together that is in avoidNames, and no two of them sharing a full name.
placeDisplayName: exactly one of the places' displayName.
role: what they are at that place, in a few words, as a neighbour would say it.
manner: how they are with people there, in one plain sentence a neighbour could say of them; people differ, and not everyone is pleasant.
occupation and birthYear: their own.
presenceWindows: when they are there, inside that place's openingHours, days 0 (Sunday) to 6, local 24-hour HH:MM; a regular is not there every hour it is open.
holds: zero to two things they hold true about ordinary life, as they would say them, each with what it concerns; people disagree, so do not make them all agree with each other or with anyone.
Return JSON matching the supplied schema.`;

// The authored regulars, checked as World will admit them; throws on any defect.
export function checkedPeople(output, { places, avoidNames = [] }) {
  const avoided = new Set([...avoidNames].map((name) => name.trim().toLowerCase()));
  const byName = new Map(places.map((place) => [place.displayName.trim().toLowerCase(), place]));
  const seen = new Set();
  return output.people.map((person, i) => {
    const place = byName.get(person.placeDisplayName.trim().toLowerCase());
    if (place === undefined) throw new TypeError(`people[${i}] is at ${person.placeDisplayName}, not one of the neighbourhood's places`);
    const key = person.displayName.trim().toLowerCase();
    if (seen.has(key)) throw new TypeError(`people[${i}] repeats ${person.displayName}`);
    if (avoided.has(key)) {
      throw new TypeError(`people[${i}] ${person.displayName} is already someone else in Fibre`);
    }
    seen.add(key);
    if (!windowsWithinOpeningHours(person.presenceWindows, place.openingHours)) {
      throw new TypeError(`people[${i}] ${person.displayName} is at ${place.displayName} outside its hours`);
    }
    return { placeDisplayName: place.displayName, displayName: person.displayName.trim(), role: person.role.trim(), manner: person.manner.trim(),
      occupation: person.occupation.trim(), birthYear: person.birthYear, presenceWindows: person.presenceWindows,
      holds: person.holds.map((hold) => ({ claim: hold.claim.trim(), concerns: hold.concerns })) };
  });
}

// Every neighbourhood places file under data/world/places/<city>/..., with the
// path its people file takes beside it.
export async function neighbourhoodPlacesFiles(root) {
  const found = [];
  const walk = async (dir) => {
    for (const entry of await readdir(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) await walk(path);
      else if (entry.isFile() && entry.name.endsWith(".json") && !entry.name.endsWith(".people.json")) {
        const record = JSON.parse(await readFile(path, "utf8"));
        if (record.schema === PLACES_SCHEMA_ID) found.push({ file: path, peopleFile: path.replace(/\.json$/u, ".people.json"), record });
      }
    }
  };
  const base = join(root, "data/world/places");
  for (const entry of await readdir(base, { withFileTypes: true })) if (entry.isDirectory()) await walk(join(base, entry.name));
  return found;
}

// One neighbourhood's regulars, authored and checked (no file written).
// A defect found in checking is told back once, as a person would be told what
// was wrong with what they wrote; a second defect leaves the neighbourhood
// without regulars for now (the caller says so and goes on).
export async function authorNeighbourhoodPeople({ record, residentsSay = [], avoidNames = [], adapter }) {
  const places = record.places.map((place) => ({ displayName: place.displayName, kind: place.kind, description: place.description,
    openingHours: place.openingHours }));
  const ask = async (defect) => {
    const result = await adapter.invoke({ systemPrompt: SYSTEM_PROMPT,
      input: { neighbourhood: record.neighbourhood, subCity: record.subCity ?? null, city: record.locality, country: record.country, residentsSay, places,
        avoidNames: [...avoidNames], ...(defect === null ? {} : { previousAttemptRejected: defect }) },
      responseSchema: PEOPLE_SCHEMA, promptRef: "world.place-people@2", latency: "minutes",
      clientRequestId: `neighbourhood-people_${[record.countryCode, record.locality, record.subCity ?? "", record.neighbourhood, defect === null ? "" : "again"].join("-")
        .toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "-").slice(0, 90)}` });
    return checkedPeople(result.output, { places: record.places, avoidNames });
  };
  try { return await ask(null); } catch (error) { return ask(error.message); }
}

async function main(argv) {
  const arg = (name, fallback = null) => { const i = argv.indexOf(name); return i < 0 ? fallback : argv[i + 1]; };
  const root = resolve(new URL("../..", import.meta.url).pathname);
  const manifest = await loadDeploymentManifest(join(root, "infra/deployments/environments/cloudflare.yaml"));
  const base = resolveServiceDeployment(manifest, "world-kernel").integrations.encounter;
  const spec = parseModelSpec(arg("--model") ?? `${base.provider}:${base.config.model}`);
  const { deferredServiceTier: _deferred, ...config } = spec.provider === base.provider ? base.config : {};
  const adapter = selectReasoningIntegration(reasoningIntegrationFor(spec.provider, spec.model, { ...config, maxOutputTokens: 12000, ...spec.settings }),
    { environment: process.env });
  const lab = arg("--lab");
  const raw = lab === null ? [] : JSON.parse(await readFile(join(resolve(lab), "candidates.json"), "utf8"));
  const said = new Map(neighbourhoodsOf(Array.isArray(raw) ? raw : raw.candidates ?? [])
    .map((at) => [[at.locality, at.subCity ?? "", at.neighbourhood].join("|").toLowerCase(), at.residentsSay]));
  // Names already someone in Fibre: the lab's Threads and their households,
  // and every regular already authored, so no one is two people.
  const avoidNames = new Set();
  for (const candidate of Array.isArray(raw) ? raw : raw.candidates ?? []) {
    for (const name of [candidate.civil?.name, ...(candidate.household?.members ?? []).map((member) => member.name)]) {
      if (typeof name === "string" && name.trim() !== "") avoidNames.add(name.trim());
    }
  }
  const files = await neighbourhoodPlacesFiles(root);
  for (const { peopleFile } of files) {
    if (existsSync(peopleFile) && !argv.includes("--force")) {
      for (const person of JSON.parse(await readFile(peopleFile, "utf8")).people ?? []) avoidNames.add(person.displayName);
    }
  }
  for (const { peopleFile, record } of files) {
    if (existsSync(peopleFile) && !argv.includes("--force")) { console.log(`kept     ${peopleFile.replace(`${root}/`, "")} (exists; --force to author again)`); continue; }
    const residentsSay = said.get([record.locality, record.subCity ?? "", record.neighbourhood].join("|").toLowerCase()) ?? [];
    let people;
    try { people = await authorNeighbourhoodPeople({ record, residentsSay, avoidNames, adapter }); }
    catch (error) { console.log(`skipped  ${peopleFile.replace(`${root}/`, "")}: ${error.message}`); continue; }
    for (const person of people) avoidNames.add(person.displayName);
    const out = { schema: SCHEMA, neighbourhood: record.neighbourhood, subCity: record.subCity ?? null, locality: record.locality,
      country: record.country, countryCode: record.countryCode,
      evidence: `authored by ${spec.provider}:${spec.model} on ${new Date().toISOString().slice(0, 10)}; invented ordinary people; review and correct freely`,
      people };
    await writeFile(peopleFile, `${JSON.stringify(out, null, 2)}\n`);
    console.log(`authored ${peopleFile.replace(`${root}/`, "")}: ${people.map((p) => `${p.displayName} (${p.role}, ${p.placeDisplayName})`).join("; ")}`);
  }
}

if (process.argv[1] && import.meta.url === new URL(`file://${resolve(process.argv[1])}`).href) {
  main(process.argv.slice(2)).catch((error) => { console.error(error.message); process.exitCode = 1; });
}
