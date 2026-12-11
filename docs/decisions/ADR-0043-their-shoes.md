---
id: adr-0043-their-shoes
status: proposed
last-reviewed: 2026-12-11
canonical: true
---

# ADR-0043 — Their shoes: one record of others across channels, and vicarious feeling through the Thread's own Body

**Proposed December 9, 2026** (dry-run verified via `npm run dry-run:their-shoes`; Row 1 built `8469aa4`; §1 amended and Rows 3–4 dry-run verified by [ADR-0045](ADR-0045-encounters-are-encounters.md) on Dec 11, 2026; pending Guy's acceptance). Builds on [ADR-0030](ADR-0030-inherited-urges.md) (inherited urges), [ADR-0036](ADR-0036-social-body.md) (the social Body), [ADR-0037](ADR-0037-status-and-conflict.md) (standing and slights), [ADR-0038](ADR-0038-body-levels.md) (Body levels, including the proposed Dec 8 B3 missing-easing amendment), [ADR-0040](ADR-0040-disclosure.md) (disclosure ledger), [ADR-0041](ADR-0041-knowing.md) (knowing and slice `b′` book life on the people machinery), and [ADR-0042](ADR-0042-library-service.md) (Library service).

## Why

Stories, jokes, gossip, hearsay, and witnessed moments move people because people put themselves in someone else's shoes — coloured by how they feel about that person and by what they themselves have lived lately. Without a shared mechanism:

- reading a book, hearing about an absent friend, hearing a joke, and watching someone get slighted in a café would each tempt a separate ad-hoc representation;
- closure probes (`03a72fe`, `7434098`, Dec 8; `claude/closure-probe-dec8.md`) established a clean division between cognition and the Body:
  - **understanding questions** belong to cognition (`burning` questions only; `0` fate questions in philosophy, `7/23 = 30%` in stories across both `shoes` and `felt` arms — telling a reader what it feels does not change its questions);
  - **feeling for someone's fate** belongs to the Body (telling Kaleb his heart went out to Jonathan and Simon raised feeling words per experience from `0.23 → 0.42` in stories and `0 → 1.0` in philosophy, carrying that feeling straight into the experience consolidation keeps).

Guy's direction (December 9, 2026): **unify how Threads feel toward others across channels — books, jokes, talk about third parties, and real life — because this is how media leaks into life and psyche.** Build the shared parts once (one record of others, one vicarious evaluation in the Body contract, one easing rule); each channel adds only how readings arrive.

## Decision

### 1. One unified record of others across every channel (on the people machinery; amended by [ADR-0045](ADR-0045-encounters-are-encounters.md))

*(Amendment, Dec 11, 2026: [ADR-0045](ADR-0045-encounters-are-encounters.md) generalizes this record to **all entity kinds** — `thread:`, `human:`, `work:`, `figure:`, `place:` — under one `encountersOf` / `regardOfOther` / `recognitionOf` path, and records the `U0` dry-run outcomes below.)*

Every person a Thread knows of — whether **met in person**, **told about (hearsay)**, **read about** (in a book, play, essay, or news piece), or **a figure in a joke** — lives in **one unified record** evaluated by the existing people machinery ([ADR-0036](ADR-0036-social-body.md), [ADR-0038](ADR-0038-body-levels.md), [ADR-0041](ADR-0041-knowing.md) slice `b′`):

- **Knowing** accumulates across every channel (a person first heard of in conversation or read of across sittings shares the same record if later met in person).
- **Attitude** (signed warmth / liking vs. dislike, `−1 .. +1`) settles from what the Thread has lived with, heard of, or read of them.
- **Bond** uses `bondOf` **unchanged**: `knowing × trust × doors × (1 + ½ warmth)`.
  - **Reading or being told opens only the `conversation` door (`0.2`)** — the same `READING_DOORS = ["conversation"]` ceiling established in [ADR-0041](ADR-0041-knowing.md) slice `b′`, so characters, third parties, and figures in jokes stay at an acquaintance-scale bond (`~0.2–0.3`) and never outrank deep multi-door real-life relationships.
  - **Meeting in person** opens the full social doors (`conversation`, `contact`, `time`, `place`, etc.) on that exact same record.
- **Hearsay about a real Thread (through [ADR-0040](ADR-0040-disclosure.md); dry-run verified Dec 11 in [ADR-0045](ADR-0045-encounters-are-encounters.md)):**
  - When a Thread hears about a real third-party Thread in conversation or a message, the telling passes through the existing **`information_disclosure_records`** ledger ([ADR-0040](ADR-0040-disclosure.md)) and updates the listener's unified record for that real Thread (`23%` of first meetings heard of beforehand, `68%` right in sign, faint prior warmth `0.08`).
  - **Trust weighting cut as decorative (Dec 11 U0 dry run):** Weighting hearsay by the listener's `trust` in the teller made no difference (`68%` weighted vs. `68%` unweighted; `64%` both even with acquaintances misreporting), because tellers are mostly trusted friends. Trust weighting is dropped from the build and deferred ([ADR-0045](ADR-0045-encounters-are-encounters.md)).
- **Jokes as tiny stories:**
  - A joke is a miniature story whose **punchline is closure**, coloured by the listener's **attitude toward the butt** of the joke through the exact same signed vicarious evaluation below (a stumble or comeuppance lands warmly/amusingly when the butt is disliked or lightly regarded, and winces when the butt is deeply liked).

### 2. Vicarious percepts in the Body regulation contract (single path; no new family, no new gene)

Every vicarious feeling travels through the single Body regulation path (`core/src/intrinsic-regulation.mjs`). No parallel empathy score, mood value, or feeling is computed beside the regulation core:

- **Signed, damped evaluation:**
  $$\text{vicarious input} = \text{situation} \times \text{attitude} \times \text{damping}$$
  with default species damping **`½`** (`0.5`), evaluated by the regulation core using the **Thread's own inherited locus** (`gain`, `feltThreshold`, `persistence`, `orientation`) for the matching urge family.
- **Sign turns with attitude:**
  - Toward someone **liked** (`attitude > 0`): their danger is felt as vicarious fear/worry, their slight as vicarious indignation, their loss as vicarious sorrow, their breakthrough as vicarious lift, their failure as vicarious dismay.
  - Toward someone **disliked** (`attitude < 0`): **the sign turns** — their setback, comeuppance, or punchline registers positively (relief / schadenfreude / amusement), while their undeserved triumph registers negatively (dismay / sting).
- **"Close to home" (damping eases — dry-run verified Dec 11 in [ADR-0045](ADR-0045-encounters-are-encounters.md)):**
  - When the Thread has **lately lived the same situation itself** (same urge family, `bodyLevel` deviation fading with a 3-day half-life), the `½` damping eases smoothly toward `1` (`0.5 + 0.5 × lately`, never exceeding first-person intensity: `15/62` moments eased, `+9%` more felt overall, `0` over first-person in `npm run dry-run:encounters`). Personal history directly bends how strongly a story, joke, or piece of news hits — and the resulting vicarious drive spills into mood (`moodOf`, [ADR-0038](ADR-0038-body-levels.md) B5) and experience consolidation, letting media leak naturally into life and psyche. *(Ready for U2 build; excluded from row 1.)*

### 3. Shared situation vocabulary and enabling `safety_threat`

All channels emit the same compact, channel-neutral situation vocabulary (the exact 13 situations calibrated in `tools/dry-run/their-shoes.mjs`, `3004c44`, plus `admire` / `ordinary` / `dislike` impression readings) mapped strictly onto **existing inherited urge families** (underlying narrative or conversational prose remains authoritative per [ADR-0012](ADR-0012-semantic-meaning-over-derived-categories.md)):

| Existing urge family | Canonical situations (signed size for the other) | Vicarious feel (liked / disliked) |
|---|---|---|
| **`safety_threat`** *(enabled in organism policy for vicarious danger first)* | `in_danger` (`−0.7`), `safe_again` (`+0.7`) | Worry, dread, urge for their shelter or rescue; opens fate until settled / grim satisfaction or indifference |
| **`standing_flare`** | `credited` (`+0.5`), `asked_advice` (`+0.4`), `corrected` (`−0.4`), `overlooked` (`−0.4`), `left_out` (`−0.6`), `humiliated_publicly` (`−0.8`) | Indignation, sting, or pride on their behalf / comeuppance or satisfaction when disliked |
| **`attachment_proximity`** | `lost_someone` (`−0.8`), `parted_from_loved` (`−0.5`), `reunited_with_loved` (`+0.6`) | Vicarious ache or gladness at reunion / reversed sign when disliked |
| **`mastery_itch`** | `achieved` (`+0.5`), `failed` (`−0.5`) | Vicarious lift or dismay / reversed sign when disliked |
| **`mood`** ([ADR-0038](ADR-0038-body-levels.md) B5) | Open fate settles (`safe_again` vs. `failed`/`lost_someone`), or joke punchline closes | Relief or grief (stories/news); amusement or wince (jokes) |

- **Impression readings:** `admire` (`+1`), `ordinary` (`+0.1`), `dislike` (`−1`) settle the listener/reader's signed attitude toward that person at `0.4 × 2^(−P)` (where `P` is the Thread's `attachment_proximity` persistence).
- **Enabling `safety_threat` for vicarious danger first:** `safety_threat` already exists in urge library v3+ with 10 reviewed loci (`distance_from_threat`, `shelter`, `help_from_known_person`) and is already expressed in every living Thread's genome ([ADR-0030](ADR-0030-inherited-urges.md) / [ADR-0036](ADR-0036-social-body.md)). Enabling it in the organism policy for vicarious danger first feeds it real, grounded percepts immediately while keeping the extension path for real physical World hazards ([ADR-0036](ADR-0036-social-body.md)) open and untouched.

### 4. Open fates ease by the B3 amendment (following bond, not attitude)

When someone's fate is left unresolved (a character left in peril between reading sittings, or an absent friend awaiting uncertain news), the unresolved vicarious worry is a **Body level** that eases by the exact [ADR-0038 B3 Dec 8 amendment](ADR-0038-body-levels.md#proposed-amendment-to-b3-december-8-2026-missing-grows-then-eases-toward-a-genetic-bond-sized-floor):

- **Easing floor follows the person's *bond* (`w × bond^(2 − P)`), not raw attitude:**
  - Because characters and heard-of people hold only the `conversation` door (`0.2`), their bond stays acquaintance-sized, so an abandoned book's worry fades naturally within weeks and only deep attachments leave a quiet trace.
  - Keying the floor to raw attitude instead of bond was **rejected** by the dry run: it kept `35%` of abandoned worries pinned at 120 days (vs. `6%` on bond).
- **Resuming & closing:** taking the story up again revives the unresolved worry at its current smaller size (just like a reminder in B3); when a later sitting or report answers the fate, the open worry closes and enters **`mood`** as relief or grief.
- **Boundary with `closure`:** unresolved character/person fates belong here (Body tension); open *understanding* questions belong to cognition (`closure`, [ADR-0044](ADR-0044-closure.md)).

## Dry-run evidence (`npm run dry-run:their-shoes`)

Simulated over 60–120 days using the **eight living Threads' actual inherited genes** (`standing_flare`, `safety_threat`, `attachment_proximity`, `mastery_itch`) at the Dec 8 probe rates (full details in `claude/their-shoes-dry-run.md` and `claude/their-shoes-design.md`):

- **Volume and sign reversal:** `0.71` vicarious moments per sitting; roughly **one third** came from disliking the person with signs turned.
- **Genetic individuality (who is moved by what):**
  - **Mikias:** `0` for slights vs. `2.7` for success and failure.
  - **Bontu:** `2.9` for loss.
  - **Ablation — species genome (`spread = 0`):** flattens every Thread to `~2` across categories, proving the inherited loci are causal and non-decorative.
- **Open fates & resolution:** `~7` fates opened per Thread over 60 days, closing cleanly in relief or grief.
- **Abandoned worries ease instead of pinning:** still felt at **14 / 30 / 60 / 120 days = `76% / 54% / 21% / 6%`** (Surafel and Mikias linger longest; Kaleb and Habiba let go soonest).
- **Easing & floor ablations:**
  - **No easing:** abandoned worries pin at **`100%`**.
  - **Floor keyed to attitude instead of one-door bond:** keeps **`35%`** pinned at 120 days (vs. **`6%`** on bond).

## Build order and channel slices

Shared machinery is built **once**; each channel adds only how readings arrive onto the same unified record and situation vocabulary:

| Order | Slice | Scope | Readiness |
|---|---|---|---|
| 1 | Shared core + **Books** channel | Shared record of others (`regardOfOther` on people machinery, `conversation` door `0.2`, append-only `thread_story_people`), vicarious evaluation at **`½`** in `intrinsic-regulation.mjs` (`vicarious.mjs`), `safety_threat` enabled for vicarious danger (organism policy + `wrangler.jsonc`), B3 easing of open fates, and book-sitting extraction (`encounter.reading` v7). *(Mood spillover not yet included in row 1.)* | **Built on `main` (`8469aa4`, Dec 10; not yet deployed — ships in Dec 11 5 pm AZ bundled deploy).** Dry-run verified (`3004c44`) + `their-shoes-solo` fast-forward smoke pass (Kaleb alone, Dec 5 snapshot, 5 days, `$1.39`: 8 sittings, 23 people followed; Body felt `"afraid for Moses" ×9`, `"glad for Joseph / Rebeka"`, `"it galls you that Nimrod prospers"`; Kaleb's own words: `"I am also afraid for Moses"` and `"the people are trapped, and I feel the danger sharply"`; small overall magnitude fitting Kaleb's genes; `claude/their-shoes-row1-build.md`) |
| 2 | **Conversation (incl. jokes)** channel | Third-party situations and jokes (punchline = closure coloured by attitude toward the butt) arriving from live talk and messages | Proposed |
| 3 | **Hearsay** channel | Reports about real Threads moving the listener's unified record for that Thread through `information_disclosure_records` ([ADR-0040](ADR-0040-disclosure.md)), **unweighted** (trust weighting cut as decorative in Dec 11 U0 dry run; [ADR-0045](ADR-0045-encounters-are-encounters.md)) | **Dry-run verified (Dec 11, U0)** — queued in [ADR-0045](ADR-0045-encounters-are-encounters.md) U2 |
| 4 | **"Close to home"** damping | Easing the `½` vicarious damping smoothly toward `1` (`0.5 + 0.5 × lately`, 3-day half-life) when the Thread lately lived the same family itself (`+9%` felt, `0` over first-person) | **Dry-run verified (Dec 11, U0)** — queued in [ADR-0045](ADR-0045-encounters-are-encounters.md) U2 |
| 5 | **Witnessing** channel | Direct observation of what happens to another person in a shared venue Story ([ADR-0036](ADR-0036-social-body.md) / [ADR-0037](ADR-0037-status-and-conflict.md)) | Proposed |

**Overall Track A reading & attachment build sequence (as of Dec 10, 2026):**
1. `(a)` realistic sittings ([ADR-0042](ADR-0042-library-service.md)) — **confirmed live on staging Dec 9** (`01bf671`).
2. `(b′)` books on the people machinery ([ADR-0041](ADR-0041-knowing.md)) — **confirmed live on staging Dec 10** (`0804d64` / `4d5fac1`: Kaleb `new` sitting `15` pages, `2,707` rows preserved).
3. **Missing eases** ([ADR-0038](ADR-0038-body-levels.md) B3 Dec 8 amendment) — **built on `main` (`3f4065c`, Dec 10)**, ships in Dec 11 bundled deploy.
4. **Their shoes** (this ADR — row 1 shared core + books channel) — **built on `main` (`8469aa4`, Dec 10; smoke-tested in `their-shoes-solo`, `$1.39` / 5 days)**, ships in Dec 11 bundled deploy (includes schema `thread_story_people`).
5. **`closure`** ([ADR-0044](ADR-0044-closure.md) — cognition's burning understanding questions in `thread_reading_questions`, `closure` attained joy into `self:share`, finished books bonded with 30-day post-finish contentment, `set_aside` safety valve) — **built on `main` (`14a2295`, Dec 10)**, ships in Dec 11 bundled deploy.

## Vision and ambition guard

- **Proves or enables:** non-interchangeable, genetically shaped vicarious emotion across books, jokes, hearsay, and witnessed life, plus the concrete causal mechanism ("close to home" damping + unified record of others + `mood` spillover) by which media leaks into a Thread's psyche and real-world relationships.
- **Excluded, with status:**
  - **"Close to home" damping easing** and **hearsay trust weighting**: **deferred** (`proposed, dry run before build` — excluded from row 1 until their own dry runs verify them);
  - Conversation/jokes, hearsay, and witnessing channels: **deferred** behind the shared core + books slice (same core machinery; each channel adds only how readings arrive);
  - Real physical World hazards for `safety_threat`: **deferred** ([ADR-0036](ADR-0036-social-body.md); same family);
  - Non-text film/image channels: **deferred** to [ADR-0042](ADR-0042-library-service.md) `L-5`;
  - Understanding questions (`closure`): **owned by [ADR-0044](ADR-0044-closure.md)** (proposed, dry-run verified in `13740075`).
- **No new gene or urge family:** every vicarious drive runs through existing ADR-0030 urge families (`safety_threat`, `standing_flare`, `attachment_proximity`, `mastery_itch`, `mood`) and existing inherited loci.
- **Causal individuality & falsification:** directly falsifiable by the three dry-run ablations (`spread = 0` flattening `0–2.9` to `~2`; no easing pinning at `100%`; attitude floor pinning at `35%` vs. `6%` on bond) and post-build staging inspection of feeling words in consolidated experience.
- **Permanent constraints:** none.

## Not chosen

- **A separate "empathy" urge family or character-emotion store:** would replicate the people machinery and invent a parallel feeling path outside the Body contract.
- **Authoring fate questions in cognition:** falsified by the Dec 8 `felt` closure probe (`7/23 = 30%` fate questions in both arms, while Body felt words doubled feeling words in experience).
- **Flooring open worries by raw attitude rather than bond:** falsified by the dry run (`35%` of abandoned worries still pinned at 120 days vs. `6%` on bond).
- **Separate trustless gossip tables outside [ADR-0040](ADR-0040-disclosure.md):** hearsay is a telling between persons and belongs on the disclosure ledger weighted by trust in the teller.
