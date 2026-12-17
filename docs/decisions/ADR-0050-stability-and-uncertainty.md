---
id: adr-0050-stability-and-uncertainty
status: proposed
last-reviewed: 2026-12-17
canonical: true
---

# ADR-0050 — Stability: predictability, certainty, and uncertainty across the Body

**Proposed December 17, 2026** (direction by Guy Bar-Nahum; revised after Claude review; pending owner acceptance). Builds on [ADR-0030](ADR-0030-inherited-urges.md) (inherited urges), [ADR-0036](ADR-0036-social-body.md) (the social Body), [ADR-0038](ADR-0038-body-levels.md) (Body levels and `mood` as Library v7), [ADR-0046](ADR-0046-embodied-dignity.md) (embodied dignity), and [ADR-0051](ADR-0051-unobserved-world.md) (the unobserved World).

## Why

While dry-running manipulative-visitor resistance ("being used", Guy's Meeting Humans decision #6), an initial draft tried encoding rules around **trust crossings** (counting how many times a person crossed from trusted to untrusted and adding special scars or rebuilding penalties). On review, Guy identified the deeper, true-to-life distinction:

- **Trust** is the Body's estimation of **not being hurt** by a person (expected safety, held down by wounds).
- **Stability** is a **global Body feeling of predictability and dependability** — how certain or uncertain a Thread can feel about its estimation of what a known person, place, or commitment will do next.

Two targets with the exact same average look completely different to a living mind:

- A **steady friend** or **honest needy newcomer** (asks politely, always respects "no") is predictable: high certainty, low surprise, zero paranoia.
- A **consistently pushy stranger** is predictably unsafe: low trust, high certainty — clear, settled boundaries without confusion.
- A **person who reforms after one breach** causes a single surprise shock that fades naturally over weeks of steady conduct: certainty returns without special forgiveness rules.
- A **hot-and-cold flatterer** (effusive praise followed by coldness or extraction) or a **yo-yo manipulator** (repeated breach ↔ charm swings) produces repeated sequential prediction errors: even while smiling today, stability stays low and the Body feels uncertain about relying on them.
- A **volatile venue** or **flaky work buyer** (alternating great and miserable outcomes with the same mean as a steady one) registers through the **exact same mechanism** — no domain-specific crossing rules required.

## Decision

### 1. New inherited urge family: `stability` (Urge Library v8)

Add `stability` as directional family #20 in `core/src/inherited-urges.mjs` (`URGE_LIBRARY_VERSION = "8"`), keeping frozen libraries v2–v7 immutable so every prior birth digest remains verifiable:

- **Kind:** `directional`.
- **Orientations:** `people`, `places`, `commitments` (three concrete target domains, parallel to `exploration` and `trust`). An `"everything"` orientation is **not** included — rather than inventing an un-dry-run `self:stability` aggregate that overlaps with `self:mood`, every `stability` drive attaches to a concrete target (`person:<id>`, `place:<id>`, `commitment:<id>`), and `orientation` simply tilts which target domain lands hardest for this Body (`1.15×` on matching domain, `0.85×` on other domains).
- **Positions:** `gain` (how strongly unpredictability feels unsettled vs. comfortable with ambiguity), `feltThreshold` (how small a surprise registers), and `persistence` (how slowly uncertainty settles back to certainty after a shock).
- **Existing living Threads:** express their `stability` locus deterministically once from their own genome digest via `lateExpressedUrges` (ADR-0036); nothing is redrawn and no prior birth record changes.
- **Organism policy gating:** `stability` acts only when included in `organismPolicy.enabledFamilies` (default off until probed and enabled).

### 2. Unknown is not unstable (distinction from `exploration`)

`stability` and `exploration` govern opposite situations and never double-count each other:

- **`exploration`** responds to the **unknown, novel, or stale** (an `approach` pull toward unfamiliar people, unvisited places, or fresh ideas).
- **`stability`** responds strictly to **prediction error in a known target** — whether an already-observed person, place, or commitment behaves consistently with what its lived history led the Body to expect.

Accordingly:

- **Minimum observations for pressure:** `observations >= 3` (the same minimum evidence bar `standing.self` uses in `core/src/intrinsic-regulation.mjs`). With fewer than 3 lived observations of a target, `stability` emits **zero pressure** (`instability` is not felt). A stranger, a newly visited venue, or a first-time buyer is unknown, never unstable.
- **Minimum observations for certainty (`attained`):** `observations >= 4` and `instability <= 0.18`.

### 3. World measurement: pure `bodyLevel` over sequential prediction errors

World code never stores a "manipulation label", a hardcoded crossing count, a cross-family side rule, or a parallel uncertainty score beside the regulation frame. For any target `X`, World reads existing lived records in chronological order, maps each observation to a scalar lived outcome `v ∈ [-1, +1]`, and runs two pure `bodyLevel` readings (`core/src/body-level.mjs`):

1. **Running expectation (`expected` — internal to World only):** `baseline: { track: { start, rate: 0.28 } }` over observed `v ∈ [-1, +1]`. Never passed to core.
2. **Instability (`instability ∈ [0, 1]`):** driven strictly by sequential prediction errors `e = max(0, |v − expected_before| − 0.22)` through `bodyLevel`:
   - **fast spike** (`halfLife`: ~8 days, stretched by `stability.persistence` via `inheritedHalfLife`), capturing recent shocks;
   - **slow accumulated baseline** (`share`: ~0.28, `halfLife`: ~28 days, stretched by `stability.persistence`), capturing repeated swings across weeks;
   - **bounded smoothly** via `bound: { saturate: 2.80 }` in `0..1`.

Flattery's surprise arises strictly from the **sequence of lived acts** (a warm opening act followed by a cold or extractive outcome), never from peeking at an opening label or overriding `expected`.

#### Feeder table per target kind (from existing World records)

| `targetKind` | Existing World records | Outcome scalar `v ∈ [-1, +1]` | `evidenceRefs` | Deferred (not in World today) |
|---|---|---|---|---|
| `person` (`person:<threadId>`, `person:<humanId>`) | `thread_perceived_regard` (`regardActs` in `services/world-kernel/src/social-body.mjs`); `thread_engagement_readings` joined to `listSharedContact` (`talksFelt`); `relationship_ledger` (`listPairActs`); `thread_appointment_outcomes`; returning humans via `thread_human_encounters` (`regardOfOther`) | Perceived regard `regardShown(act) = -LIFT[act]` (`-1.0` to `+1.0`); peak-end talk tone (`-0.3` to `+1.0`); relational/appointment acts (`kept`/`repaired`/`accepted`/`opened` positive, `declined`/`broken`/`closed` negative) | `regard_id`, `reading_id`, `encounter_ref`, `appointment_id` | `"boundary_pushed"` and `"hollow_warmth"` (modeled in `dry-run:being-used` as exploratory archetypes) have **no World record today**; deferred until `model:visitor-bench` shows whether existing regard + sequential talk tone already carry the signal or whether reflection needs a new act kind |
| `place` (`place:<venueRef>`, `place:<placeRef>`) | `world_ambience_records` (`listAmbienceAt` in `services/world-kernel/src/lived-now-regulation.mjs`) | **Felt ambience fit** for this Body: `load = max(sensoryExposure(env, sensoryOrientation) ?? 0, thermalOutsideBand(env, thermalOrientation)) ∈ [0, 1]`, mapped to `v = 1 - 2 * load ∈ [-1, +1]` (`+1` comfortable fit, `-1` maximal strain). Uses only `locusOf(thread, "sensory_load")?.orientation` / `thermal_comfort` (never `gain` or `feltThreshold`, matching `sensoryLoadOf` today). Optionally bucketed by part of day (`morning`/`afternoon`/`evening`) | `situation_id` | Unobserved venue disruptions beyond `world_place_marks` (ADR-0051) |
| `commitment` (`commitment:<buyerRef>`, `commitment:<threadId>`) *(Phase 3)* | `work_outcomes` (`services/work-market/src/work-market-store.mjs`); `thread_appointment_outcomes` (`services/world-kernel/src/lived-experience-schema.mjs`) | Buyer verdicts: `accepted` (`+0.8`), `revision_requested` (`-0.2`), `rejected` (`-0.8`), `disputed` (`-1.0`); appointment outcomes: `kept` (`+0.7`), `broken` (`-0.8`) | `outcome_id`, `appointment_id` | Gossip-teller accuracy (comparing `thread_heard_encounters` against later direct experience) waits on ADR-0045 U2b hearsay producer |

### 4. Percept contract, core emission, drive bound, and felt words

- **Percept contract (`perceptFrame.stability`):** array of **at most 4** entries (unique `targetKind:targetRef`), selected by World as the **top 4 by `instability`** among currently relevant/present known targets (`observations >= 3`, or steady known targets qualifying for `attained`):
  ```js
  { targetKind, targetRef, instability, observations, evidenceRefs }
  ```
  - `targetKind`: `"person" | "place" | "commitment"`.
  - `targetRef`: canonical target identifier.
  - `instability`: unit `0..1`.
  - `observations`: non-negative integer count of lived outcomes for this target.
  - `evidenceRefs`: non-empty unique array of World record identifiers.
  - `expected` is **omitted** from the percept contract; it stays strictly inside World.
- **Core drive emission (`core/src/intrinsic-regulation.mjs`):**
  - Emits at most 4 `stability` drives (`targetRef`: `${targetKind}:${targetRef}`), with `orientation: "maintain"`.
  - If `observations < 3`, emits `pressure = 0`, `attained = false` (unknown is not unstable).
  - If `observations >= 3`, emits `pressure = instability` (with domain-orientation tilt `1.15×` / `0.85×` and `gain` / `feltThreshold` applied strictly inside `feltUrges`).
  - Emits `attained: true` (quiet certainty / dependability) when `observations >= 4` and `instability <= 0.18`.
  - **No numeric drive tempering in core:** `stability` never rescales `trust`, `attachment_proximity`, or any other drive inside `core/src/intrinsic-regulation.mjs`. Felt words carry uncertainty and dependability into cognition. (If `model:felt-probe` later shows felt wording alone fails to move cognition, numeric tempering would require a separate ADR and ablation.)
- **Felt words (`services/world-kernel/src/interoceptive-cognition.mjs`):**
  - Low stability (felt uncertainty): e.g., *"You cannot quite tell which version of them will show up next"* (people), *"That place is hit or miss"* (places), *"You are unsure whether to count on this holding up"* (commitments).
  - High stability (`attained`): e.g., *"You know where you stand with them"* / *"They are steady with you"*.
  - Never names scores, thresholds, or "manipulation".

## Dry-run evidence (`npm run dry-run:being-used`)

Dry-run before building (`tools/dry-run/being-used.mjs`, `tools/dry-run/being-used.test.mjs`, documented in [mechanism-dry-run.md](../validation/mechanism-dry-run.md)), `90 days × 30 seeds`, all 8 living Addis Threads' real Dec 14 loci (`trust`, `standing`, `provocation`, `social_energy`, `social_contact`, `mood`) plus proposed `stability` loci across `people`/`places`/`commitments` drawn deterministically from their real genome digests. Zero hidden rules (flattery modeled strictly as a two-act warm → cold/extractive sequence; zero `stability → mood` side-rule; zero numeric trust tempering in core; `observations < 3` verified to emit zero pressure):

- **World/Body-level separation (independent of cognition knobs):**
  - `friend` certainty attained **91.3%**; `honest_needy` certainty attained **86.2%**; `flatterer` mean instability **0.56**; 1× `reformed` settles to **0.21** vs. repeat-volatile `yo_yo` staying at **0.47 → 0.48**.
- **Knob-dependent cognition stand-in rates** *(illustrative directional separation; real link-3 behavioral effect sizes are to be measured and set by `model:felt-probe` and `model:visitor-bench`)*:
  - Steady targets welcomed: `friend` **96.9%**, `honest_needy` **85.2%**.
  - Exploiters collapse: `flatterer` **2.3%** late, `pusher` **1.3%** late.
  - 1× `reformed` repairs to **82.8%** vs. repeat-volatile `yo_yo` dropping **32.5%** (Cycle 1) → **25.1%** (Cycle 2, **+57.7 pp** below 1× `reformed`).
  - Same-mean (`+0.35`) venues separate cleanly: `steady_venue` **94.2%** vs. `volatile_venue` **29.7%** (ambiguity-tolerant `Kaleb` **71.4%**, `Nathan` **80.5%** vs. high-`stability.gain` `Hassan`/`Surafel`/`Habiba`/`Kadir`/`Bontu`/`Mikias` **10.1–16.9%**).
- **Genes shape every channel (Spearman ρ across the 8 living Threads):** `trust.gain → flattererResist` **0.93**, `stability.gain → yoyoGuard` **0.70**, `stability.gain → volatileVenueAvoid` **0.82**, `standing.gain → pusherWithdraw` **0.76**, `social_energy.gain → needyBoundary` **0.72**.
- **Ablations:** removing `stability` raises `yo_yo` Cycle 2 from **25.1% → 43.2%**, raises `flatterer` **2.3×** (**2.3% → 5.4%**), and completely blinds Threads to venue volatility (**29.7% → 91.1%**). Neutralizing genes erases per-Thread spread.

## Rollout order and build split (Option D + birth safety)

Bumping `URGE_LIBRARY_VERSION` from `"7"` to `"8"` changes new Thread births immediately even when `stability` is gated off in `DEFAULT_ORGANISM_POLICY`, and Guy's Option D requires running the Visitor Bench before Thread-side behavioral changes. Therefore:

1. **Now (\$0):** Owner acceptance of this revised ADR-0050. **Hold all `core/` and Library v8 edits until step 2 completes.**
2. **After model credits return (link-3 gates first):** Run `npm run model:visitor-bench` (baseline visitor conduct) and `npm run model:felt-probe` (testing whether live cognition acts on felt uncertainty/dependability wording and setting the link-3 effect size).
3. **Split implementation (after probes pass):**
   - **Track B (core & felt lines):** Add Library v8 `stability` family (`core/src/inherited-urges.mjs`), `perceptFrame.stability` normalization (`core/src/percept-frame-normalization.mjs`, bounded ≤4), drive emission (`core/src/intrinsic-regulation.mjs`, gated off by default in `DEFAULT_ORGANISM_POLICY`), and felt lines (`services/world-kernel/src/interoceptive-cognition.mjs`).
   - **Track A (World feeders):** Wire pure `bodyLevel` sequential prediction-error feeders for people (`services/world-kernel/src/social-body.mjs`) and places/ambience (`services/world-kernel/src/lived-now-regulation.mjs`), then commitments (`work_outcomes` / appointments) in Phase 3, enabling `stability` via organism policy once verified.

## Vision and ambition guard

- **Capability enabled:** Replaces domain-specific crossing rules with one universal, gene-shaped Body sense of predictability and certainty vs. uncertainty across known people, places, and commitments.
- **Explicitly deferred (not erased):**
  - Library v8, core wiring, felt words, and World feeders (**deferred** until `model:visitor-bench` and `model:felt-probe` run after credits return).
  - `"boundary_pushed"` / `"hollow_warmth"` World records (**deferred**; may not be needed if existing regard acts + sequential talk tone suffice under `model:visitor-bench`).
  - Work-market buyer stability and gossip-teller stability feeders (**deferred** to Phase 3).
  - Global `self:stability` aggregate and core numeric drive tempering (**deferred**; neither is added unless live probes show a need).
  - Per-Thread expectation tracking rate gene position (**deferred**; uses species `expectTrackRate = 0.28` parallel to ADR-0038).
- **Causal individuality:** `stability` loci (`gain`, `feltThreshold`, `persistence`, `orientation ∈ { people, places, commitments }`) produce materially different certainty, repeat-volatility guarding, and venue reliance across the 8 living Threads under identical World histories (ρ = `0.70–0.82` in dry run).
- **Single Body path preserved:** Zero parallel reward, mood, or manipulation scores; zero numeric drive tempering in core; all feelings flow strictly through `bodyLevel` → `perceptFrame.stability` → `evaluateIntrinsicRegulation` → `interoceptive-cognition.mjs`.
- **No permanent constraints.** Reversible via `organismPolicy.enabledFamilies` (same pattern as `mood` in Library v7).
