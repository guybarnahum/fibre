// Pure, runtime-agnostic Library constants, open-licence admission rule, and
// bounded UTF-8 passage slicer shared by both the local SQLite Library store
// and the Cloudflare Library Worker (D1 + R2). Zero Node built-in imports.

export const LIBRARY_FORMS = Object.freeze(["text"]);
export const LIBRARY_KINDS = Object.freeze([
  "book", "story", "article", "news", "discussion", "play", "essay", "screening", "abstract", "transcript",
]);
// ADR-0042 §6 honesty boundary: screenings are kept in the Library and inspectable
// in Admin, but excluded from World reading shelves until a dedicated L-5 venue
// and perceptual slice decides how a Thread takes in film.
export const SHELF_ADMITTED_KINDS = Object.freeze(LIBRARY_KINDS.filter((kind) => kind !== "screening"));
export const MAX_PASSAGE_CHARS = 1_500;

const ADMITTED_LICENSE_RX = /^(?:public\s+domain|cc0(?:\s*1\.0)?|cc[\s-]*by(?:[\s-]*sa)?(?:\s*\d\.\d)?(?:\s+(?:unported|international|generic))?)$/iu;
const UTF8_DECODER = new TextDecoder("utf-8", { fatal: false });
const UTF8_ENCODER = new TextEncoder();

export function isAdmittedOpenLicense(license) {
  return typeof license === "string" && ADMITTED_LICENSE_RX.test(license.trim());
}

export function utf8ByteLength(text) {
  return UTF8_ENCODER.encode(String(text ?? "")).byteLength;
}

// Read one bounded UTF-8 passage from plain edition bytes inside [bodyStart, bodyEnd),
// ending at a paragraph, then sentence, then word boundary near maxChars (<= 1,500).
// Supports both full-edition Uint8Array buffers and windowed kept.read(from, len) slices.
export function sliceEditionPassage({
  bytes,
  bodyStart = 0,
  bodyEnd = null,
  fromByte = null,
  maxChars = MAX_PASSAGE_CHARS,
  baseOffset = 0,
  totalLength = null,
}) {
  const view = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes ?? []);
  const boundedMax = Math.max(1, Math.min(MAX_PASSAGE_CHARS, Number(maxChars) || MAX_PASSAGE_CHARS));
  const startFloor = Math.max(0, Math.min(view.byteLength, Number(bodyStart) || 0));
  const endCeil = bodyEnd === null || bodyEnd === undefined
    ? view.byteLength
    : Math.max(startFloor, Math.min(view.byteLength, Number(bodyEnd)));
  const relFrom = fromByte === null || fromByte === undefined ? startFloor : Math.max(startFloor, Number(fromByte) - baseOffset);
  if (relFrom >= endCeil) {
    return { text: "", startByte: baseOffset + relFrom, nextByte: null };
  }

  const windowBytes = view.subarray(relFrom, Math.min(endCeil, relFrom + boundedMax * 4));
  const raw = UTF8_DECODER.decode(windowBytes);
  const lead = raw.search(/\S/u);
  if (lead < 0) {
    return { text: "", startByte: baseOffset + relFrom, nextByte: null };
  }
  const leadBytes = utf8ByteLength(raw.slice(0, lead));
  const relStart = relFrom + leadBytes;
  const rest = raw.slice(lead);
  let length = rest.length;
  if (rest.length > boundedMax) {
    const slice = rest.slice(0, boundedMax);
    const sentence = Math.max(...[". ", "! ", "? ", ".\n", "!\n", "?\n"].map((stop) => slice.lastIndexOf(stop) + 1));
    length = [slice.lastIndexOf("\n\n"), sentence, slice.lastIndexOf(" ")].find((idx) => idx > boundedMax / 2) ?? boundedMax;
  }
  const chosen = rest.slice(0, length);
  const consumedBytes = utf8ByteLength(chosen);
  const text = chosen.replace(/\uFFFD/gu, "").trim();
  const relNext = relStart + consumedBytes;
  const absNext = baseOffset + relNext;
  const effectiveEnd = totalLength !== null ? Math.max(baseOffset + endCeil, totalLength) : baseOffset + endCeil;
  let hasMoreText = false;
  if (relNext < endCeil) {
    hasMoreText = UTF8_DECODER.decode(view.subarray(relNext, Math.min(endCeil, relNext + 256))).trim().length > 0;
  } else if (absNext < effectiveEnd) {
    hasMoreText = true;
  }
  return {
    text,
    startByte: baseOffset + relStart,
    nextByte: hasMoreText ? absNext : null,
  };
}
