---
id: adr-0045-encounters-are-encounters
status: proposed
last-reviewed: 2026-12-14
canonical: true
---

# ADR-0045 — Encounters are encounters: one familiarity, recognition, and feeling path across every entity and channel

**Proposed December 11, 2026** (dry-run verified via `npm run dry-run:encounters`, `dry-run-encounters.patch`, `claude/encounters-dry-run.md`; pending U1/U2 build and Guy's acceptance). **Amends [ADR-0043 §1](ADR-0043-their-shoes.md#1-one-unified-record-of-others-across-every-channel-on-the-people-machinery)** so the unified record covers **all entity kinds** (not only people), and records the dry-run decisions for **ADR-0043 Row 3 (hearsay)** and **Row 4 (close to home)**. Builds on [ADR-0029](ADR-0029-recognition-and-acquaintance.md) (recognition and acquaintance), [ADR-0035](ADR-0035-glance-and-books-at-places.md) (glance and books at places), [ADR-0036](ADR-0036-social-body.md) (the social Body), [ADR-0038](ADR-0038-body-levels.md) (Body levels & Dec 8 B3 missing-easing amendment), [ADR-0040](ADR-0040-disclosure.md) (disclosure ledger), [ADR-0041](ADR-0041-knowing.md) (knowing & slice `b′` book life), [ADR-0043](ADR-0043-their-shoes.md) (their shoes), and [ADR-0044](ADR-0044-closure.md) (closure).

## Why

Fibre grew separate code paths for recognizing and warming to different kinds of entities across different channels:

- **People met in person** used `knownAs`, `regardOf`, and Story/message contacts (`ADR-0029`, `ADR-0036`);
- **Books** used `yours`, `readBefore`, and `regardOfWork` (`ADR-0035`, `ADR-0041` slice `b′`, `2cdad71`);
- **People in stories** were keyed strictly per work (`thread_story_people`, `ADR-0043` row 1), so a recurring historical figure, literary character, or public person encountered across two books — or heard about in conversation and later met in person — started from zero every time (`0` cross-channel feelings in 60 days);
- **Places** tracked separate visit history without sharing familiarity or recognition machinery.

Guy's direction (December 10, 2026): **"Encounters are encounters, regardless of whether they happen in the real world, in the Thread world, or in books or movies; the same way all entities evoke feelings (in their shoes), the same principle is for familiarity."** One code path should carry familiarity, recognition, and feeling for every entity across every channel, with each channel adding only how encounters arrive and which doors they open.

## Decision

### 1. One entity address space across every kind (amending [ADR-0043 §1](ADR-0043-their-shoes.md#1-one-unified-record-of-others-across-every-channel-on-the-people-machinery))

Every entity a Thread can meet, read of, watch, visit, or hear about is addressed in one typed namespace:

| Prefix | Entity kind |
|---|---|
| `thread:` | A persistent Fibre Thread |
| `human:` | A real-world human *(later — visitors, buyers, collaborators)* |
| `work:` | A book, short story, news piece, article, essay, play, discussion, or film |
| `figure:` | A person known only through media or talk (fictional character, historical figure, public person, or third party) |
| `place:` | A real-world or private place |

### 2. One encounter shape and adapter boundary

Every channel projects lived history into **one read-only encounter shape**:

```text
{ entity, channel, depth, tone?, happened? }
```

- **Channels:** `met` · `messaged` · `witnessed` · `read` · `watched` · `heard_of` · `told_about`.
- **Adapters over existing tables (`U1`):** Existing tables (`encounter_story_records`, messages, `thread_reading_sittings`, `thread_engagement_readings`, `thread_story_people`, situation records) remain authoritative and untouched; bounded indexed adapters read them into `encountersOf(...)` with zero behavior change in `U1` and within the existing K5 read bounds (`ADR-0029`, `G5.3`).
- **Disclosure boundary for new telling channels (`ADR-0040`):** When a Thread hears about someone or something in conversation (`told_about` / `heard_of`), **who told whom what** (objective telling provenance) remains in the existing `information_disclosure_records` ledger ([ADR-0040](ADR-0040-disclosure.md)). Any new append-only encounter table records only the listener's **private subjective reading** (`entity`, `channel`, `tone`, `happened`, `sourceRef` / `disclosureRef`), parallel to `thread_story_people` and `thread_engagement_readings`.

### 3. One regard (`regardOfOther` on `encountersOf`) with channel-gated doors

- **Knowing & warmth:** Every encounter contributes its `depth` to `knowing` (accumulating Body level, 730-day half-life, scale `4`) and its `tone` to `warmth` (tracked Body level, rate `0.4 × 2^(−P)` where `P` is `attachment_proximity` persistence) on **one record** per entity.
- **Channel-gated doors (`bondOf` unchanged):**
  - `bondOf` stays `knowing × trust × doors × (1 + ½ warmth)` ([ADR-0036](ADR-0036-social-body.md) R2 / [ADR-0041](ADR-0041-knowing.md) slice `b′`).
  - **`met`** opens the full interpersonal doors (`conversation`, `contact`, `time`, `place`, etc.).
  - **Every other channel** (`read`, `watched`, `heard_of`, `told_about`, `witnessed`) opens **only the `conversation` door (`0.2`)**, keeping characters, works, and heard-of people acquaintance-sized (`max bond ≈ 0.23`) until actually met in person.
- **Safety `trust` & entity-specific boundaries (`ADR-0036`, `ADR-0044`):**
  - Interpersonal wariness (`0.5 × (1 − trust)²`) and social-battery expected-harm drain ([ADR-0036](ADR-0036-social-body.md) S3/R1) remain scoped to direct agent interaction (`thread:`, `human:`) — hearing gossip about a stranger must not inflate real-world safety `trust` or lower social-battery guard before meeting, and unread works or unvisited places never evoke interpersonal wariness.
  - Post-finish 30-day contentment ([ADR-0044](ADR-0044-closure.md)) stays scoped strictly to completable `work:` entities, not people or places.
  - Adding `place:` to `encountersOf` in `U2` must not duplicate existing `presence:place:*` drives or double-count `ADR-0041` `novelty` discoveries.

### 4. One recognition projection (`recognitionOf`), preserving `ADR-0029` epistemology

`recognitionOf` unifies the surface projections previously split across `knownAs`, `yours`, `readBefore`, and place memory, while preserving channel-faithful epistemic boundaries:

- **`ADR-0029` name knowledge holds strictly:** Hearing of a real Thread (`heard_of` / `told_about`) provides reputation/name familiarity in conversation, **never** visual face-to-name recognition on silent arrival. A Thread recognizes a co-present person's name only via an existing relation, an accepted spoken conversation, or a noticed audible `introducesSelf: true` beat (or its own cognition connecting them).
- **Resumable vs. historical work state:** For `work:`, `recognitionOf` keeps active resumable state (`yours`, with `next_byte` / felt pull) distinct from historical recognition (`readBefore`: finished or set aside).
- **Bounded reads:** Every adapter backing `recognitionOf` enforces explicit `LIMIT` bounds matching [ADR-0029](ADR-0029-recognition-and-acquaintance.md) (`12` noticed episodes / `64` shared refs) so unifying recognition never multiplies staging Durable Object row reads (`G5.3`).

### 5. Subjective cross-channel identity (no name matching; append-only links that fade when unborne out)

- **Identity across channels is subjective:** World never links figures by string/name matching (which caused `11.0` units of wrong knowing in the dry run by merging namesakes).
- **Thread-authored links:** When a figure appears in a new work or conversation, the Thread's own cognition (shown its best-known figures, bounded — `6` in the dry run) may link that appearance to a figure it already knows. Links are stored as **append-only, Thread-owned belief records** — historical encounter rows are never rewritten — and a link not borne out by later recognition **fades with a 30-day half-life** (keeping wrong knowing to `0.77` vs. `1.27` unfading and `11.0` by name).
- **Objective World links only where World knows truth:** World links encounters automatically only when World itself attests the identity (a real `thread:` told of in hearsay, or bridged upon a grounded `ADR-0029` introduction after hearing of them).

### 6. Dry-run decisions for [ADR-0043](ADR-0043-their-shoes.md) Row 3 (Hearsay) and Row 4 ("Close to home")

Both mechanisms were tested directly in `npm run dry-run:encounters` (`U0`, Dec 11):

1. **Hearsay (`told_about` — ready for `U2`, *without* trust weighting):**
   - Hearing about a real Thread or figure adds a `told_about` encounter (`depth: 0.5`, `conversation` door `0.2`, faint prior warmth `~0.08`) and may carry a `happened` situation evaluated through [ADR-0043](ADR-0043-their-shoes.md) vicarious feeling.
   - **Trust weighting dropped as decorative:** Weighting hearsay by the listener's `trust` in the teller produced **zero measurable improvement** in the dry run (`68%` right in sign weighted vs. `68%` unweighted; even with untrusted acquaintances actively misreporting 60% of the time, `64%` weighted vs. `64%` unweighted) because most tellers in a small social world are trusted friends. Per Fibre's Vision & Ambition Guard (never ship decorative complexity), **trust weighting is dropped from the build** and explicitly deferred until a larger population with many barely known tellers demonstrates it is causal.
2. **"Close to home" damping easing (ready for `U2`):**
   - When the Thread has lately lived an event in the same urge family (`standing`, `attachment`, `safety`, `mastery`), its recent first-person load (`bodyLevel` deviation, **3-day half-life**) eases vicarious damping smoothly from **`½` toward `1`**:
     $$\text{damping} = 0.5 + 0.5 \times \text{lately}$$
   - Dry-run verified: eases `15` of `62` vicarious moments (`+9%` more felt overall), **never exceeds first-person intensity (`0` moments over first-person)**, and stays steady through 120 days.

### 7. Feeling stays strictly in the Body contract

No new urge family, no new gene, and no parallel feeling store is added. `their shoes` ([ADR-0043](ADR-0043-their-shoes.md)), `missing` ([ADR-0038](ADR-0038-body-levels.md) B3 Dec 8 amendment), `exploration` / curiosity ([ADR-0036](ADR-0036-social-body.md) S5a / [ADR-0041](ADR-0041-knowing.md)), and `closure` ([ADR-0044](ADR-0044-closure.md)) continue to flow exclusively through `core/src/intrinsic-regulation.mjs` and `interoceptive-cognition.mjs`.

## Dry-run evidence (`npm run dry-run:encounters`, Dec 11)

Simulated over **60–120 days × 30 seeds** using the **eight living Threads' actual inherited genes** (`GENES` from `tools/dry-run/their-shoes.mjs`), 2 friends + 3 acquaintances each (with unmet Threads introduced after day 30), 1 sitting/day across 60 works and 40 figures (`14` recurring across works, `6` namesakes), and tellings on a third of meetings (`dry-run-encounters.patch`, `claude/encounters-dry-run.md`):

| Mechanism / Ablation | Closest friend / figure bond | Figures outranking a friend | Cross-channel felt moments (60 d) | Wrong knowing carried | First-meeting hearsay right in sign | Close-to-home eased / over first-person |
|---|---|---|---|---|---|---|
| Row 1 as built (figure per work, no hearsay) | — | — | **`0.0`** | `0.00` | — | `0` / `0` |
| **Unified + Close to home (selected design)** | **`0.95` / `0.23`** | **`0%`** | **`12.4`** | **`0.77`** | **`68%`** (`23%` heard of; warmth `0.08`; `83–86%` after living) | **`15 / 62` (`+9%`) / `0`** |
| Ablate: no door ceiling (`doors = 1.0` for figures) | — | **`45%`** *(fails)* | — | — | — | — |
| Alternative: link by name (namesakes merge) | — | — | — | **`11.0`** *(fails)* | — | — |
| Ablate: wrong subjective link never fades | — | — | — | `1.27` *(worse)* | — | — |
| Ablate: hearsay unweighted by trust (normal / gossip) | — | — | — | — | **`68%` / `64%`** *(matches weighted `68%` / `64%` → trust weighting cut)* | — |

- **Steady at 120 days** with no pinning or bond inflation.
- **Named limitation (honest boundary):** The dry run assumes cognition recognizes a recurring figure it knows when shown `0.8` of the time (and mistakes a shown namesake `0.25` of the time); actual recognition rates must be measured empirically via the reading probe / `world:fast-forward` when `U2` is built.

## Build order

Nothing from this ADR enters the Dec 11, 5 pm AZ bundled staging deploy.

| Slice | Scope | Status |
|---|---|---|
| **U0** | In-vitro dry run (`npm run dry-run:encounters`, `dry-run-encounters.patch`) covering unified encounters, door ceiling, subjective 30-day fading links, hearsay (with/without trust weighting & gossip), and close-to-home damping | **Done (Dec 11, 2026)** |
| **U1** | Behavior-preserving refactor: unify `encountersOf`, `regardOfOther`, and `recognitionOf` over existing tables with bounded indexed reads (`services/world-kernel/src/encounters.mjs`); zero schema change, zero prompt change, all existing tests unchanged | **Built (`5e7c721`, Dec 11, 2026)** |
| **U2a** | **Close to home** (`ADR-0043` row 4): `latelyLivedByFamily` (3-day half-life) easing vicarious damping from `½ → 1` in `core/src/intrinsic-regulation.mjs` and `vicariousMoodMoments`, never past first-person; zero schema/prompt change | **Built (`b2916cd`, Dec 12, 2026)** |
| **U2b** | New channels & mechanisms: append-only Thread-owned subjective `figure:` links (`thread_figure_links`, 30-day fading, `encounter.reading` v9 `story.knownFigures` + `sameAs`), unweighted **hearsay** (`thread_heard_encounters`, `told_about`, preserving `ADR-0029` name epistemology and direct-only `ADR-0036` safety trust — **storage and read path built; telling not yet recorded**), and read-only **`place:`** familiarity (`witnessed` channel) in `encountersOf`. Review fixes landed in `8285401` (weighted fading/hearsay knowing; trust hurt kept separate from `safety_threat`). | **Partially built (Dec 12–14, 2026; hearsay producer pending)** |

## Vision and ambition guard

- **Proves or enables:** One organism-level mechanism for familiarity, recognition, and vicarious feeling across real life, Fibre-world Threads, books, films, places, and hearsay — letting culture and conversation genuinely leak into real-world psyche and first meetings (`12.4` cross-channel felt moments per Thread in 60 days vs. `0` in row 1) without replicating per-channel code.
- **Excluded, with status:**
  - **Hearsay trust weighting:** **deferred** (falsified as **Decorative** in U0 at current population size: `68%` vs. `68%` normal, `64%` vs. `64%` with gossip; extension path stays open on the `disclosureRef` / `teller` provenance once larger populations introduce frequent low-trust tellers).
  - **`watched` film channel:** **deferred** (same entity namespace and encounter shape; arrives with [ADR-0042](ADR-0042-library-service.md) `L-5` screenings). *(`human:` returning-visitor encounters are now built with `K2` on `thread_human_encounters`.)*
  - **Cognition-measured cross-work figure recognition rate:** **deferred to U2** reading probe / `world:fast-forward` measurement (assumed `0.8` in U0).
- **Causal individuality & ablations:** Door ceiling (`0%` vs. `45%` figures outranking friends), subjective fading links (`0.77` vs. `1.27` unfading vs. `11.0` name matching), cross-channel leak (`12.4` vs. `0`), and close-to-home boost (`+9%`, `0` over first-person) are all explicitly tested and falsifiable.
- **No new gene or urge family; no permanent constraints.**

## Not chosen

- **Linking figures by string/name matching:** rejected by U0 (`11.0` wrong knowing from merged namesakes vs. `0.77` with subjective fading links).
- **Giving media or hearsay entities full interpersonal doors:** rejected by U0 (causes figures to outrank real friends in `45%` of Threads vs. `0%` with the `0.2` conversation-door ceiling).
- **Shipping trust-weighted hearsay now:** rejected by U0 as decorative at current cohort scale (`68%` vs. `68%`; `64%` vs. `64%` with gossip).
- **Building a separate hearsay ledger outside [ADR-0040](ADR-0040-disclosure.md):** telling provenance stays in `information_disclosure_records`; only private listener readings live on the encounter side.
- **Mutating historical encounter rows when a Thread links two figures:** violates append-only history; links live as revisable Thread-owned beliefs resolved at read time.
