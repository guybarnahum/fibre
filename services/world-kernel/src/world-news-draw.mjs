// Role in Fibre: which piece of news reaches a Thread next (W1 delivery,
// life-around design): its city's talk, its country's, or the wider world's
// (Gemini's open-licence Global Voices items), offered the same ways city
// news already is (at a place, through the people there; at home, through
// the household). Which kind comes is drawn as city news draws its subject:
// the kind this Thread has heard least in the last two weeks, so nothing in
// code says how much of each a life should hear. Real items keep their
// attribution and link through hearing and telling.
const LOOK_BACK_HOURS = 14 * 24;
const HEARD_READ = 12;
const OFFERED = 6;

// The next unheard item for this Thread here and now, or null.
export function nextNewsFor({ experienceStore, threadId, locality, countryCode = null, at }) {
  if (typeof experienceStore?.listUnheardCityNews !== "function" || !locality) return null;
  if (!countryCode) return experienceStore.listUnheardCityNews(threadId, locality, { at, limit: 1 })?.[0] ?? null;
  const offered = experienceStore.listUnheardCityNews(threadId, locality,
    { at, limit: OFFERED, countryCode, scopes: ["city", "country", "world"] }) ?? [];
  if (offered.length === 0) return null;
  const heard = experienceStore.listHeardCityNews?.(threadId, { at, windowHours: LOOK_BACK_HOURS, limit: HEARD_READ }) ?? [];
  const heardOf = (scope) => heard.filter((item) => (item.scope ?? "city") === scope).length;
  // Least heard kind first; within a kind the newest (the store's order).
  return [...offered].sort((a, b) => heardOf(a.scope ?? "city") - heardOf(b.scope ?? "city"))[0];
}

// What a happening hears of the item (heardAroundHere), and what is kept
// when it is heard: scope, and for real items their attribution and link.
export function newsAsHeard(item) {
  return Object.freeze({
    headline: item.headline, summary: item.summary, scope: item.scope ?? "city",
    ...(item.isReal ? { real: true, source: item.sourceRef, ...(item.attribution ? { attribution: item.attribution } : {}) } : {}),
  });
}
export function heardProvenance(item) {
  return Object.freeze({ scope: item.scope ?? "city", isReal: item.isReal === true,
    attribution: item.attribution ?? null, license: item.license ?? null, url: item.url ?? null });
}
