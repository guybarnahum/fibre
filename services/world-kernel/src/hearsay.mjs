// Role in Fibre: The hearsay producer (gossip as true to life). When a
// Thread's own words, spoken or written, name someone it knows who is not
// there, World records that it told its listeners something of that person,
// with the words and where it had it from (claude/gossip-dry-run.md).
//
// Recording only: nothing here changes what a Thread does, and no cognition
// reads it yet. A Thread can speak only of people it knows by a name (the
// name it knows them by, as perception gives it). Named limits: a person
// spoken of without a name ("she", "my cousin") is not recorded, nor is a
// first name two known people share; witnesses who overhear are not hearers.
import { nameParts } from "./spoken-name.mjs";
import { knownPersonName } from "./world-observable-person.mjs";

// One tokenizer with spoken names, so a name found here is found there too.
const tokens = (text) => nameParts(text).map((word) => word.toLocaleLowerCase().replace(/['’]s$/u, ""));

// Which of the people this speaker knows its words name. A full name, or a
// part of it no other known person shares. Words of a single letter never count.
export function namedIn(text, people) {
  const said = tokens(text);
  if (said.length === 0) return [];
  const sentence = ` ${said.join(" ")} `;
  const parts = new Map();
  for (const person of people) {
    for (const part of new Set(tokens(person.name).filter((word) => word.length > 1))) {
      parts.set(part, [...(parts.get(part) ?? []), person.threadId]);
    }
  }
  const named = new Set();
  for (const person of people) {
    const full = tokens(person.name).join(" ");
    if (full.length > 1 && sentence.includes(` ${full} `)) { named.add(person.threadId); continue; }
    if (tokens(person.name).some((part) => part.length > 1 && parts.get(part)?.length === 1 && said.includes(part))) {
      named.add(person.threadId);
    }
  }
  return [...named];
}

// The people a speaker knows by name, apart from those taking part: those it
// has met or lives among, by the name it knows them by, and those it has only
// heard of, by the part of their name it heard.
export function peopleKnownBy({ speakerThreadId, present, at, worldReader, situatedLifeStore, experienceStore }) {
  const candidates = new Set(experienceStore?.listPeopleEncountered?.(speakerThreadId, { before: at }) ?? []);
  for (const relation of situatedLifeStore?.listCurrentLifeRelations?.(speakerThreadId) ?? []) {
    const party = relation.relatedParty;
    if (party?.partyId && (party.kind === "thread" || party.kind === undefined)) candidates.add(party.partyId);
  }
  const people = [];
  for (const threadId of candidates) {
    if (present.includes(threadId)) continue;
    const name = worldReader?.getThread?.(threadId, { required: false })?.identity?.name ?? null;
    const known = knownPersonName({ name, observerThreadId: speakerThreadId, threadId, situatedLifeStore, experienceStore, at });
    if (known) people.push({ threadId, name: known });
  }
  // Someone it has only heard of, by as much of their name as it heard.
  for (const telling of experienceStore?.listHearsayHeard?.(speakerThreadId, { until: at, limit: 100 }) ?? []) {
    const threadId = telling.aboutThreadId;
    if (present.includes(threadId) || people.some((person) => person.threadId === threadId)) continue;
    const name = worldReader?.getThread?.(threadId, { required: false })?.identity?.name ?? null;
    const heard = new Set(tokens(telling.words));
    const parts = nameParts(name).filter((part) => part.length > 1 && heard.has(part.toLocaleLowerCase()));
    if (parts.length > 0) people.push({ threadId, name: parts.join(" ") });
  }
  return people;
}

// Records each telling in these words: one per hearer and person named.
// `beats` are { tellerThreadId, text }; `hearersOf(teller)` lists who heard.
export function recordTellings({ beats, present, hearersOf, channel, sourceRef, at,
  worldReader, situatedLifeStore, experienceStore }) {
  if (typeof experienceStore?.recordHearsay !== "function") return [];
  const known = new Map();
  const recorded = [];
  for (const { tellerThreadId, text } of beats) {
    if (!tellerThreadId || typeof text !== "string" || !text.trim()) continue;
    if (!known.has(tellerThreadId)) {
      known.set(tellerThreadId, peopleKnownBy({ speakerThreadId: tellerThreadId, present, at,
        worldReader, situatedLifeStore, experienceStore }));
    }
    for (const aboutThreadId of namedIn(text, known.get(tellerThreadId))) {
      for (const hearerThreadId of hearersOf(tellerThreadId)) {
        if (hearerThreadId === tellerThreadId || hearerThreadId === aboutThreadId) continue;
        recorded.push(experienceStore.recordHearsay({ tellerThreadId, hearerThreadId, aboutThreadId, channel,
          words: text, sourceRef, at }));
      }
    }
  }
  return recorded;
}
