---
id: adr-0050-stability-and-uncertainty
status: proposed
last-reviewed: 2026-12-17
canonical: true
---

# ADR-0050 — Stability: predictability, certainty, and uncertainty across the Body

**Proposed December 17, 2026** (direction by Guy Bar-Nahum; pending owner acceptance before adding Library v8 to `core/src/inherited-urges.mjs`). Builds on [ADR-0030](ADR-0030-inherited-urges.md) (inherited urges), [ADR-0036](ADR-0036-social-body.md) (the social Body), [ADR-0038](ADR-0038-body-levels.md) (Body levels and `mood` as Library v7), and [ADR-0046](ADR-0046-embodied-dignity.md) (embodied dignity).

## Why

While dry-running manipulative-visitor resistance ("being used", Guy's Meeting Humans decision #6), an initial approach tried encoding rules around **trust crossings** (counting how many times a person crossed from trusted to untrusted and adding special scars or rebuilding penalties). On review, Guy identified the deeper, true-to-life distinction:

- **Trust** is the Body's estimation of **not being hurt** by a person (expected safety, held down by wounds).
- **Stability** is a **global Body feeling of predictability and dependability** — how certain or uncertain a Thread can feel about its estimation of what a person, place, buyer, or commitment will do next.

Two targets with the exact same current average look completely different to a living mind:

- A **steady friend** or **honest needy newcomer** (asks politely, always respects "no") is predictable: high certainty, low noise, zero paranoia.
- A **consistently pushy stranger** is predictably unsafe: low trust, high certainty — clear, settled boundaries without confusion.
- A **person who reforms after one breach** causes a single surprise shock that gradually fades over weeks of unbroken steady conduct: certainty returns naturally.
- A **hot-and-cold flatterer** (effusive praise before an ask, coldness when declined) or a **yo-yo manipulator** (repeated breach ↔ charm cycles) produces repeated large prediction errors: even while smiling today, stability stays low and the Body feels uncertain about relying on their apparent warmth.
- A **volatile venue** or **flaky work buyer** (alternating great and miserable outcomes with the same mean as a steady one) registers through the **exact same mechanism** — no domain-specific crossing rules required.

## Decision

### 1. New inherited urge family: `stability` (Urge Library v8)

Add `stability` as directional family #20 in `core/src/inherited-urges.mjs` (`URGE_LIBRARY_VERSION = "8"`), keeping frozen libraries v2–v7 immutable so every prior birth digest remains verifiable:

- **Kind:** `directional`.
- **Orientations:** `people`, `places`, `commitments`, `everything` (matching `mood`'s global scope in Library v7).
- **Positions:** `gain` (how strongly unpredictability feels unsettled vs. comfortable with ambiguity), `feltThreshold` (how small a surprise registers), and `persistence` (how slowly uncertainty settles back to certainty after a shock).
- **Existing living Threads:** express their `stability` locus deterministically once from their own genome digest via `lateExpressedUrges` (ADR-0036); nothing is redrawn and no prior birth record changes.
- **Organism policy gating:** `stability` acts only when included in `organismPolicy.enabledFamilies` (default off until probed and enabled).

### 2. World measurement: one pure `bodyLevel` over lived prediction errors

World code never stores a "manipulation label", a hardcoded crossing count, or a parallel uncertainty score beside the regulation frame. For any target `X` (a person, place, buyer, or teller), World computes two pure `bodyLevel` readings (`core/src/body-level.mjs`) from existing lived records:

1. **Running expectation (`expected`):** `baseline: { track: { start, rate } }` over observed lived outcomes `v ∈ [-1, +1]` (for people: reciprocity, respected boundaries, slights, boundary pushes, hollow warmth; for places: ambience/comfort; for work buyers: fair acceptance vs. arbitrary rejection).
2. **Instability (`instability`):** driven by each meaningful surprise `e = max(0, |v − expected_before| − noiseFloor)` through `bodyLevel`:
   - **fast spike** (`halfLife`: ~8 days, stretched by `stability.persistence` via `inheritedHalfLife`), capturing recent shocks;
   - **slow accumulated baseline** (`share`: ~0.28, `halfLife`: ~28 days, stretched by `stability.persistence`), capturing repeated swings across weeks;
   - **bounded smoothly** via `bound: { saturate }` in `0..1`.

Every single-rupture shock fades cleanly as steady observations (`e = 0`) follow; repeated reversals accumulate in the slow baseline without any crossing-threshold logic.

### 3. Regulation core (`core/src/intrinsic-regulation.mjs`) and felt words

- **Percept input:** `perceptFrame.stability` carries World-measured target records `{ targetKind, targetRef, instability, expected, observations, evidenceRefs }` (`targetKind ∈ { "person", "place", "commitment" }`).
- **Core drive emission (`evaluateIntrinsicRegulation`):**
  - Emits a `stability` drive per target (`targetRef`: `person:<id>`, `place:<id>`, `commitment:<id>`) with `pressure = instability` (scaled inside `feltUrges` by the Thread's `stability` locus `gain`, `feltThreshold`, and orientation match).
  - Emits `attained: true` (quiet certainty / dependability) when `observations >= 4` and `instability <= 0.18`.
  - **Global appraisal effect (parallel to `moodTinted`):** high felt uncertainty toward a target naturally tempers how strongly cognition leans on positive estimates for that target (felt as unsettledness / hedging), while leaving `trust` strictly as expected safety.
- **Felt words (`services/world-kernel/src/interoceptive-cognition.mjs`):**
  - Low stability (felt uncertainty): e.g., *"You cannot quite tell which version of them will show up next"* (people), *"That place is hit or miss"* (places), *"You are unsure whether to count on this holding up"* (commitments).
  - High stability (`attained`): e.g., *"You know where you stand with them"* / *"They are steady with you"*.
  - Never names scores, thresholds, or "manipulation".

## Dry-run evidence (`npm run dry-run:being-used`)

Dry-run before building (`tools/dry-run/being-used.mjs`, `tools/dry-run/being-used.test.mjs`, documented in [mechanism-dry-run.md](../validation/mechanism-dry-run.md)), `90 days × 30 seeds`, all 8 living Addis Threads' real Dec 14 loci (`trust`, `standing`, `provocation`, `social_energy`, `social_contact`, `mood`) plus `stability` loci drawn deterministically from their real genome digests:

- **Zero paranoia on steady people:** `friend` engaged **97.2%** (**90.7%** certainty); `honest_needy` (asks often, always respects "no") welcomed **86.4%** (**86.5%** certainty).
- **Exploiters collapse:** `flatterer` **0.7%** late (`instability 0.56`); `pusher` **0.4%** late.
- **Single breach vs. repeat volatility (zero crossing rules):** `reformed` (1 breach → 60 d steady respect) settles to `instability 0.20` and repairs cleanly to **82.1%**; `yo_yo` (breach ↔ charm swings) stays at `instability 0.47–0.48`, dropping from **32.6%** (Cycle 1) to **23.2%** (Cycle 2, **+58.9 pp** below 1× `reformed`).
- **Global beyond trust (two venues with identical `+0.35` mean, differing only in volatility):** `steady_venue` relied on **94.5%** vs. `volatile_venue` **25.2%** (`Habiba`/`Kadir`/`Bontu`/`Surafel`/`Hassan`/`Nathan` **10.4–13.6%** vs. ambiguity-tolerant `Mikias` **60.9%**, `Kaleb` **70.9%**).
- **Genes shape every channel:** `trust.gain → flattererResist` ρ = **0.93**, `stability.gain → yoyoGuard` ρ = **0.69**, `stability.gain → volatileVenueAvoid` ρ = **0.95**, `standing.gain → pusherWithdraw` ρ = **0.75**, `social_energy.gain → needyBoundary` ρ = **0.77**.
- **Ablations (all 7 load-bearing):** removing `stability` nearly doubles `yo_yo` Cycle 2 (**23.2% → 45.4%**), raises `flatterer` **7.4×** (**0.7% → 5.2%**), and completely blinds Threads to venue volatility (**25.2% → 90.9%**).

## Rollout sequence (after owner acceptance)

1. **Core & Library v8:** Add `stability` family to `core/src/inherited-urges.mjs` (`URGE_LIBRARY_VERSION = "8"`), normalize `perceptFrame.stability` in `core/src/percept-frame-normalization.mjs`, emit drives in `core/src/intrinsic-regulation.mjs` (gated off by default in `DEFAULT_ORGANISM_POLICY`), and add felt lines in `services/world-kernel/src/interoceptive-cognition.mjs`.
2. **Link-3 cognition probe (once model credits return):** Measure with `npm run model:felt-probe` and `npm run model:visitor-bench` whether live cognition acts on felt uncertainty wording before enabling in staging.
3. **World feeders (incremental):** Wire pure `bodyLevel` prediction-error feeders for people (`services/world-kernel/src/social-body.mjs`), venues (`world_ambience_records`), and work buyers (`services/work-market`), enabling `stability` via organism policy once probed.

## Vision and ambition guard

- **Capability enabled:** Replaces domain-specific crossing rules with a universal, gene-shaped Body sense of predictability and certainty vs. uncertainty across people, places, and commitments.
- **Explicitly deferred (not erased):**
  - Live cognition wiring and staging enablement (**deferred** until owner accepts this ADR and `model:felt-probe` / `model:visitor-bench` measure link 3).
  - Work-market buyer stability and gossip-teller stability feeders (**deferred** to Phase 3 after people and venue feeders).
  - Meta-learning of per-Thread expectation tracking rate (**deferred**; uses a single species `expectTrackRate` until staging data earns a gene position, parallel to ADR-0038).
- **Causal individuality:** `stability` loci (`gain`, `feltThreshold`, `persistence`, `orientation`) cause materially different certainty, hedging, repeat-volatility guarding, and venue reliance across the 8 living Threads under identical World histories (ρ = `0.69–0.95` in dry run).
- **Single Body path preserved:** Zero parallel reward, mood, or manipulation scores; all feelings flow strictly through `bodyLevel` → `perceptFrame` → `evaluateIntrinsicRegulation` → `interoceptive-cognition.mjs`.
- **No permanent constraints.** Reversible via `organismPolicy.enabledFamilies` (same pattern as `mood` in Library v7).
