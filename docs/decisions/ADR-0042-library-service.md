---
id: adr-0042-library-service
status: proposed
last-reviewed: 2026-12-09
canonical: true
---

# ADR-0042: The Library, a service for the works of the world

**Proposed November 24, 2026** (amended December 5, 2026 to cover modern open-licence text works inside the same Library store; amended December 7, 2026 for realistic reading sittings with `sittingSpan` and `passagesRead`), on Guy's direction that "books (and other media)" become a separate service, not part of the World Kernel. Not yet accepted. It builds on [ADR-0035](ADR-0035-glance-and-books-at-places.md) (books at places) and [ADR-0041](ADR-0041-knowing.md) (knowing).

## Why

- **Book texts are not World state.**
  - The World holds what happens: who is where, who read what, what each Thread came to know.
  - On November 23 its own storage took in 24 public-domain books, about 22 MB, one of them 6 MB. That is in the same storage that holds every Thread's life, and every read counts toward the World's row budget.
  - Pictures, music and film would be far larger.
- **Sources fail, and the World should not fail with them.**
  - From November 14 Gutenberg's website answered every request with 503, and no Thread read anything for nine days.
  - Fetching, retrying, honouring each source's rules and keeping copies are replaceable machinery. They belong outside the World's own process.
- **More sources and media are coming.** Each one should be added without changing the World.
- **What a Thread read should be exactly identifiable.** One immutable edition with a content digest makes "it read pages 41–43 of this text" a fact anyone can check later.

## Decision

### 1. Two owners, one line between them

**The Library service (`library`) owns the works.** It has no knowledge of any Thread:

- **Catalogue:** works found across admitted sources, with what each source attests (title, authors, subjects, language, licence).
- **Editions:** the exact bytes of a work as fetched once. They are immutable and content-addressed: `editionId = "ed_" + sha256(bytes)`. A changed text is a new edition.
- **Passages:** a bounded passage of an edition from a byte position, the same every time for the same edition and position.
- **Fetching:** each source's access rules (allowed host, spacing, retries, identifying itself), applied in one place.

**The World Kernel keeps what happens in the world.** None of it moves:

- what is on which shelf, the display, the returns cart;
- what a Thread took up, where it stopped, whether it means to go on;
- what it came to know (knowledge events);
- who was told what (disclosure);
- ownership and lending, when they come (economy).

The World records the `editionId` of every holding and reading. For each reading sitting, it records both **`sittingSpan`** (the byte/page stretch covered in that sitting) and **`passagesRead`** (the exact verbatim slices that reached cognition, each at most 1,500 characters with its byte range and SHA-256 digest), stored with the reading as part of the Thread's history. A Thread's past never depends on the Library being up.

#### Reading sittings: `sittingSpan` and `passagesRead` (amended Dec 7, 2026)

Reading at most 1,500 characters per sitting left normal books unfinished for months (`0.4–9%` after four weeks in `FF-B2A` Pair 1), blocking completion and modern-media uptake. A sitting instead covers a realistic reading stretch while keeping the passage-read invariant strictly honest:

- **`sittingSpan`:** `{ startByte, nextByte, approxPages }` — how far the Thread's sitting moved through the edition (`10 + 30 × clamp((warmth + 0.3) / 1.3)` pages, `10–40` pages, sized by World from species-level sitting attention and the Thread's warmth toward the work per [ADR-0041](ADR-0041-knowing.md) slice `b′`, never chosen by the Library). `nextByte` is `null` when the sitting reaches the end of the edition.
- **`passagesRead`:** an ordered array of verbatim slices `{ position, startByte, endByte, digest, text }` (`≤ 1,500` chars each, SHA-256 content-digested) that actually reached cognition during the sitting:
  - **Short works are read whole:** whenever the remaining body of a work (such as a news piece, article, discussion, essay, or abstract) fits within the sitting's passage budget, cognition receives the full text verbatim with zero skipped bytes.
  - **Longer stretches send sampled anchors:** when `sittingSpan` is wider than the passage budget, cognition receives up to three verbatim slices from that span — **start, middle, and end** (`≤ 1,500` chars each).
- **Passage-read honesty invariant:** `passagesRead` is the **only** text that reached cognition. Experience, direct quotes, and knowledge ([ADR-0041](ADR-0041-knowing.md)) come **strictly** from `passagesRead`. Cognition is told the approximate page range and forbidden from summarizing or claiming anything from unseen pages in between; World never claims unseen bytes were read verbatim.
- **Open items:** reading attention's long-term Body home (species-level first; dedicated focus family + ADR only if genetic shaping is needed); World-measured passage-to-passage meaning closeness as a tiring signal; verifying post-build individuality of liking across Threads.

**The Library never chooses for a Thread.** It has no recommendations, no personalisation, and no Thread IDs in any request. Which shelf a walk passes, what is on the display and what the Thread's eye falls on stay World's choices, by place and moment (ADR-0041). The Library answers "what works exist and what do they say", never "what should this Thread see".

### 2. The contract (`fibre-library-v1`, over a service binding)

| Call | Returns |
|---|---|
| `GET /works?language&kind&topic&before&page` | One stable page of admitted works, each with its source attestation (`ref`, `source`, `form`, `kind`, `title`, `byline`, `language`, `publishedAt`, `fetchedAt`, `license`, `attribution`, `topics[]`, `leads[]`, `url`) and, when held, its `editionId` |
| `POST /editions/keep {workRef}` | The `editionId`, fetching the text once if it is not yet held (idempotent) |
| `GET /editions/{editionId}` | The edition's work, source, licence, attribution, size, digest, and where the body begins and ends (after a source's header and before its licence) |
| `GET /editions/{editionId}/passage?from&maxChars` | `{text, startByte, nextByte, digest}`, bounded at `≤ 1,500` chars, ending at a paragraph, then a sentence, then a word. `nextByte` is null at the end |

Admission rule: a work is admitted only when its source attests it is in the public domain or under an open licence (such as CC0, CC BY, or CC BY-SA), fetched through official APIs or feeds only, honouring each source's terms and attribution requirements. Nothing about a work is inferred. General copyrighted news feeds and non-open transcripts are excluded.

### 3. Storage and deployment

- **Edition bytes:** plain UTF-8 text (`BLOB` in the local/D1 store during minimal `L-1`/`L-3`, with R2 bucket `fibre-library` keyed by digest for large corpora).
- **Catalogue, editions and the fetch log:** a D1 database (`fibre-library-catalog`), mirrored identically on disk at `.fibre/library/library.sqlite` for offline rehearsal and pre-filling:
  - `works(ref TEXT PRIMARY KEY, source TEXT NOT NULL, source_id TEXT NOT NULL, form TEXT NOT NULL, kind TEXT NOT NULL, title TEXT NOT NULL, byline TEXT, language TEXT NOT NULL, published_at TEXT, fetched_at TEXT NOT NULL, license TEXT NOT NULL, attribution TEXT NOT NULL, url TEXT NOT NULL, topics_json TEXT NOT NULL, leads_json TEXT NOT NULL, edition_id TEXT) STRICT`, with index `(kind, published_at)`.
  - `editions(edition_id TEXT PRIMARY KEY, work_ref TEXT NOT NULL REFERENCES works(ref), digest TEXT NOT NULL, size INTEGER NOT NULL, body_start INTEGER NOT NULL, body_end INTEGER NOT NULL, bytes BLOB NOT NULL) STRICT`, with a **`no-update` trigger** enforcing edition immutability.
  - `fetch_log(at TEXT NOT NULL, source TEXT NOT NULL, url TEXT NOT NULL, status INTEGER NOT NULL, bytes INTEGER NOT NULL, note TEXT) STRICT`.
  - `leads_json` stores `[{ "title": "...", "ref": "<work_ref> | null" }]`, where `null` means the target is not held in the store.
- **One Library per environment,** like every other service: `fibre-library-staging`. Content addressing makes sharing one corpus between environments safe later; that is not done now.
- **Pages to read:**
  - the World reaches the Library through a `LIBRARY` service binding;
  - the service is listed in `infra/deployments/environments/cloudflare.yaml`;
  - a source adapter lives under `integrations/library/<source>.mjs`.

### 4. Sources

- **First, Project Gutenberg:**
  - its catalogue is read through Gutendex;
  - its texts come only from the Gutenberg foundation's mirror (`gutenberg.pglaf.org`), never the website. [Gutenberg's policy](https://gutenberg.org/policy/robot_access.html) reserves the website for people.
- **Next, as needed:**
  - Standard Ebooks (CC0; carefully edited);
  - Wikisource;
  - the Internet Archive's public-domain texts (scanned, so quality varies).
- **Not Google Books:** its API serves finding and previewing books, not reading them.

### 5. Availability

- **Shelves fill ahead of time.** When the World fills a shelf, it asks the Library to keep each work's edition, so books are held before anyone opens them.
- **When the Library is down,** a reading cannot happen at that moment. It is logged, as it is today, and shelves already filled stay filled.
- **A past reading stays readable** because the World keeps the passage the Thread read.

### 6. Other media and modern open-licence text works

The same work and edition model carries two orthogonal dimensions:

- **`form`** — how a work is perceived: `text` now; `image`, `audio`, and `film` later.
- **`kind`** — what kind of text work it is (`form: "text"`): `book`, `article`, `news`, `discussion`, `play`, `essay`, `screening`, `abstract`, or `transcript`.

#### Modern open-licence text works (`form: "text"`, amended Dec 5, 2026)

Classic books and neutral reference articles alone cannot supply modern-world breadth, artistic taste, practical craft, or genuine disagreement. Modern open-licence text works live **inside this same Library store**, never in a parallel media cache:

- **Single owner boundary:** The Library owns works, content-addressed editions (`editionId = "ed_" + sha256(bytes)`), and bounded passages (`≤ 1,500` chars with byte range and digest), completely blind to Threads. The World owns **holdings by place** (what appears at a café, library, park, theater, or market is a World holding, never an adapter rule), the **time gate** (display filling passes `before: now` and `kind` to the catalogue; the Library only filters), and all reading, knowledge ([ADR-0041](ADR-0041-knowing.md)), and disclosure ([ADR-0040](ADR-0040-disclosure.md)) records. A shelved modern work is kept through the existing World copy, so snapshots carry it.
- **One store for staging and rehearsal:** The rehearsal cache is `.fibre/library/library.sqlite`, written in the exact D1 layout of §3 and read offline via `libraryCatalogue(path)` (mirroring `keptCatalogue`). Minimal `L-1` loads D1 from the same file to serve staging; rehearsals read from disk and never fetch.
- **Canonical work entry fields:** `{ ref, source, form, kind, title, byline, language, publishedAt, fetchedAt, license, attribution, topics[], editionId, leads[], url }`. Passages are always read by `editionId` and byte position (`GET /editions/{editionId}/passage?from&maxChars`, plain UTF-8 bytes, `≤ 1,500` chars), never stored as an ad-hoc summary on the work record.
- **Admitted open-licence sources (official APIs and feeds only, honouring each source's terms and attribution):**
  - **Wikipedia** (`CC BY-SA 4.0`, official Wikimedia API) — `kind: "article"`.
  - **Global Voices** (`CC BY 3.0`, official feed/API; **verify each post's licence** because some partner content is republished under other terms; text only, no images or image-credit captions) — `kind: "news"`. *(Wikinews is excluded because the Wikimedia Foundation is shutting it down.)*
  - **Stack Exchange** (`CC BY-SA 4.0`, official Stack Exchange v2.3 API; question plus top competing attributed answers, text only) across art/meaning (`scifi`, `movies`, `literature`, `philosophy`, `worldbuilding`, `music`) and practical craft/skills (`writing`, `photography`, `cooking`, `ux`, `softwareengineering`) — `kind: "discussion"`.
  - **Wikisource plays & dramatic works** (`Public Domain`, official Wikisource MediaWiki API; dialogue and stage directions) — `kind: "play"`.
  - **The Public Domain Review essays** (`CC BY-SA 4.0`, official RSS feed + per-page `CC BY-SA` verification; text only, no images or image-credit captions) — `kind: "essay"`.
  - **Grounded experiential screenings & story renderings** (`CC BY-SA 4.0`, `kind: "screening"`) — derived once per edition by a reasoning model **strictly from an admitted `CC BY-SA 4.0` Wikipedia film or book edition already held in the Library** (never from bare LLM memory and never tailored to any Thread), rendering concrete scenes, sensory atmosphere, and character friction **without pre-digested takeaways or thematic verdicts**, stored as immutable editions with full provenance of source edition and model ID. *(Honesty boundary: not placed on World shelves or framed as having watched a film until a dedicated venue and perceptual slice under `L-5` decides how a mind takes in film; any earlier encounter must present it strictly as a written account of the work grounded in Wikipedia.)*
  - **arXiv metadata and abstracts** (`CC0 1.0`, official arXiv API) — `kind: "abstract"`.
  - Open-licence **transcripts** (`kind: "transcript"`) only when an official source explicitly attests public domain, CC0, CC BY, or CC BY-SA.
  - Copyrighted general news RSS feeds, Reddit/social-platform scrapes, copyrighted movie scripts, and non-open transcripts are **rejected** under the admission rule.
- **Thread-blind filling from fixed seeds:** The Library fills from **fixed, Thread-blind seeds** (fixed seed articles plus bounded link closure to depth `1–2`, and a fixed open-licence feed list) before forking or on scheduled ingest. No adapter may ever query an external source by a Thread's interests, memories, or requests.
- **`topics[]` for indexing only:** Prefer the source's own attested categories over model-generated tags. In keeping with [ADR-0012](ADR-0012-semantic-meaning-over-derived-categories.md), `topics[]` indexes works for shelf/catalogue lookup and never replaces the meaning-bearing text of the edition.
- **Zero clock leaks (`publishedAt ≤ World now`):** Display filling passes `before: now` (World time) to the catalogue; the Library filters strictly to `published_at IS NULL OR published_at <= before`, enforced identically online and offline. *(Note for Wikipedia: `publishedAt` is currently the article's latest revision timestamp, so a snapshot taken before the fetch—or before a recent edit—will not show those recently revised articles in the reference corner under `before: now`.)*
- **Local `leads[]` resolution:** `leads_json` records `[{ title, ref | null }]` resolved inside the held Library store, where `null` means not held. An unheld lead is simply an ordinary World fact, identical on staging and in rehearsal.

#### Non-text forms (deferred)

A Thread perceives only what it can take in, so a non-text `form` (`image`, `audio`, `film`) needs a perceivable rendering kept with its provenance:

- an image's description, made once per edition by a vision model and kept with its provenance;
- a piece of music's description, and its words where it has them.

Each new non-text `form` is its own slice, with a decision on how a Body and a mind take it in.

### 7. Moving off the World's own copies

The World's `library_book_texts` tables (`8cf8d67`) are a stopgap so reading works now.

1. An operator tool copies those texts into the Library once.
2. The World then reads through the binding and stops writing to those tables.
3. The tables remain as known legacy, because World storage never drops tables or columns.

Existing holdings are matched to editions by `workRef` (source and source ID).

## Slices

*Progress note (Dec 10, 2026): Offline `L-3`/`L-4` store (`.fibre/library/library.sqlite`), standalone Cloudflare Library Service (`L-1`: D1 `fibre-library-catalog-staging` + R2 `fibre-library-objects-staging`, live at `fibre-library-staging.guybubba.workers.dev`), runtime-agnostic `remote-library-client.mjs` (`761dc01`, enforcing the §6 `screening` shelf boundary and rotating pagination), `world-kernel` `env.LIBRARY` (`composeWorldCatalogue`) + automatic deploy-time service binding (`deploy-cloudflare-service.mjs`, ready for Dec 11 bundled staging deploy), Admin `/library` explorer + R2 reader, realistic reading sittings (`01bf671`, confirmed live on staging Dec 9), complete public-domain short stories (`kind: "story"`, `wikisource-stories.mjs`), lighter everyday culture discussions & balanced Global Voices Living Newsstand (`npm run library:newsstand`), and Thread-blind Venue-Matched Shelves (`GET /shelves`, `GET /works?shelf=cafe|museum|library|newsstand|fiction`, `venue-shelves.mjs`) are all shipped. Remaining `L-2` item: retiring legacy `library_book_texts` copies once staging reads steadily through `env.LIBRARY`.*

| Slice | What |
|---|---|
| L-3 *(builds first, offline `(R)`)* | Offline Library SQLite store (`.fibre/library/library.sqlite` in exact D1 layout), `libraryCatalogue(path)`, Wikipedia (`article`, fixed seeds + depth `1–2` link closure) + Global Voices (`news`, per-post `CC BY` check, text only, no images), plus the small World Kernel display-filling hook passing `before: now` and `kind` (shelved modern works kept via existing World copy) |
| L-1 *(minimal, required before any staging claim)* | Library worker + D1 loaded from the same `.fibre/library/library.sqlite` file (plus Gutenberg adapter & R2 when needed), `keep` and `passage`; World reads through the `LIBRARY` binding, falling back to its own copies; copies moved |
| L-2 | The World records `editionId` and the passage read with each reading; filling a shelf asks the Library to keep its works |
| L-4 | Opinion, art, craft & science text works: Stack Exchange (`CC BY-SA`, `kind: "discussion"` across sci-fi, movies, literature, philosophy, worldbuilding, music & practical crafts), Wikisource plays (`Public Domain`, `kind: "play"`), and arXiv metadata & abstracts (`CC0`, `kind: "abstract"`), plus additional open sources as needed |
| L-5 | Non-text forms: images, perceived through kept descriptions (own decision) |

## Vision and ambition guard

- **Proves or enables:** "books and intellectual formation" stays functional when sources fail, and extends cleanly into modern open-licence reference, news, scientific abstracts, and transcripts without growing World storage or leaking Thread inner life into external fetches.
- **Excluded, with status:**
  - images, audio, film: **deferred** (L-5 onward);
  - works not attested free to use (including copyrighted news RSS and non-open transcripts): **rejected** for the Library itself. Licensed works later belong to the economy (buying and lending), recorded in the World;
  - one corpus shared across environments: **deferred**.
- **Extension paths:**
  - **economy:** owning, buying, lending and wearing out copies stay World facts over `editionId`;
  - **culture:** works in other languages, and national canons, through `language` and admitted sources;
  - **family and lineage:** books inherited, or kept in a household, are World holdings like any shelf.
- **Temporary shortcuts:**
  - the World's own copies (`8cf8d67`), reversed by L-1;
  - one Library per environment, reversible by sharing editions.
- **Permanent constraints:** none.
- **Causal individuality and attention:** unchanged. The Library cannot see or choose for a Thread. What a Thread meets and takes up stays the World's and the Thread's own (ADR-0041).

## Not chosen

- **Keeping texts in the World's storage:** this is why the ADR exists.
- **The World fetching from sources itself:** a failing source would fail the World.
- **A Library that recommends:** it would author what Threads find (ADR-0041).
- **Putting book content into the Presentation service:** Presentation shows Threads to people; the Library holds what exists in the world.
