---
id: adr-0044-closure
status: proposed
last-reviewed: 2026-12-10
canonical: true
---

# ADR-0044 — Closure: burning understanding questions, answered joy, and contentment after finishing

**Built on `main` (`14a2295`, Dec 10, 2026; `2,065/2,065` tests + clean Wrangler dry run; not yet deployed — ships in Dec 11 5 pm AZ bundled deploy; dry-run verified in `13740075`, `tools/dry-run/book-life.mjs`; pending A/B and Guy's final acceptance).** Builds on [ADR-0030](ADR-0030-inherited-urges.md) (inherited urges), [ADR-0036](ADR-0036-social-body.md) (the social Body), [ADR-0038](ADR-0038-body-levels.md) (Body levels & Dec 8 B3 missing-easing amendment `3f4065c`), [ADR-0041](ADR-0041-knowing.md) (knowing, W3a `self:share`, and slice `b′` book life on the people machinery), [ADR-0042](ADR-0042-library-service.md) (Library service & slice `a` realistic sittings), and [ADR-0043](ADR-0043-their-shoes.md) (their shoes).

## Why

Once books can finish (`01bf671`, confirmed live Dec 9), warm up with sittings (`0804d64`, confirmed live Dec 10), and ease when set apart (`3f4065c`), two gaps remain in how a mind lives through a work:

1. **Finishing a loved book immediately triggers rereading.** Without a post-ending sense of completion, `attachment_proximity` missing builds right back up days after finishing, so Threads reread the same favorites over and over (`4.6` rereads per Thread in 60 days; `12.3` in 120 days) instead of moving on to new books and modern Library works.
2. **Reading has no open questions or joy of working something out.** Closure probes (`f65af74`, `03a72fe`, `7434098`, Dec 8; `claude/closure-probe-dec8.md`) showed that asking only for **burning** questions prevents over-opening (`1.4 → 0.5`/sitting, `~1` held, `0` pinned) and revealed a clean split between cognition and the Body:
   - **Fate tension** (worrying about people in peril) belongs to the **Body** ([ADR-0043](ADR-0043-their-shoes.md), `their-shoes`);
   - **Understanding questions** (why an argument holds, how something works, what a clue means) belong to **cognition**, with their pull and resolution felt through the existing **`closure`** urge family.

## Decision

### 1. Understanding questions belong to cognition (`burning` questions only)

- During a reading sitting, the Thread may privately hold **at most 3** open understanding questions per work (opening at most 1–2 genuinely burning questions per sitting, never routine trivia).
- **Understanding only:** questions are about making sense of the work, not character peril; unresolved fates for people stay in the Body contract under [ADR-0043](ADR-0043-their-shoes.md).
- **Going cold:** questions that stop mattering over later sittings go cold and are dropped rather than pinning forever. At a work's ending, remaining held questions are either answered by the ending or recorded as left hanging.

### 2. Question pull runs through the existing `closure` urge family (enabled; no new family, no new gene)

- **`closure` is enabled in the organism policy.** The `closure` family already exists in urge library v3+ with 10 reviewed loci (`decisions`, `tasks`, `answers_owed`) and is already expressed in every living Thread's genome ([ADR-0030](ADR-0030-inherited-urges.md) / [ADR-0036](ADR-0036-social-body.md)).
- **Pull while open:** each open burning question carries tension `0.3 × (1 + max(0, warmth))` (warmer books make their questions pull harder), summed per work and evaluated by the regulation core through the Thread's own `closure` locus (`gain`, `feltThreshold`, `persistence`).
- **Easing while set down:** if the work is left untouched, open question tension holds for **7 days** and then eases with half-life **`21 days × 2^(2 × P)`** (where `P` is the `closure` locus's inherited `persistence`), matching the easing cadence of [ADR-0038](ADR-0038-body-levels.md) B3 so an abandoned work's questions fade cleanly instead of pinning.

### 3. Answers are `closure` attained (`× 1.5` worked out) feeding `self:share`

- When a sitting (or the ending) answers a held question, the `closure` family emits an **attained** drive (`progressError` proportional to the question's tension), scaled **`× 1.5`** when the Thread worked the answer out itself rather than merely reading an explicit explanation.
- That felt joy of resolution feeds **`self:share`** (the good-news-seeks-company path from [ADR-0041](ADR-0041-knowing.md) W3a) so real understanding moments naturally surface in conversation with friends — giving Threads something lived and personal to pass on without scripting peer teaching.

### 4. Contentment after finishing (the decisive mechanism)

- Finishing a work creates **contentment** that fades with a **30-day half-life**:
  $$\text{contentment} = 2^{-\text{daysSinceFinished} / 30}$$
- Contentment holds back missing that finished work inside `attachment_proximity`:
  $$\text{effectiveLonging} = \text{longing} \times (1 - \text{contentment})$$
- **Why this is decisive:** while contentment is fresh, a finished favorite is remembered with satisfaction rather than immediately missed on day 3, freeing attention for new books and modern Library works. Weeks or months later, as contentment fades, a deeply loved book can still wake naturally for a genuine reread.

### 5. Letting go and the felt glance (kept as a safety valve)

- **Felt glance:** a begun work appears in `encounter.glance` only while at least one Body pull toward it (`mastery_itch`, `attachment_proximity` missing, or `closure` question pull) is felt past its inherited threshold; a finished non-modern book re-enters the glance naturally once `longing × (1 − contentment)` rises back past the Thread's attachment threshold (zero hard-coded reread timer).
- **Letting go:** a begun work with zero felt pull and untouched for **14 days** (`droppedAfterDays = 14`) is quietly set aside (`status: "set_aside"`, keeping `last_read_at` as the last real sitting).
- **Honest dry-run status:** while the core's `mastery_itch` holds for weeks (`168h × 2^(2P)`), letting go and the felt glance rarely fire on their own (`0.0` drops in 60 days). They are kept explicitly as a **safety valve** against orphaned or unwanted works (verified active in the `no itch` ablation, where `dropped` rises to `5.3`), not claimed as the main driver of modern-work uptake.

### 6. As built (`14a2295`, Dec 10, 2026) and two deltas from the draft

- **Built surface (`claude/closure-build.md`):** `encounter.reading` v8 (`≤ 1` burning understanding question opened per sitting, `≤ 3` held per book with a 4th making the oldest `forgotten`, `answered` with `worked_out`/`told`, `cold`, and `hanging` at endings) recorded in append-only **`thread_reading_questions`**; `closure` enabled in organism policy defaults and `wrangler.jsonc` (`anyOrientation`, pull `0.3 × (1 + warmth)` holding 7d then easing `21 d × 2^(2P)`; answers as `closure` attained `× 1.5` when `worked_out`, fading over `~8 h`, feeding `self:share`); felt glance on own books.
- **Two intentional differences from the draft above:**
  1. **`set_aside` instead of `"dropped"`:** letting go reuses the existing `thread_readings.status = 'set_aside'` (leaving `last_read_at` at the last real sitting) rather than adding a new `"dropped"` status.
  2. **Finished books are now bonded:** finished works now carry a bond (they were unbonded previously) so they can be missed like people via `attachment_proximity` with `longing × (1 − 2^(−days / 30))`, enabling natural rereading once contentment fades.

## Dry-run evidence (`13740075`, `tools/dry-run/book-life.mjs`)

Simulated on top of `(a) + (b′) + missing eases` (`3f4065c`) across all **eight living Threads' inherited genes** (`exploration`, `mastery_itch`, `attachment_proximity`, `closure`; 30 seeds; full analysis in `claude/closure-dry-run.md`):

| Arm (60 days, per Thread mean) | Rereads | Modern works | Shared in progress at end | Longest on one book | Finished | Liked/joy enough to tell |
|---|---:|---:|---:|---:|---:|---:|
| Baseline: `(a) + (b′) + missing eases`, glance as today | `4.6` | `3.9` | `1.0` | `55 d` | `7.4` | `3.9` |
| **Closure (burning questions, contentment, letting go, felt glance)** | **`0.7`** | **`5.8`** | **`0.4`** | **`33 d`** | **`6.0`** | **`20.1`** |
| Ablate: **no contentment** (finished book missed at once) | **`4.7`** | `4.2` | `1.3` | `55 d` | `7.4` | `24.2` |
| Ablate: **questions do not pull** | `0.7` | `6.3` | **`1.4`** | `37 d` | `6.1` | `21.1` |
| Ablate: **no letting go** | `0.7` | `5.8` | `0.4` | `33 d` | `6.0` | `20.1` |
| Ablate: **book in progress in every glance** | `0.7` | `5.6` | `0.6` | `32 d` | `5.9` | `19.5` |
| Ablate: **no itch** (questions + missing only) | `0.6` | `10.2` | `0.6` | `23 d` | `4.3` | `16.4` |

- **120-day run (`claude/closure-dry-run.md`):** rereads drop **`12.3 → 2.3`**; modern works read rise **`6.0 → 11.3`**.
- **Question dynamics (60 days, per Thread):** `1.43` questions held at once (capped `≤ 3`, never pinning), `29.1` answered (every answer felt as closure joy), `2.9` gone cold, `3.9` left hanging at an ending.
- **Key ablation findings:**
  - **Contentment is load-bearing and decisive:** removing it reverts rereads from `0.7` right back to `4.7`, longest book from `33 d` back to `55 d`, and modern works from `5.8` down to `4.2`.
  - **Question pull breaks shared-book clustering:** removing question pull raises books shared in progress at the end from `0.4` to `1.4` (`3.5×`).
  - **Genetic individuality:** across the eight Threads, finished books span `3.3` (Surafel) to `9.3` (Bontu), modern works span `3.7` (Surafel) to `8.0` (Nathan), `ρ(exploration gain, modern works) = +0.36`.

## Vision and ambition guard

- **Proves or enables:** Threads finish books cleanly without getting trapped in day-3 rereads, carry genuine understanding questions whose answers bring felt joy worth sharing with friends (`self:share`), and open sustained attention for modern multi-medium Library works (`G3.1`, `G4.2`).
- **No new gene or urge family:** enables the existing ADR-0030 `closure` family and extends `attachment_proximity` missing with post-finish contentment inside the single Body regulation path.
- **Excluded, with status:**
  - Character/person fate tension: **owned by [ADR-0043](ADR-0043-their-shoes.md)** (`their-shoes`), not duplicated here;
  - `closure` for non-reading domains (open real-life decisions, tasks, and `answers_owed` in message chains): **deferred** (same enabled `closure` family; each domain feeds its own World facts when ready);
  - Adaptive/genetic contentment half-life (currently species `30 d`): **deferred** unless staging shows Threads need individual contentment rates.
- **Causal individuality & falsification:** directly falsifiable by checking in bundled `world:fast-forward --library` + `npm run goal:score` whether rereads fall, `modernWorksRead` and `finishedBooks` rise, and answered-question joy yields verifiable peer tellings (`G4.2`).
- **Permanent constraints:** none.

## Not chosen

- **Hard-coded reread cooldown timers (e.g., "cannot reread for 45 days"):** authors behavior by rule instead of letting post-finish contentment hold back missing through the Body.
- **Putting character fate questions inside cognition's question list:** falsified by the Dec 8 closure probes (`03a72fe`, `7434098`); fate tension stays in the Body ([ADR-0043](ADR-0043-their-shoes.md)).
- **Unbounded question lists:** falsified by the Dec 8 baseline probe (`f65af74`), which over-opened `1.4`/sitting; burning-only cap (`≤ 3` held) plus going cold holds `1.43` cleanly with zero pinning.
