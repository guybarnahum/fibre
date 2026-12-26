// Role in Fibre: how long journeys take in a lab's city, from Google Maps
// Routes (open-world plan, slice O6), before World relies on it. Times each
// home neighbourhood of a genesis lab to the city's public venues and to the
// other home neighbourhoods, on foot, by road and by transit, and shows where
// Google placed each neighbourhood. Prints places and minutes only (no
// Thread names); keeps the full answers under .fibre/journey-probe/.
//
//   node --env-file-if-exists=.env tools/world/journey-probe.mjs --lab <genesis-lab dir> [--venues 6] [--ways foot,road,transit]
//
// Calls: (neighbourhoods × (venues + neighbourhoods − 1)) × ways; Google's
// free monthly allowance is 10,000.
import { DatabaseSync } from "node:sqlite";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { ROUTE_WAYS, journeyBetween } from "#integrations/geography/google-routes.mjs";

export function homesOf(candidates) {
  const homes = new Map();
  for (const candidate of candidates) {
    const hood = candidate?.household?.home?.neighbourhoodName?.trim();
    const city = candidate?.civil?.birthPlace?.trim();
    if (hood && city) homes.set(`${hood}|${city}`, { name: hood, city, address: `${hood}, ${city}` });
  }
  return [...homes.values()];
}

export function venuesOf(records, city, limit) {
  return records.filter((venue) => city.startsWith(venue.locality) && Number.isFinite(venue.lat) && Number.isFinite(venue.long))
    .slice(0, limit).map((venue) => ({ name: venue.displayName, lat: venue.lat, long: venue.long }));
}

const minutes = (journey) => (journey === null ? "–" : String(Math.round(journey.ms / 60_000)));

async function main(argv) {
  const arg = (name, fallback = null) => { const i = argv.indexOf(name); return i < 0 ? fallback : argv[i + 1]; };
  const lab = arg("--lab");
  if (!lab) throw new Error("usage: journey-probe --lab <genesis-lab dir> [--venues 6] [--ways foot,road,transit]");
  const apiKey = process.env.GOOGLE_MAPS_ROUTES_API_KEY;
  if (!apiKey) throw new Error("GOOGLE_MAPS_ROUTES_API_KEY is not set in .env");
  const ways = arg("--ways", "foot,road,transit").split(",").filter((way) => way in ROUTE_WAYS);
  const raw = JSON.parse(await readFile(join(resolve(lab), "candidates.json"), "utf8"));
  const homes = homesOf(Array.isArray(raw) ? raw : raw.candidates ?? []);
  if (homes.length === 0) throw new Error("no home neighbourhoods in that lab");
  const db = new DatabaseSync(join(resolve(lab), "world-genesis-lab-copy.sqlite"), { readOnly: true });
  const records = db.prepare("SELECT record_json FROM world_public_places").all().map((row) => JSON.parse(row.record_json));
  db.close();
  const venues = venuesOf(records, homes[0].city, Number(arg("--venues", 6)));
  const pairs = homes.flatMap((home) => [...venues.map((to) => ({ from: home, to })),
    ...homes.filter((other) => other !== home).map((to) => ({ from: home, to: { name: to.name, address: to.address } }))]);
  console.log(`${homes.length} neighbourhoods × (${venues.length} venues + ${homes.length - 1} neighbourhoods) × ${ways.join(", ")} = ${pairs.length * ways.length} calls`);
  const placed = new Map(), rows = [];
  for (const pair of pairs) {
    const row = { from: pair.from.name, to: pair.to.name };
    for (const way of ways) {
      try {
        row[way] = await journeyBetween({ from: pair.from, to: pair.to, way, apiKey });
        if (row[way]?.from && !placed.has(pair.from.name)) placed.set(pair.from.name, row[way].from);
      } catch (error) { row[way] = { error: error.message }; }
    }
    rows.push(row);
  }
  console.log("\n# Where Google placed each home neighbourhood\n\n| Neighbourhood | lat | long |\n|---|---:|---:|");
  for (const home of homes) { const at = placed.get(home.name); console.log(`| ${home.name} | ${at?.lat?.toFixed(5) ?? "–"} | ${at?.long?.toFixed(5) ?? "–"} |`); }
  console.log(`\n# Minutes door to door\n\n| From | To | ${ways.join(" | ")} |\n|---|---|${ways.map(() => "---:").join("|")}|`);
  for (const row of rows) console.log(`| ${row.from} | ${row.to} | ${ways.map((way) => (row[way]?.error ? "error" : minutes(row[way] ?? null))).join(" | ")} |`);
  const errors = rows.flatMap((row) => ways.map((way) => row[way]?.error).filter(Boolean));
  if (errors.length > 0) console.log(`\n${errors.length} errors, first: ${errors[0]}`);
  const none = Object.fromEntries(ways.map((way) => [way, rows.filter((row) => row[way] === null).length]));
  console.log(`\nno route: ${ways.map((way) => `${way} ${none[way]}/${rows.length}`).join(" · ")}`);
  const out = join(resolve(new URL("../..", import.meta.url).pathname), ".fibre/journey-probe");
  await mkdir(out, { recursive: true });
  const file = join(out, `journeys-${new Date().toISOString().replace(/[:.]/gu, "-")}.json`);
  await writeFile(file, JSON.stringify({ lab, ways, homes, venues, rows }, null, 1));
  console.log(`answers: ${file}`);
}

if (process.argv[1] && import.meta.url === new URL(`file://${resolve(process.argv[1])}`).href) {
  main(process.argv.slice(2)).catch((error) => { console.error(error.message); process.exitCode = 1; });
}
