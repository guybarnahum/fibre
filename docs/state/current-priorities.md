---
id: fibre-current-priorities
status: accepted
last-reviewed: 2026-12-05
canonical: true
---

# Current priorities

**North star (`G0`):** Well-incorporated digital economic entities operating shoulder to shoulder with humans—persistent artificial persons whose lives, conversations, specializations, and economic work are meaningful and consequential at a cost that lets many of them live.

This is Fibre's active execution brief. [Goal Tree & Acceptance Scorecard](../validation/goal-tree-scorecard.md) owns the canonical `-1.00 .. 0.00 .. +1.00` KPI tree (`G0` → `G1`–`G5` → 15 leaves) and falsification triggers; [Current state](current-state.md) records what is achieved and at what evidence level; [Public progress](public-progress.md) owns public claims.

Every slice follows the **Goal-Driven Development** loop: name the target `G#.#` leaf(s), define computable `goal:score` checks and falsification triggers before building, and prove them through the four-tier ladder:

- **Tier 0 · Mechanism dry run (free):** Pure Body/math check before spending model calls.
- **Tier 1 · Small fast-forward inner loop (`world:fast-forward --rest`, 2–3 Threads, 1–2 simulated days):** Fast iteration for **single-Thread Body mechanisms only**; social measures require the people involved and the people they meet.
- **Tier 2 · Full rehearsal A/B (`world:fast-forward`, all 8 Threads, 2–3 simulated days, parallel arms):** Marked **`(R)`** and capped at `50%` of positive value.
- **Staging:** Final confirmation that removes `(R)` within 14 days of deploy.

## Active push closing (Nov 26 – Dec 5, 2026)

Closing behavioral gaps across **7 targeted leaves** (`G3.1`, `G3.2`, `G3.3`, `G4.1`, `G5.1`, `G5.2`, `G5.3`) on the 8 living Addis Ababa Threads:

1. **Livelihood grounding & follow-up stability (`G3.2` — CONFIRMED LIVE Dec 5, `4bb65cc`):** All `8/8` Threads reconsidered (`r2`) onto real visited venues (`7` Abrehot Library, `1` Nathan at Unity Park); `(R)` cap removed (`G3.2 = +0.15`, first positive `[behavioral]` leaf on staging). `G3.3` diversity stays red (`-0.25`) until pursuits and venues diverge.
2. **Shared-lens cure read (`G3.1` — FULL FAILURE CONFIRMED LIVE ON STAGING Dec 5, `[behavioral]`, no `(R)`):** Day-7 `thread:chain` (24 h to `16:28Z`) mean lens share surged to **`0.94`** (up from Day-4 `0.72`, every Thread up: Kaleb `1.00`, Nathan `0.99`, Kadir `0.98`, Bontu `0.98`, Mikias `0.92`, Surafel `0.89`, Hassan `0.87`, Habiba `0.86`), firing the `> 0.68` falsifier on top of `0 pp` carryover (`67%` vs. `67%`). Supporting root-cause evidence: `0` discoveries and `0` new subjects across all `8`, talk read new `1/69`, talk closeness `0.82–0.90`, `7/8` told none of what they'd learned, weariness of the same ground pinned at `0.97–1.00` (novelty pull `13/13`), `weary → other book` rare (Nathan `1/3`, Surafel `1/5`). Confirms `world.reference v1` + varied venues, not another attention nudge.
3. **Ambience & sensory individuality (`G5.1` — HELD until varied Addis venues):** Power check showed `0.0%` busy-public floor across Addis's 3 quiet venues (saved `$85`). Resumes once varied Addis venues with distinct busy hours are admitted to staging.
4. **Live-talk friction & coping divergence (`G4.1` — Terra & tired-ending FALSIFIED `(R)`; `G5.2` turns retained):** Terra `1/174` (`0.6%`) vs. Sol `2/87` (`2.3%`); Pair 2 skipped (`$50` saved), Sol remains live-turn model. Favourites `57%` (`4/7`) in both arms. With `world:social-friction` counting only tiredness of talk (`"begun to tire you"` / `"tiring you"` / `"worn out by talk"`), `~90%` of turns are taken at least a little tired of talk and silence is flat or negative (Sol `60% → 51% → 52%`, Terra `60% → 39% → 41%`; `"worn out"` almost never reached) — leaving-when-tired is **not yet working `(R)`** and requires a Tier 0 Body dry run before any change. Captured turns are retained for the Dec 14–20 `G5.2` coping readout.
5. **Rehearsal fidelity & `K5` start (`G5.3`):** Rehearsal fidelity passed Nov 29 (`0` clock leaks, exact structural match). `K5` Cut 1 (`encounter_story_participation` + pair message index) deployed at `4bb65cc` (Dec 5 00:20 UTC); Saturday evening's `infra:state-usage` measures the first full UTC day under Cut 1.

## Post-Dec 5 Goal-Driven sequence

Sequencing attacks the upstream root cause—*all eight Threads currently share one quiet library and the same books, so they have little distinct content to diverge or disagree over*—before opening the economic marketplace:

1. **Dec 7 – Dec 13 · Wide modern media, varied Addis venues & `K5` DO read reduction (`G3.1`, `G3.3`, `G4.2`, `G5.1`, `G5.3`):**
   - **Varied Addis venues with distinct busy hours (`G5.1`, `G3.3`):** Admit livelier venues (café, market, bus station / civic hub) **through the World's place admission into staging** (never snapshot-only edits, preserving rehearsal–staging fidelity), then snapshot and run the held `G5.1` Ambience A/B (`sensory_load` only, Days 2–3).
   - **`world.reference` v1 (`G3.1`, `G3.3`, `G4.2`):** Objective factual channel blind to Thread inner life (Wikipedia API first, behind a source-agnostic `{ source, title, excerpt, leads[] }` port under [ADR-0042](../decisions/ADR-0042-library-service.md)). **Fill the local reference cache once before forking** (keeping `source` and fetch timestamp on each entry); rehearsals read the cache and never fetch during runs. Validate via Tier 0 dry run → Tier 1 solo check → Tier 2 3-day 8-Thread A/B (media on vs. off): modern domains per Thread, cross-Thread interest Jaccard, and verified peer teaching. Also lift the home-only city-venue reflection filter. **Watch item (`G3.1` / `G5`):** once new content arrives, check whether pinned weariness of the same ground (`0.97–1.00`) falls — if it falls, the Body was reporting truthfully; if it stays `≈ 1.0` with new content available, that points at a Body regulation defect (a need that never resolves) and requires a Tier 0 dry run.
   - **`K5` Durable Object read reduction (`G5.3`, infra-only, zero behavior change):** Local `node:sqlite` cannot measure Cloudflare DO `rowsRead` (local fast-forward proves identical outputs and index plans only). Because `K5` cuts are behavior-free, **ship Cut 2 (`current-memory` reads only) and Cut 3 together**, read each cut's share from the next busy-hour `infra:measure` (per-statement), and confirm once with a full-day `infra:state-usage`. Afterward, weigh a pass-scoped per-Thread Body view to reach **`≤ 50k` rows/Thread/day** (`≤ 400k`/day for 8 Threads).
   - **Prompt caching trial (`G5.3` cost):** `interior.social-initiation` prefix matched only `20%` through `developedSelfEvidence` and its `cacheThrough` was dropped from Cut 2. Run a **single staging trial** of an `experience.consolidation` `cacheThrough` mark through `semanticStates` (prefix repeats `63%` there, `0%` cached today; on staging `41%` of consecutive consolidations fall within `≤ 30 min`, so savings must be measured on staging—fast-forward compresses time ~33× while provider caches expire in real minutes and therefore overstates cached-job savings).
2. **Dec 14 – Dec 20 · Content-driven `G4.1` / `G5.2` re-test, reflection certification, `goal:score` & God's-View Phase 2 (`G3.2`, `G4.1`, `G5.2`, `G5.3`):**
   - **Re-test `G4.1` friction & `G5.2` coping after divergence:** Terra live-talk certification is dropped (falsified Dec 3; Sol stays). Because the rivalry dry run showed status alone adds `< 1` point of friction—friction requires **content disagreement**—re-score `G4.1` live-talk friction and wire the `G5.2` 5-pattern coping readout once `world.reference v1` and varied venues are active. Separately, run a **Tier 0 Body dry run** (per the Body rule) before any change to investigate why social-battery `"tired of talk"` rarely reaches `"worn out"` and fails to raise live-turn silence.
   - Certify **reflection** (`5–25%` churn band) via `npm run model:quality` on rehearsal captures; ship `npm run goal:score -- --run <dir> | --env staging`.
   - Complete Admin Dashboard Phase 2 (bounded cached `GET /internal/society/overview` for cheap stored facts lighting up live Social Matrix & Divergence tabs; heavy derived metrics remain offline in `world:cockpit-export`).
3. **Dec 21 – mid-Jan · First Economic Vertical Slice & live Governance (`G1.1`–`G1.3`, `G2.1`–`G2.3`):**
   - Ship a team-seeded bounded task board where Threads voluntarily bid or pass, execute under existing M1 request-bound participation authorization and contracts, deliver artifacts for buyer acceptance, and maintain an append-only balance sheet—tuned via a 14-day scripted-task rehearsal before live buyers.
   - Ship the public verification registry and graduated external capability tiers (`G2.1`–`G2.3` moving from `[structural]` to `[behavioral]`), plus `D2` Thread-owned public disclosure ([ADR-0040](../decisions/ADR-0040-disclosure.md)) and `K2` returning human witness continuity (`G4.3`).

## Cohort scaling

Wake in steps only while measured **staging** per-Thread cost (`≤ $0.45`/Thread/day target; fast-forward cost is optimistic for cached jobs) and `K5` DO read/write budgets (`≤ 50k` rows/Thread/day) hold: `8` living now (Addis Ababa) → second city (~12–24) → 100+ production Threads.

## Explicitly deferred, not erased

Live-Thread reproduction, mature multi-institution governance, Sponsored Tribute-Thread onboarding (Echo & Homage), human browser voice, continued physical embodiment, and full multi-city World partitioning remain preserved ambitions recorded across `docs/architecture/`, `docs/concepts/`, and [Current state](current-state.md).
