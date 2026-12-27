// Role in Fibre: what a city talks about today (city news, Slice N2, Dec 27).
// Once a local day per city, the first time someone settles somewhere in it,
// Fibre draws what the day's talk is about (one of the life concerns the city
// has heard least of lately, and a place of the city or the city at large) and
// one World call realizes it as ordinary civic news people would talk about and
// differ on. Fibre draws, the model realizes (open-world plan): the model never
// picks the subject, so the city does not hear of power cuts and teff every day.
// Published through N1's store (world_city_news); delivery, hearing and the
// Body bridge are N1's (city-news-spread.mjs, world-environment-opportunity.mjs).
import { createHash } from "node:crypto";
import { HAPPENINGS } from "#core/src/happening.mjs";
import { canonicalJson } from "./persistence-common.mjs";
import { promptRequest } from "./cognition-prompts.mjs";
import { IDENTITY_CONCERNS } from "./identity-provenance-domain.mjs";

const HOUR = 3_600_000, DAY = 24 * HOUR;
// What a piece of news may say happened to people, for the Body's their-shoes
// path: the happening words that are felt for others.
const FELT_FOR_OTHERS = Object.freeze(Object.keys(HAPPENINGS).filter((word) => HAPPENINGS[word].other !== null && !HAPPENINGS[word].proposed));
const ITEM = Object.freeze({
  type: "object", additionalProperties: false,
  required: ["headline", "summary", "concerns", "subjectName", "happened", "shelfHours"],
  properties: {
    headline: { type: "string", minLength: 1, maxLength: 140 },
    summary: { type: "string", minLength: 1, maxLength: 400 },
    concerns: { type: "array", minItems: 1, maxItems: 2, items: { type: "string", enum: [...IDENTITY_CONCERNS] } },
    subjectName: { anyOf: [{ type: "string", minLength: 1, maxLength: 120 }, { type: "null" }] },
    happened: { anyOf: [{ type: "string", enum: FELT_FOR_OTHERS }, { type: "null" }] },
    shelfHours: { type: "integer", minimum: 24, maximum: 72 },
  },
});
export const CITY_NEWS_SCHEMA = Object.freeze({
  type: "object", additionalProperties: false, required: ["items"],
  properties: { items: { type: "array", minItems: 1, maxItems: 2, items: ITEM } },
});

const unit = (text) => parseInt(createHash("sha256").update(text).digest("hex").slice(0, 12), 16) / 2 ** 48;
const localDateOf = (at, timeZone) => new Intl.DateTimeFormat("en-CA", { timeZone: timeZone ?? "UTC", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(at));
const weekdayOf = (at, timeZone) => new Intl.DateTimeFormat("en-GB", { timeZone: timeZone ?? "UTC", weekday: "long" }).format(new Date(at));

// What the day's talk is about: the concern the city has heard least of in the
// last two weeks (by chance among the least), and where (a place of the city,
// or the city at large), by a seed of the city and the day. Deterministic.
export function drawCityNewsSubject({ locality, localDate, recent = [], places = [] }) {
  const heard = new Map(IDENTITY_CONCERNS.map((concern) => [concern, 0]));
  for (const item of recent) for (const concern of item.concerns ?? []) if (heard.has(concern)) heard.set(concern, heard.get(concern) + 1);
  const weights = IDENTITY_CONCERNS.map((concern) => 1 / (1 + heard.get(concern)) ** 2);
  const pick = (list, weightOf, salt) => {
    const total = list.reduce((sum, item, index) => sum + weightOf(item, index), 0);
    let left = unit(`${locality}|${localDate}|${salt}`) * total;
    for (let index = 0; index < list.length; index += 1) { left -= weightOf(list[index], index); if (left < 0) return list[index]; }
    return list.at(-1);
  };
  const concern = pick(IDENTITY_CONCERNS, (_, index) => weights[index], "concern");
  const where = pick([null, ...places], () => 1, "place");
  return Object.freeze({ concern, place: where === null ? null : Object.freeze({ name: where.displayName, ...(where.description ? { description: where.description } : {}) }) });
}

// The day's news for a city, authored at most once a local day. In one process
// a city's authoring runs once even when many arrive at once.
const authoring = new Map();
export async function ensureCityNews({ experienceStore, locality, countryCode = null, timeZone = null, at, places = [], modelAdapter }) {
  if (!locality || typeof experienceStore?.publishCityNews !== "function" || typeof modelAdapter?.invoke !== "function") return [];
  const localDate = localDateOf(at, timeZone);
  const key = `${countryCode}/${locality}|${localDate}`;
  if (!authoring.has(key)) {
    authoring.set(key, author({ experienceStore, locality, timeZone, at, places, modelAdapter, localDate })
      .finally(() => { if (authoring.size > 64) authoring.delete(authoring.keys().next().value); }));
  }
  return authoring.get(key);
}

async function author({ experienceStore, locality, timeZone, at, places, modelAdapter, localDate }) {
  const recent = experienceStore.listRecentCityNews(locality, { since: new Date(Date.parse(at) - 14 * DAY).toISOString(), until: at, limit: 30 });
  if (recent.some((item) => item.sourceKind === "world_bulletin" && localDateOf(item.publishedAt, timeZone) === localDate)) return [];
  const subject = drawCityNewsSubject({ locality, localDate, recent, places });
  const input = {
    city: locality, localDate, weekday: weekdayOf(at, timeZone),
    about: { concern: subject.concern, ...(subject.place === null ? { where: "the city at large" } : { where: subject.place }) },
    reportedLately: recent.slice(0, 14).map((item) => item.headline),
  };
  const result = await modelAdapter.invoke({
    ...promptRequest("world.city-news"), input, responseSchema: CITY_NEWS_SCHEMA,
    clientRequestId: `world-city-news_${createHash("sha256").update(canonicalJson(input)).digest("hex").slice(0, 32)}`,
  });
  const published = [];
  for (const item of result.output?.items ?? []) {
    const subjectName = item.happened ? item.subjectName : null;
    published.push(experienceStore.publishCityNews({
      locality, publishedAt: at, expiresAt: new Date(Date.parse(at) + item.shelfHours * HOUR).toISOString(),
      headline: item.headline, summary: item.summary, concerns: item.concerns, sourceKind: "world_bulletin",
      sourceRef: `world.city-news:${localDate}`, subjectName, happened: subjectName === null ? null : item.happened,
    }));
  }
  return published;
}
