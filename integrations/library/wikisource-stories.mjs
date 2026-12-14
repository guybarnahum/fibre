// Wikisource short stories adapter (ADR-0042): fetches complete public-domain
// short stories with vivid characters, mysteries, humor, moral stakes, and real
// endings via the official Wikisource MediaWiki parse API (which expands
// transcluded proofread pages cleanly; Thread-blind).
import { stripHtmlToPlainText } from "./global-voices.mjs";

const WIKISOURCE_API = "https://en.wikisource.org/w/api.php";
const USER_AGENT = "FibreWorldLibrary/1.0 (https://insidefibre.com; offline open-licence library)";
const ATTEMPTS = 3;
const RETRY_AFTER_MS = 3_000;
const REQUEST_GAP_MS = 650;

// Curated fixed Thread-blind public-domain short stories on English Wikisource (pre-1929).
// Chosen for rich characters & stakes (their shoes, ADR-0043), puzzles & revelations
// (closure, ADR-0044), and lighter wit/warmth alongside human drama.
export const FIXED_WIKISOURCE_STORIES = Object.freeze([
  // Detective mysteries & puzzles (clues, tension, closure)
  Object.freeze({ page: "The Strand Magazine/Volume 2/Issue 7/A Scandal in Bohemia", title: "A Scandal in Bohemia", byline: "Arthur Conan Doyle", publishedAt: "1891-07-01T00:00:00Z", topics: ["short story", "mystery", "detective", "wit", "fiction"] }),
  Object.freeze({ page: "The Strand Magazine/Volume 2/Issue 8/The Red-Headed League", title: "The Red-Headed League", byline: "Arthur Conan Doyle", publishedAt: "1891-08-01T00:00:00Z", topics: ["short story", "mystery", "detective", "puzzle", "fiction"] }),
  Object.freeze({ page: "The Strand Magazine/Volume 3/Issue 13/The Adventure of the Blue Carbuncle", title: "The Adventure of the Blue Carbuncle", byline: "Arthur Conan Doyle", publishedAt: "1892-01-01T00:00:00Z", topics: ["short story", "mystery", "detective", "mercy", "fiction"] }),
  Object.freeze({ page: "The Strand Magazine/Volume 3/Issue 14/The Adventure of the Speckled Band", title: "The Adventure of the Speckled Band", byline: "Arthur Conan Doyle", publishedAt: "1892-02-01T00:00:00Z", topics: ["short story", "mystery", "detective", "danger", "fiction"] }),
  Object.freeze({ page: "The Innocence of Father Brown/The Blue Cross", title: "The Blue Cross", byline: "G. K. Chesterton", publishedAt: "1910-09-01T00:00:00Z", topics: ["short story", "mystery", "detective", "humor", "fiction"] }),
  Object.freeze({ page: "The Innocence of Father Brown/The Queer Feet", title: "The Queer Feet", byline: "G. K. Chesterton", publishedAt: "1910-11-01T00:00:00Z", topics: ["short story", "mystery", "detective", "class", "fiction"] }),
  Object.freeze({ page: "The Innocence of Father Brown/The Invisible Man", title: "The Invisible Man (Father Brown)", byline: "G. K. Chesterton", publishedAt: "1911-01-01T00:00:00Z", topics: ["short story", "mystery", "detective", "perception", "fiction"] }),
  Object.freeze({ page: "The Works of the Late Edgar Allan Poe (1850)/Volume 1/The Purloined Letter", title: "The Purloined Letter", byline: "Edgar Allan Poe", publishedAt: "1844-12-01T00:00:00Z", topics: ["short story", "mystery", "detective", "psychology", "fiction"] }),
  Object.freeze({ page: "The Works of the Late Edgar Allan Poe (1850)/Volume 1/The Tell-Tale Heart", title: "The Tell-Tale Heart", byline: "Edgar Allan Poe", publishedAt: "1843-01-01T00:00:00Z", topics: ["short story", "suspense", "guilt", "psychology", "fiction"] }),

  // Human drama, rumor, loyalty, irony & turning points (their shoes)
  Object.freeze({ page: "The Four Million/The Gift of the Magi", title: "The Gift of the Magi", byline: "O. Henry", publishedAt: "1905-12-10T00:00:00Z", topics: ["short story", "love", "irony", "warmth", "fiction"] }),
  Object.freeze({ page: "The Four Million/After Twenty Years", title: "After Twenty Years", byline: "O. Henry", publishedAt: "1906-02-14T00:00:00Z", topics: ["short story", "friendship", "loyalty", "duty", "fiction"] }),
  Object.freeze({ page: "The Strand Magazine/Volume 2/Issue 10/The Boscombe Valley Mystery", title: "The Boscombe Valley Mystery", byline: "Arthur Conan Doyle", publishedAt: "1891-10-01T00:00:00Z", topics: ["short story", "mystery", "detective", "family", "fiction"] }),
  Object.freeze({ page: "The Four Million/The Furnished Room", title: "The Furnished Room", byline: "O. Henry", publishedAt: "1904-08-14T00:00:00Z", topics: ["short story", "longing", "city life", "mystery", "fiction"] }),
  Object.freeze({ page: "The Odd Number/The Piece of String", title: "The Piece of String", byline: "Guy de Maupassant", publishedAt: "1883-11-25T00:00:00Z", topics: ["short story", "reputation", "gossip", "injustice", "fiction"] }),
  Object.freeze({ page: "The Story of an Hour", title: "The Story of an Hour", byline: "Kate Chopin", publishedAt: "1894-12-06T00:00:00Z", topics: ["short story", "freedom", "irony", "marriage", "fiction"] }),
  Object.freeze({ page: "The Lady of the Barge/The Monkey's Paw", title: "The Monkey's Paw", byline: "W. W. Jacobs", publishedAt: "1902-09-01T00:00:00Z", topics: ["short story", "suspense", "family", "fate", "fiction"] }),

  // Lighter humor, wit, warmth & comic twists (mood & social range)
  Object.freeze({ page: "Whirligigs/The Ransom of Red Chief", title: "The Ransom of Red Chief", byline: "O. Henry", publishedAt: "1907-07-06T00:00:00Z", topics: ["short story", "humor", "comedy", "mischief", "fiction"] }),
  Object.freeze({ page: "The Four Million/The Cop and the Anthem", title: "The Cop and the Anthem", byline: "O. Henry", publishedAt: "1904-12-04T00:00:00Z", topics: ["short story", "humor", "irony", "city life", "fiction"] }),
  Object.freeze({ page: "Beasts and Super-Beasts/The Open Window", title: "The Open Window", byline: "Saki", publishedAt: "1911-11-18T00:00:00Z", topics: ["short story", "humor", "comedy", "wit", "social satire"] }),
  Object.freeze({ page: "The Chronicles of Clovis/Tobermory", title: "Tobermory", byline: "Saki", publishedAt: "1909-11-27T00:00:00Z", topics: ["short story", "humor", "comedy", "gossip", "social satire"] }),
  Object.freeze({ page: "The Celebrated Jumping Frog of Calaveras County, and Other Sketches/The Celebrated Jumping Frog of Calaveras County", title: "The Celebrated Jumping Frog of Calaveras County", byline: "Mark Twain", publishedAt: "1865-11-18T00:00:00Z", topics: ["short story", "humor", "comedy", "storytelling", "fiction"] }),
  Object.freeze({ page: "The Happy Prince and Other Tales/The Happy Prince", title: "The Happy Prince", byline: "Oscar Wilde", publishedAt: "1888-05-01T00:00:00Z", topics: ["short story", "compassion", "city life", "fable", "fiction"] }),
  Object.freeze({ page: "The Happy Prince and Other Tales/The Selfish Giant", title: "The Selfish Giant", byline: "Oscar Wilde", publishedAt: "1888-05-01T00:00:00Z", topics: ["short story", "warmth", "generosity", "fable", "fiction"] }),
  Object.freeze({ page: "The Happy Prince and Other Tales/The Nightingale and the Rose", title: "The Nightingale and the Rose", byline: "Oscar Wilde", publishedAt: "1888-05-01T00:00:00Z", topics: ["short story", "love", "sacrifice", "fable", "fiction"] }),

  // Regional, African, Middle Eastern & Asian voices (global public domain pre-1929)
  Object.freeze({ page: "Stories from Tagore/The Cabuliwallah", title: "The Cabuliwallah", byline: "Rabindranath Tagore", publishedAt: "1892-01-01T00:00:00Z", topics: ["short story", "india", "bengal", "south asia", "friendship", "family", "fiction"] }),
  Object.freeze({ page: "Stories from Tagore/The Postmaster", title: "The Postmaster", byline: "Rabindranath Tagore", publishedAt: "1891-01-01T00:00:00Z", topics: ["short story", "india", "bengal", "south asia", "longing", "village", "fiction"] }),
  Object.freeze({ page: "Stories from Tagore/The Home-Coming", title: "The Home-Coming", byline: "Rabindranath Tagore", publishedAt: "1892-12-01T00:00:00Z", topics: ["short story", "india", "bengal", "south asia", "youth", "family", "fiction"] }),
  Object.freeze({ page: "The Panchatantra (Purnabhadra's Recension of 1199 CE)/Book 4/The Monkey and the Crocodile", title: "The Monkey and the Crocodile (Panchatantra)", byline: "Vishnu Sharma (trans. A. W. Ryder)", publishedAt: "1925-01-01T00:00:00Z", topics: ["short story", "india", "south asia", "fable", "wit", "friendship"] }),
  Object.freeze({ page: "The Arabian Nights (1909)/The Story of the Fisherman and the Genie", title: "The Story of the Fisherman and the Genie", byline: "One Thousand and One Nights (ed. Wiggin & Smith)", publishedAt: "1909-01-01T00:00:00Z", topics: ["short story", "middle east", "arabian", "wit", "folktale", "fable"] }),
  Object.freeze({ page: "The Arabian Nights (1909)/The Story of Sinbad the Voyager", title: "The Story of Sinbad the Voyager", byline: "One Thousand and One Nights (ed. Wiggin & Smith)", publishedAt: "1909-01-01T00:00:00Z", topics: ["short story", "middle east", "arabian", "travel", "sea", "adventure"] }),
  Object.freeze({ page: "The Arabian Nights (1909)/The Story of Ali Baba and the Forty Thieves", title: "Ali Baba and the Forty Thieves", byline: "One Thousand and One Nights (ed. Wiggin & Smith)", publishedAt: "1909-01-01T00:00:00Z", topics: ["short story", "middle east", "arabian", "cunning", "folktale", "adventure"] }),
  Object.freeze({ page: "Kwaidan: Stories and Studies of Strange Things/The Story of Mimi-Nashi-Hōïchi", title: "The Story of Mimi-Nashi-Hōïchi", byline: "Lafcadio Hearn", publishedAt: "1904-04-01T00:00:00Z", topics: ["short story", "japan", "east asia", "music", "folktale", "history"] }),
  Object.freeze({ page: "Kwaidan: Stories and Studies of Strange Things/Mujina", title: "Mujina", byline: "Lafcadio Hearn", publishedAt: "1904-04-01T00:00:00Z", topics: ["short story", "japan", "east asia", "suspense", "folktale"] }),
  Object.freeze({ page: "Strange stories from a Chinese studio/The Painted Wall", title: "The Painted Wall", byline: "Pu Songling (trans. Herbert Giles)", publishedAt: "1880-01-01T00:00:00Z", topics: ["short story", "china", "east asia", "folktale", "illusion", "fiction"] }),
  Object.freeze({ page: "Swahili Tales/The Story of the Washerman's Donkey", title: "The Story of the Washerman's Donkey", byline: "Swahili oral tradition (trans. Edward Steere)", publishedAt: "1870-01-01T00:00:00Z", topics: ["short story", "africa", "east africa", "swahili", "folktale", "fable", "wit"] }),
  Object.freeze({ page: "Swahili Tales/The Story of Liongo", title: "The Story of Liongo", byline: "Swahili oral tradition (trans. Edward Steere)", publishedAt: "1870-01-01T00:00:00Z", topics: ["short story", "africa", "east africa", "swahili", "folktale", "hero", "history"] }),
  Object.freeze({ page: "Folk Stories from Southern Nigeria/Chapter 1", title: "The Tortoise with a Pretty Daughter", byline: "West African oral tradition (coll. Elphinstone Dayrell)", publishedAt: "1910-01-01T00:00:00Z", topics: ["short story", "africa", "nigeria", "folktale", "fable", "cunning"] }),
]);

const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const busy = (status) => status === 429 || status >= 500;

export function wikisourceStoryRef(pageId) {
  return `wikisource:${String(pageId).trim()}`;
}

export function wikisourceStoryApiUrl(page) {
  const params = new URLSearchParams({
    action: "parse",
    format: "json",
    formatversion: "2",
    redirects: "1",
    prop: "text",
    disableeditsection: "1",
    disabletoc: "1",
    page,
  });
  return `${WIKISOURCE_API}?${params.toString()}`;
}

export function cleanWikisourceStoryHtml(html) {
  const withoutChrome = String(html ?? "")
    .replace(/<style[\s\S]*?<\/style>/giu, "\n")
    .replace(/<table[\s\S]*?<\/table>/giu, "\n")
    .replace(/<sup\b[^>]*class=["'][^"']*reference[^"']*["'][^>]*>[\s\S]*?<\/sup>/giu, "")
    .replace(/<span\b[^>]*class=["'][^"']*(?:pagenum|mw-editsection|ws-noexport)[^"']*["'][^>]*>[\s\S]*?<\/span>/giu, "")
    .replace(/<div\b[^>]*class=["'][^"']*(?:wst-header|headertemplate|ws-noexport|noprint|navigation|catlinks|licensetpl|footertemplate|wst-footer)[^"']*["'][^>]*>[\s\S]*?<\/div>/giu, "\n");
  return stripHtmlToPlainText(withoutChrome)
    .split(/\n\n+/u)
    .map((p) => p.trim())
    .filter((p) => p.length > 0 && !/^(?:←|→|\[\d+\]$|Layout \d+$|Public domain\b|This work is in the public domain\b)/iu.test(p))
    .join("\n\n")
    .trim();
}

async function fetchJson(url, { fetchImpl = globalThis.fetch } = {}) {
  let lastError = null;
  let lastStatus = 0;
  for (let attempt = 1; attempt <= ATTEMPTS; attempt += 1) {
    try {
      const response = await fetchImpl(url, {
        headers: { "User-Agent": USER_AGENT, Accept: "application/json" },
        redirect: "follow",
        signal: AbortSignal.timeout(20_000),
      });
      lastStatus = response.status;
      if (response.ok) {
        const text = await response.text();
        try {
          return { status: response.status, bytes: Buffer.byteLength(text, "utf8"), data: JSON.parse(text) };
        } catch {
          lastError = "wikisource rate-limited or non-JSON response";
          if (attempt < ATTEMPTS) await pause(RETRY_AFTER_MS * attempt);
          continue;
        }
      }
      lastError = `wikisource HTTP ${response.status}`;
      await response.body?.cancel?.().catch?.(() => {});
      if (!busy(response.status)) break;
    } catch (error) {
      lastError = String(error?.message ?? error);
    }
    if (attempt < ATTEMPTS) await pause(RETRY_AFTER_MS * attempt);
  }
  return { status: lastStatus, bytes: 0, data: null, error: lastError ?? "wikisource unavailable" };
}

export async function fetchWikisourceStory(spec, {
  fetchImpl = globalThis.fetch,
  now = () => new Date().toISOString(),
} = {}) {
  const url = wikisourceStoryApiUrl(spec.page);
  const fetchedAt = now();
  const res = await fetchJson(url, { fetchImpl });
  if (!res.data || res.data.error) {
    return {
      ok: false,
      log: { at: fetchedAt, source: "wikisource", url, status: res.status, bytes: 0, note: res.data?.error?.info ?? res.error ?? "wikisource error" },
    };
  }
  const parsed = res.data.parse;
  const plainText = cleanWikisourceStoryHtml(parsed?.text ?? "");
  if (!parsed || !parsed.pageid || plainText.length < 1_500) {
    return {
      ok: false,
      log: { at: fetchedAt, source: "wikisource", url, status: res.status, bytes: res.bytes, note: `missing or short story text: ${spec.page}` },
    };
  }
  const pageTitle = String(parsed.title ?? spec.page);
  const canonicalUrl = `https://en.wikisource.org/wiki/${encodeURIComponent(pageTitle.replaceAll(" ", "_")).replaceAll("%2F", "/")}`;
  const work = Object.freeze({
    ref: wikisourceStoryRef(parsed.pageid),
    source: "wikisource",
    sourceId: String(parsed.pageid),
    form: "text",
    kind: "story",
    title: spec.title ?? pageTitle,
    byline: spec.byline ?? "Wikisource",
    language: "en",
    publishedAt: spec.publishedAt ?? null,
    fetchedAt,
    license: "Public Domain",
    attribution: `${spec.byline ?? "Public domain author"}, "${spec.title ?? pageTitle}" via Wikisource (Public Domain)`,
    url: canonicalUrl,
    topics: [...(spec.topics ?? ["short story", "fiction"])],
    leads: [],
  });
  return {
    ok: true,
    work,
    plainText,
    log: { at: fetchedAt, source: "wikisource", url, status: res.status, bytes: res.bytes, note: `admitted ${work.ref}` },
  };
}

export async function fillWikisourceStories({
  store,
  stories = FIXED_WIKISOURCE_STORIES,
  maxStories = 24,
  gapMs = REQUEST_GAP_MS,
  fetchImpl = globalThis.fetch,
  now = () => new Date().toISOString(),
  onProgress = null,
} = {}) {
  const admitted = [];
  const skipped = [];
  const target = Math.min(stories.length, maxStories);
  for (let i = 0; i < stories.length && admitted.length < maxStories; i += 1) {
    const spec = stories[i];
    const result = await fetchWikisourceStory(spec, { fetchImpl, now });
    store.recordFetchLog(result.log);
    if (!result.ok) {
      skipped.push({ page: spec.page, reason: result.log.note });
    } else {
      const stored = store.recordWorkAndEdition(result.work, result.plainText);
      admitted.push({ ...stored, title: result.work.title, byline: result.work.byline });
    }
    onProgress?.({ done: i + 1, total: target, admitted: admitted.length, title: spec.title ?? spec.page, ok: result.ok });
    if (gapMs > 0 && i + 1 < stories.length && admitted.length < maxStories) await pause(gapMs);
  }
  return Object.freeze({ admitted, skipped });
}

export { WIKISOURCE_API };
