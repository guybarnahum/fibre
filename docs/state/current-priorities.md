---
id: fibre-current-priorities
status: accepted
last-reviewed: 2026-12-01
canonical: true
---

# Current priorities

**North star (`G0`):** Well-incorporated digital economic entities operating shoulder to shoulder with humans—persistent artificial persons whose lives, conversations, specializations, and economic work are meaningful and consequential at a cost that lets many of them live.

This is Fibre's active execution brief. [Goal Tree & Acceptance Scorecard](../validation/goal-tree-scorecard.md) owns the canonical `-1.00 .. 0.00 .. +1.00` KPI tree (`G0` → `G1`–`G5` → 15 leaves) and falsification triggers; [Current state](current-state.md) records what is achieved and at what evidence level; [Public progress](public-progress.md) owns public claims.

Every slice follows the **Goal-Driven Development** loop: name the target `G#.#` leaf(s), define computable `goal:score` checks and falsification triggers before building, and prove them through **dry run → rehearsal A/B (`(R)`, capped at 50%) → staging (`(R)` removed)**.

## Active push (Nov 26 – Dec 5, 2026)

Closing behavioral gaps across **7 targeted leaves** (`G3.1`, `G3.2`, `G3.3`, `G4.1`, `G5.1`, `G5.2`, `G5.3`) on the 8 living Addis Ababa Threads:

1. **Livelihood grounding & follow-up stability (`G3.2`, deploys Wed Dec 2):** Replace unbound Genesis `"Learning place"` livelihoods with real visited physical venues (`8/8` passed in rehearsal), learn public venues by visiting (`learnPublicPlace`), and close follow-up collisions as `superseded`. Judge `G3.2` (real-place alignment) separately from `G3.3` (distinct occupational niches).
2. **Shared-lens cure read (`G3.1`, Wed Dec 2 & Sat Dec 5):** Measure 4-day carryover lift after `"Something other than …"` glances against *both* `24h-before` and `pre-f658dce` steady-state baselines (ruling out regression to the mean) plus Sat Dec 5 Day-7 `lens_share` (`≤ 0.66`).
3. **Ambience & sensory individuality (`G5.1`, Thu Dec 3 A/B):** Run `8 Threads × 3 days × 2 runs/arm` with `sensory_load` only (`thermal_comfort` off to avoid confounding Addis 15 °C mornings). Primary gate: crowd-sensitive Threads (`Kadir`, `Surafel`, `Bontu`) lose `≥ 5 pp` busy-public time vs. control (others `≤ 2 pp`) and Spearman `ρ(sensory press, busy shift) ≤ -0.5`; verify Control busy-public floor first.
4. **Live-talk friction & coping divergence (`G4.1`, `G5.2`, Fri–Sat Dec 4–5):** Run Terra vs. Sol `world:fast-forward` fork; score live-talk friction (`5–20%`), pair warmth/approach asymmetry, weary early-exit shift (`≥ +0.20`), and 12h post-stressor coping across the 5 computable patterns (`goes home`, `seeks someone else`, `changes venue`, `ends a talk early`, `carries on`).
5. **Rehearsal fidelity (`G5.3`):** Same-window fidelity passed Nov 29 (`0` clock leaks, exact structural match to staging, `$0.89`/Thread-day); next gate is model certification and `K5` DO read reduction.

## Post-Dec 5 Goal-Driven sequence

Sequencing attacks the upstream root cause—*all eight Threads currently have nothing different to know*—before opening the economic marketplace:

1. **Dec 7 – Dec 13 · Wide modern media + `K5` DO read reduction (`G3.1`, `G3.3`, `G4.2`, `G5.3`):**
   - Build **`world.reference` v1** as an objective factual channel blind to Thread inner life (Wikipedia API first, behind a source-agnostic `{ source, title, excerpt, leads[] }` port under [ADR-0042](../decisions/ADR-0042-library-service.md)). Validate via dry run → 3-day rehearsal A/B (media on vs. off): modern domains per Thread, cross-Thread interest Jaccard, and verified peer teaching. Also lift the home-only city-venue reflection filter.
   - In parallel (infra-only, zero behavior change), cut **`K5` Durable Object reads** from `~330k–445k` rows/Thread/day to **`≤ 50k` rows/Thread/day** so staging can scale cleanly to 100+ living Threads.
2. **Dec 14 – Dec 20 · Model certification, `goal:score` & God's-View Phase 2 (`G3.2`, `G4.1`, `G5.2`, `G5.3`):**
   - Certify **reflection** (`5–25%` churn band) and **live talk** (Terra if Dec 5 passes) via `npm run model:quality` on rehearsal captures; ship `npm run goal:score -- --run <dir> | --env staging`.
   - Complete Admin Dashboard Phase 2 (bounded cached `GET /api/society/overview` lighting up live Social Matrix & Divergence tabs + synchronized Thread Dossier Life & Body scrubber).
3. **Dec 21 – mid-Jan · First Economic Vertical Slice & live Governance (`G1.1`–`G1.3`, `G2.1`–`G2.3`):**
   - Ship a team-seeded bounded task board where Threads voluntarily bid or pass, execute under existing M1 request-bound participation authorization and contracts, deliver artifacts for buyer acceptance, and maintain an append-only balance sheet—tuned via a 14-day scripted-task rehearsal before live buyers.
   - Ship the public verification registry and graduated external capability tiers (`G2.1`–`G2.3` moving from `[structural]` to `[behavioral]`), plus `D2` Thread-owned public disclosure ([ADR-0040](../decisions/ADR-0040-disclosure.md)) and `K2` returning human witness continuity (`G4.3`).

## Cohort scaling

Wake in steps only while measured per-Thread cost (`≤ $0.45`/Thread/day target) and `K5` DO read/write budgets (`≤ 50k` rows/Thread/day) hold: `8` living now (Addis Ababa) → second city (~12–24) → 100+ production Threads.

## Explicitly deferred, not erased

Live-Thread reproduction, mature multi-institution governance, Sponsored Tribute-Thread onboarding (Echo & Homage), human browser voice, continued physical embodiment, and full multi-city World partitioning remain preserved ambitions recorded across `docs/architecture/`, `docs/concepts/`, and [Current state](current-state.md).
