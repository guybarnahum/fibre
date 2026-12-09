// A sitting at a book (book-life design, Guy, Dec 6: "a book is like a
// conversation with a stranger"; ADR-0042, Dec 7 amendment). A Thread reading
// does not stop after half a page: one stay at a book covers a stretch of it,
// about as far as attention carries an ordinary reader (`sittingSpan`). What
// reaches its mind are the moments it dwells on (`passagesRead`), verbatim:
// where it began, one from the middle and where it stopped; a short work is
// read whole. Only those passages are its experience and what it can know or
// quote; the pages between are covered, never claimed as read word for word.
// How far a sitting goes will follow how the book takes the reader (ADR-0041
// amendment, slice b); until then it is the species' ordinary stretch.
import { sha256 } from "./persistence-common.mjs";

export const PAGE_BYTES = 2_000;
export const SITTING_BYTES = 25 * PAGE_BYTES;

// How far one sitting carries a reader (book life, Dec 8): as far as its
// warmth toward the book so far, made as warmth toward a person is
// (social-body.mjs): about ten pages for one that has given it nothing new,
// forty for one that keeps giving it something new, seventeen for a book it
// has not yet warmed to either way. A species figure until genes should
// shape how fast reading tires.
export const sittingBytes = (warmth) => Math.round(PAGE_BYTES * (10 + 30 * Math.max(0, Math.min(1, (warmth + 0.3) / 1.3))));
const encoder = new TextEncoder();
const bytesOf = (text) => encoder.encode(text).length;

// A passage the catalogue gives from a byte, or null where the work has none.
// Past where the reader began, a page that cannot be had is a page not reached.
async function passageAt({ catalogue, holding, kept, fromByte, maxChars, further = false }) {
  try {
    const passage = await catalogue.readPassage({ sourceId: holding.work.sourceId, textUrl: holding.work.textUrl, fromByte, maxChars, kept });
    return passage?.text ? { ...passage, startByte: passage.startByte ?? fromByte ?? 0 } : null;
  } catch (error) { if (further) return null; throw error; }
}

// A moment dwelt on in the middle of a stretch begins at a paragraph, else a
// sentence, as an eye settles; not in the middle of a word.
const PARAGRAPH = /\r?\n[ \t]*\r?\n/u;
const SENTENCE = /[.!?][”"’')\]]*\s+(?=[“"‘'(\[]?[A-Z])/u;
async function settledAt(args) {
  const first = await passageAt(args);
  if (first === null) return null;
  const half = first.text.slice(0, Math.ceil(first.text.length / 2));
  const pause = PARAGRAPH.exec(half) ?? SENTENCE.exec(half);
  if (pause === null) return first;
  const start = first.startByte + bytesOf(first.text.slice(0, pause.index + pause[0].length));
  return (await passageAt({ ...args, fromByte: start })) ?? first;
}

const read = (position, passage) => Object.freeze({ position, startByte: passage.startByte,
  endByte: passage.nextByte ?? passage.startByte + bytesOf(passage.text), digest: sha256(passage.text), text: passage.text });

// The work's last pages, when its text runs out between a place that has
// text (from) and one that has none (past): halve the gap, then read on to
// the end. Every passage read on to it, in order (the last is the end; read
// from `from` itself when `whole`), or null when the end is not within a few
// pages.
async function lastPassages(args, from, past) {
  let lo = from, hi = past;
  while (hi - lo > 4 * args.maxChars) {
    const at = lo + Math.floor((hi - lo) / 2);
    const probe = await settledAt({ ...args, fromByte: at });
    if (probe === null) hi = at;
    else if (probe.nextByte === null) return { whole: false, passages: [probe] };
    else lo = probe.nextByte;
  }
  const passages = [];
  for (let cursor = lo, step = 0; step < 8; step += 1) {
    const next = await passageAt({ ...args, fromByte: cursor });
    if (next === null && passages.length === 0) return null;
    if (next === null) { passages.push(Object.freeze({ ...passages.pop(), nextByte: null })); break; }
    passages.push(next);
    if (next.nextByte === null) break;
    cursor = next.nextByte;
  }
  return passages.at(-1).nextByte === null ? { whole: lo === from, passages } : null;
}

// How many passages one sitting can dwell on.
const DWELT = 3;

// One sitting from where the reader left off (null: the beginning). Returns
// what it covered and the passages that reached it, or null when the work has
// no text there. A work that ends within the sitting is read to its end.
export async function readSitting({ catalogue, holding, kept = null, fromByte = null, spanBytes = SITTING_BYTES, maxChars = 1_500 }) {
  const first = await passageAt({ catalogue, holding, kept, fromByte, maxChars });
  if (first === null) return null;
  const startByte = first.startByte ?? fromByte ?? 0;
  const passages = [read("start", first)];
  const done = (nextByte) => Object.freeze({
    sittingSpan: Object.freeze({ startByte, nextByte,
      approxPages: Math.max(1, Math.round(((nextByte ?? passages.at(-1).endByte) - startByte) / PAGE_BYTES)) }),
    passagesRead: Object.freeze(passages) });
  if (first.nextByte === null) return done(null);
  const args = { catalogue, holding, kept, maxChars, further: true };
  const midway = startByte + Math.floor(spanBytes / 2);
  const middle = await settledAt({ ...args, fromByte: midway });
  if (middle === null || middle.startByte <= first.startByte) {
    // The work ends within the sitting. What is left of a short one is read
    // whole; otherwise the eye dwells again only on its last words.
    const rest = await lastPassages(args, first.nextByte, midway);
    if (rest === null || rest.passages.at(-1).startByte <= first.startByte) return done(first.nextByte);
    if (rest.whole && rest.passages.length < DWELT)
      rest.passages.forEach((passage, i) => passages.push(read(i === rest.passages.length - 1 ? "end" : "continued", passage)));
    else passages.push(read("end", rest.passages.at(-1)));
    return done(null);
  }
  if (middle.nextByte === null) { passages.push(read("end", middle)); return done(null); }
  passages.push(read("middle", middle));
  const stopping = Math.max(middle.nextByte, startByte + spanBytes - 3 * maxChars);
  const last = await settledAt({ ...args, fromByte: stopping });
  if (last === null) {
    const rest = await lastPassages(args, middle.nextByte, stopping);
    if (rest === null || rest.passages.at(-1).startByte <= middle.startByte) return done(middle.nextByte);
    passages.push(read("end", rest.passages.at(-1)));
    return done(null);
  }
  if (last.startByte <= middle.startByte) return done(middle.nextByte);
  passages.push(read("end", last));
  return done(last.nextByte);
}
