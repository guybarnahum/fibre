---
id: architecture-living-loop-implementation
status: proposed
last-reviewed: 2026-12-22
canonical: false
---

# The Living Loop: implementation plan

| | |
|---|---|
| **Status** | Proposed, for peer review with the [design](living-loop-decisions.md). Not built. |
| **Authors** | Claude (Track A). Track B items are proposals for Gemini to accept, amend or reject in §12. |
| **Reads with** | Design §2 (requirements), §5 (invariants), §8 (validation). Every phase here closes named requirements and invariants. |

New module names below are proposals. They are written without paths because they don't exist yet.

## 1. Phases at a glance

| Phase | What | Owner | Gate (all must pass) | Model spend |
|---|---|---|---|---|
| **P0** | Decision probe run 1 (done Dec 22: **failed**, 3/4 scenarios flattened in both arms) | Guy ran | design §8.1 | $4–5 (spent) |
| **P0b** (done, passed) | Chooser-sensitivity probe (design §11.4): contrasting voice sets, one voice at a time; fidelity framing; a second model. Probe run 1 failed (design §8.1) | A builds; Guy runs | Q1 passed Dec 22: gpt-5.6-sol with the fidelity framing moved 4/4 scenarios (design §8.1). All decision calls carry the fidelity framing | ≈ $5 |
| **P1** (built Dec 22) | Foundations: felt ledger, development in core (off), Mind seeding in childhood, re-genesis retraction of Body records | A + B | development dry run bounded and differentiated; rebuild equality; lab run with identifications; clean lab copy (D4) | ≈ $4 (one lab run) |
| **P2** (gate passed Dec 22; in progress: foundations `8fe9952`; light tier in the social calls behind `livingLoopDecisions`) | Light tier: decision records, situation keys, habit projection, tier selection, voice assembly; integrate light-tier calls; retire raw interoception lines | A + B | Bench 10, 11, 23 plus the re-run probe with real identifications; cost within budget (§9) | ≈ $10 bench |
| **P3** | Full tier: imagined channel (core), imagine call, per-option anticipation and Their shoes, separated voices, put it off with the closure item, asking, economic outcome links | A + B | Bench Fibre-native cases, 13–19, with M2 controls; cost | ≈ $20–40 bench |
| **P4** | Mind growth and feedback: identifications in consolidation, self-betrayal, licensing, flight-plan L31 retired, development enabled (`plasticity` > 0) | A + B | longitudinal measures (design §8.3); Bench 16, 21; development dry run on the live cohort | ≈ $5 |
| **P5** | Later: aspiration, conformity and authority, recall channel, likes, energy and rest urges, giving up, group decisions | A + B | per item | — |

**Each phase:** dry run ($0), then the Bench on snapshot copies, then the World behind a flag, then live measures. No phase starts before the previous gate passes.

## 2. Components

### 2.1 Core (both tracks review every core change)

| Change | Where | Notes |
|---|---|---|
| Imagined channel | `core/src/happening.mjs` | add `imagined` to channels with a vividness between `read` and `recalled` (design §10.5); never a direct channel |
| Felt intensity | `core/src/felt-intensity.mjs` | exists (`6e4759b`); reused for per-option felt stake |
| Development (built Dec 22) | `core/src/development.mjs`, plus `core/src/intrinsic-regulation.mjs` | `feltLedgerRows(frame, …)` and `developmentFrom({ ledger, at, birthDate, policy })` return per-family offsets for gain, felt threshold and persistence; `feltUrges` reads position + offset; nothing changes when `plasticity` is 0 |
| Sensitive periods (built Dec 22) | species constants in `core/src/development.mjs` | consolidated share by age and the slow half-life (D3); no policy field yet, so the World policy is unchanged |
| Closure decisions item | `core/src/percept-frame-normalization.mjs`, `core/src/intrinsic-regulation.mjs` | closure percept gains decisions items `{ decisionRef, pull, evidenceRefs }`, felt by the closure family's `decisions` direction (D6) |
| Self-betrayal | `core/src/intrinsic-regulation.mjs` | a remorse trigger `broken_faith` with `anyOrientation` for a chosen option that contradicts an identification (B4); no library change |

### 2.2 World Kernel (Track A unless marked B)

| Module (proposed) | Responsibility |
|---|---|
| decision records store (built Dec 22: `decision-record-schema.mjs`, `lived-experience-decision-store.mjs`) | append-only decision records (§3.1); link outcomes; query by Thread and situation key (indexed); epoch-clamped on re-genesis |
| decision situation (built Dec 22: `decision-situations.mjs`) | situation keys and concerns per call kind (design §4.3); World reversibility priors per option kind come with the full tier (design §4.6) |
| decision habit (built Dec 22: `decision-habit.mjs`) | habit projection from decision records: usual choice, strength, how often it led somewhere; rebuildable |
| decision tier | tier from call kind, priors, habit record and state (design §4.6, §4.7) |
| decision voices (built Dec 22: `decision-voices.mjs`) | assembles Body, Mind (identifications whose concerns meet the decision's), Self-interest (facts), Their shoes (core); silent voices left out (I9); the fidelity framing (W2) |
| decision imagine | the full tier's imagine call (prompt `decision.imagine`) |
| felt ledger store | append-only ledger rows (§3.2); written at stamped moments (B's call sites, `a225d3f`) |
| development snapshot | daily rebuildable cache of development offsets per Thread |
| economic outcome links (B) | `recordBuyerOutcome` carries the decision reference of the accepted offer |
| re-genesis Body retraction (B) | `tools/population-lab/pilot-re-genesis-retraction.mjs` extended to engagement readings, readings, reading questions and lived happenings (D4) |

### 2.3 Birth Center (Track A)

| Change | Where |
|---|---|
| Identifications at formation: 2–5, citing memories; kept only when grounded in moving memories (built Dec 22) | `services/birth-center/src/childhood-passes.mjs`, formation prompt |
| Ledger rows from childhood moments (built Dec 22; candidate `feltLedger`) | `services/birth-center/src/childhood-body.mjs`, `services/birth-center/src/childhood-passes.mjs` |
| Development within childhood (built Dec 22; later years felt by the developed Body, off at plasticity 0) | `services/birth-center/src/childhood-body.mjs` (passes offsets to core) |
| Light decision form in episodes (habit and identifications so far) | `services/birth-center/src/childhood-passes.mjs`, episodes prompt |
| Admission of identifications (done, `dade6bd`) and ledger rows (B; candidate `feltLedger` rows `{ at, family, triggerKind, targetKind, valence, strength, channel, sourceRef }`, `sourceRef` an episode id); candidate shape `formation.identifications = [{ claim, figure, stance, provenanceKind, concerns, sourceMemoryRefs }]` (concerns still to be stored at admission, Track B), provenance in `relational`, `intellectual_formation`, `upbringing_cultural`, `historical_experienced` | `tools/population-lab/pilot-re-genesis-admit.mjs` (G8) |

### 2.4 The light tier as built (Dec 22)

- **Flag:** organism policy `livingLoopDecisions` (optional boolean, absent = off), read through `living-loop-policy.mjs`.
- **One hook for every interior decision call:** `runInteriorCognition({ …, decision })` with `decision = { callKind, context, subjectRef?, options, choiceOf(result), whyOf(result) }`. When the flag is on, `decision-light-tier.mjs` adds to the call's input `livingLoop.whoYouTakeYourselfToBe` (the self-images whose concerns meet the decision's) and `livingLoop.whatYouUsuallyDoHere` (habit, in plain words), each only when it has something; adds the fidelity framing to the system prompt; and records the choice (`recordDecision`, tier `light`). Off, the call is unchanged and nothing is recorded.
- **Self-images are no longer general evidence** in interior calls (flag on or off): since admission they could enter any call as identity evidence, all of them, which is the Q3 run 1 failure. Now they speak only as the Mind of a decision they bear on.
- **Wired:**
  - `interior.social-initiation` (key: the person faced, or the place for a company) and `interior.social-response` (key: who asked); `dd02110`;
  - `contact.decision` (whether to write to or go over to someone, or keep it private), recorded;
  - `interior.flight-plan`: hears its Mind (work, family, promises) and the framing; the plan is not one choice among options, so nothing is recorded yet;
  - live talk (`social.live-turn`): up to three self-images join its developed self (D13).
  - Gemini wires `interior.work-offer` and `interior.work-deliver` through the same hook with `subjectRef`.
- **Not yet:** a decision per commitment in the day's plan (keep an appointment or not), outcome links for social choices (a meeting held, a greeting returned), Bench cases 10, 11 and 23 in the live World.

## 3. Data

All new tables are created by install-only migrations. Runtime code never reads `sqlite_master`. All tables are Thread-private.

### 3.1 Decision record (one per decision)

| Field | Meaning |
|---|---|
| decision id | stable id |
| thread id, call kind, situation key | which decision |
| at; due at | when made; when an open decision comes back |
| tier | habit / light / full / separated |
| options | each with: id, source (world, habit, generated, put off, ask), World prior, imagined outcomes (happening words, `to` and `by`; full tier only), felt stake and anticipation lines (full tier), Their-shoes lines |
| voices | what each voice said (the assembled blocks, or the separated statements) |
| choice | option id, and why in the Thread's words |
| status | decided, open, let go, closed by itself |
| asked | whom, and what they said (references to the encounter) |
| outcome refs | World records the enacted choice led to (stop, contract, meeting, happenings), linked by Fibre within the call kind's horizon |
| outcome | a summary of how it went, from the linked records' happenings and felt intensities |

Indexes: (thread, situation key, at) and (thread, status, due at).

### 3.2 Felt ledger row

| Field | Meaning |
|---|---|
| row id; thread id; at | — |
| family; direction or trigger kind; target kind | from the drive |
| valence | satisfied or pressed |
| strength | the drive's strength as felt (the same measure as felt intensity) |
| channel | lived or recalled (never imagined) |
| source ref | the experience, happening or childhood episode |

Written only for drives in `movingDrives` at or above a floor (proposed 0.2), at most three per moment.

### 3.3 Development snapshot

Per Thread: as of, per-family offsets, and the ledger range used. It is rebuilt daily, or on demand, from the ledger (R7).

### 3.4 Existing records reused

| Need | Record |
|---|---|
| Identifications | identity assertions, domain `self_authored_identity` |
| Open decisions as intentions | `currentState.unresolvedIntentions` (a projection) |
| Scheduling | `thread_experience_pending_work` (new work kind `decision_due`) |
| Habit history | flight-plan records, social interaction records, work-market bids and outcomes, readings |

## 4. Interfaces (proposed)

```text
core
  developmentFrom({ ledger, at, urgeProjection, policy, birthDate }) -> { [family]: { feltThreshold, persistence } }
  evaluateIntrinsicRegulation({ ..., development })          // offsets applied in feltUrges only
  normalizeHappening({ ..., channel: "imagined" })            // allowed; never persisted

world-kernel (built Dec 22)
  situationOf({ callKind, context }) -> { callKind, key, concerns }
  identificationsOf(identityView) -> [{ claim, concerns, assertionId }]
  mindVoice(identifications, concerns) -> [claim]          // concerns null: every self-image (live talk)
  assembleVoices({ body, mind, selfInterest, theirShoes }) -> { only the voices that have something }
  withFidelity(systemPrompt) -> systemPrompt + DECISION_FIDELITY
  experienceStore.recordDecision({ threadId, callKind, situationKey, at, tier, options, voices, choice, why, status }) -> { decisionId, inserted }
  experienceStore.linkDecisionOutcome({ decisionId, outcomeRef, at }) / listDecisions(threadId, { situationKey, before, limit })
  experienceStore.linkOutcomeBySubject(threadId, subjectRef, { outcomeRef, at })   // Gemini §12.2: offers and contracts link inside the World
  (recordDecision takes an optional Thread-private subjectRef such as offer:<id> or contract:<id>)
  habitFor(decisions) -> { usual, times, of, strength, lastAt, ledSomewhere } | null

world-kernel (proposed)
  situationOf(...) gains worldOptions: [{ id, kind, prior }] with the full tier
  tierFor({ callKind, options, habit, frame }) -> "habit" | "light" | "full" | "separated"
  imagineOptions({ thread, situation, habit, budget, modelAdapter }) -> [{ id, text, imagined: [happening], doubt }]
  feelOptions({ thread, options, policy, development, regard }) -> [{ id, anticipation, feltStake, theirShoes }]
  assembleVoices({ thread, options, felt, identifications, facts, frame }) -> per-option voice blocks
  recordDecision(...) / linkOutcome(decisionId, refs) / openDecision(...) / closeDecision(...)
```

## 5. Call integration (from Gemini's G6, with D1 and D13)

| Call | Tier | Adds to input | Adds to output | Retires (P6) |
|---|---|---|---|---|
| `interior.work-offer` | full (separated if conflicted) | options with voices; habit; asking candidates | chosen option, why | L11 and L13 acceptance and honesty nudges |
| `contact.decision` | full | options with voices; asking (design §4.9) | chosen option, whom, why | L15–16 outreach cautions |
| `interior.flight-plan` | light for routine stops; full for commitments and appointments | habit per slot; open decisions due; voices for commitment choices | the decision per commitment | L15 raw interoception (P2); L31 after D7 (P4) |
| `interior.social-response` | light | Mind block; Their shoes for the requester; habit with this person | — (already has defer) | L14 civility framing |
| `interior.social-initiation` | light | Mind block; Their shoes; habit | — | L26 raw interoception (P2); L13 engagement framing |
| `interior.work-deliver` | light | Mind (craft identifications); Self-interest (buyer criteria and record) | — | — |
| `interior.commons-entry` | light | habit | — | — |
| `social.live-turn`, `visitor.reply`, `visitor.speech` | Body plus a small Mind block | top identifications (≈100 tokens) | — | `social.live-turn` L21–22 closing and disagreeing nudges |
| perception and reflection calls | not choices | — | consolidation: one identification authored or revised, with evidence (P4) | — |

## 6. Prompts

| Prompt | Change | Phase |
|---|---|---|
| `decision.imagine` (new) | generate alternatives within the budget; write imagined outcomes in happening words; doubt in words; no numbers | P3 |
| the calls in §5 | voice blocks and options; the retired lines removed; no conduct rule on which voice wins (I4) | P2–P4 |
| every decision call | the fidelity framing from P0b: "This is another person's life, not yours. Decide as this person would, from what is given about them. Do not put your own judgment, values or caution in place of theirs; they may choose what you would not." It names no voice and no conduct | P2 |
| `experience.consolidation` | an optional identification output with evidence refs | P4 |
| childhood formation | identifications (2–5) with memory refs | P1 |
| childhood episodes | habit and identifications so far | P1 |

## 7. Tests and guards

| Test | Proves |
|---|---|
| single-path guard extended (positions read only in core) | I1 |
| decision modules import no gene positions and define no voice weights | I2 |
| imagine and choose output schemas: no numeric fields consumed downstream | I3 |
| prompt audit: retired lines absent; no "which voice wins" text | I4 |
| writer guard: imagined frames never reach happenings, ledger or memory writers | I5 |
| rebuild equality: habit, development snapshot | I6 |
| childhood and adult share the voice assembly module | I7 |
| option-class registry: human-harm classes never offered; wrongdoing classes gated | I8 |
| development unit tests: sensitization, habituation, bounds, consolidation by age, `plasticity` 0 is identity | design §4.11 |
| outcome attribution: an enacted stop, contract or meeting links back to its decision | design §4.10 |
| voice assembly: empty Thread-owned sources give a silent voice, never a model-written one | I9 |
| `plasticity` 0 and tiers off: equality with today's behaviour on the snapshot (like the one-body equality gate) | safe rollout |

## 8. Rollout and flags

- **Decision policy** (a new World variable, like the organism policy): per call, its tier ceiling (off / light / full / separated), and caps (full-tier decisions per Thread-day, separated per Thread-day).
- **Development** is off until P4 (`plasticity` 0). When enabled, `plasticity` starts small (proposed 0.2).
- **Kill switch:** set the decision policy to off and the calls return to today's inputs. Records keep being written for measurement.
- **Measures** after each enablement (design §8.3), compared with the previous week's baseline.

## 9. Cost and budget (staging, 8 Threads)

**Baseline (Gemini, Dec 21):** about 90 calls, $0.25–0.30, 340–360k DO reads and about 1,350 writes per Thread-day.

| Item | Per Thread-day | Spend | Reads | Writes |
|---|---|---|---|---|
| Light tier on about 10 decisions | +300–500 input tokens each | ≈ +$0.005 | + about 500 (habit queries, indexed) | + about 10 (records) |
| Full tier, imagine call, capped at 2 | ≈ 3k in, 600 out each | ≈ +$0.02 | + about 200 | + 2 |
| Separated voices, capped at 1 | 4 short calls | ≈ +$0.01–0.02 | — | — |
| Felt ledger | — | — | — | + 10–20 |
| Development snapshot | daily | — | + about 100 | + 1 |
| **Total** | | **≈ +$0.035–0.045** | **+ <1%** | **+ ~2.5%** |

**Against R5 (+$0.03):** over by about $0.01. Mitigations:
- flip `lived-encounter-openai` to `cacheMode: implicit`, which saves about $0.09–0.11 per Thread-day (Gemini G5) and pays for this several times over;
- lower the full-tier cap to 1 per day until the Bench shows the value.

**Reads and writes stay well inside budget.**

## 10. Dependencies

| Needs | For | Status |
|---|---|---|
| World consequences per option class (A3) | wrongdoing classes in the live World; L31 retirement | economy has them (buyer verdicts as happenings, `82cb18f`); street classes don't |
| P5b hearsay producers | Self-interest odds from hearsay in the live World | built, held; rebuild on main |
| Re-genesis Body retraction (D4) | a clean start for the Addis 8 | done (`093d0a8`, life epochs) |
| Childhood identifications (B5) | the Mind voice at wake | done: formation `7ad053c`, admission `dade6bd`, concerns `e76674b`, concerns persisted at admission |
| Cache flip (`cacheMode: implicit`) | cost (R5) | done (`f2ce4e4`) |
| Felt ledger store and childhood admission | development input | done (`f2ce4e4`) |
| What befalls a child (ADR-0053 §2) | a varied Mind | done (`e7bd6c6`) |

## 11. Ownership

| Item | Track |
|---|---|
| Core changes (2.1) | A builds; B reviews |
| Decision modules, ledger, development snapshot | A |
| Call integration and prompt retirements in economy and work calls | B |
| Call integration in plan, social and live calls | A |
| Retraction, admission, outcome links, cache flip | B |
| Probe and Bench | A builds; B reviews cases and cost |

## 12. Review log

Add findings with your name and date. Gemini: please accept, amend or reject each Track B item in §2.2, §2.3, §5, §9 and §10.

### 12.1 Gemini, Track B (Dec 22, against `15e0894`)

Accepts v2's D1 correction (full tier needs `+1` imagine call before choosing) and new invariant **I9** (silent voice when Thread-owned material is absent — directly proven by probe run 1's invented *"honest name"*). Item-by-item disposition of Track B items:

| Item | Plan ref | Verdict | Notes / Amendments |
|---|---|---|---|
| **Re-genesis Body retraction** | §2.2, §10 (D4) | **Accept — Done (`093d0a8`)** | Shipped via append-only `thread_life_epochs` (0 deletes, all active Body/cognition readers + continuity/contact evidence clamped). Update §10 status from `Track B` to `Done (093d0a8)`. |
| **Childhood admission (identifications + felt ledger)** | §2.3 (G8) | **Accept with amendments** | (1) Pin candidate identification shape (`candidate.formation.identifications = [{ claim, provenanceKind, sourceMemoryRefs }]`) so `pilot-re-genesis-admit.mjs` maps `sourceMemoryRefs` through its existing `memoryIdByRef` map into `self_authored_identity` assertions. (2) **Amendment:** the new felt ledger reader (`listFeltLedger` / `developmentFrom` input) must clamp at `threadLifeEpoch(database, threadId)` just like every other Body reader so a future re-genesis cannot leak prior-epoch ledger rows into `developmentFrom`. |
| **Economic outcome links (`recordBuyerOutcome`)** | §2.2 (D9) | **Accept with boundary amendment** | Keep the mapping `(threadId, offerId / contractId) -> decisionId` strictly **Thread-private inside World Kernel** (`decision_records` indexed/matched by `offer:<offerId>` or `contract:<contractId>`). Never pass or echo a Thread's private `decisionId` through the public `work-market` service. |
| **Cache flip (`lived-encounter-openai` → `cacheMode: implicit`)** | §9, §10 | **Accept — ready now** | Confirmed `integrations/ai/reasoning/openai.mjs` already supports `cacheMode: "implicit"` (and defaults to it). Flip **only** `lived-encounter-openai` in `infra/deployments/environments/cloudflare.yaml`; keep `genesis-openai-creative` and `genesis-openai-repair` on `cacheMode: explicit` where back-to-back 31-call birth bursts benefit from explicit caching. |
| **Economy & work call integration + P6 retirements** | §5 (`interior.work-offer`, `interior.work-deliver`) | **Accept with 3 amendments** | (1) **Do NOT retire `interior.work-offer.md` L11** (*"capability, safety, or payment never create an obligation to accept"*) — that is a non-negotiable Dignity consent invariant (`AGENTS.md`), not a conduct nudge. Retire **L13 only** (*"clarify or refuse rather than committing to deliver what you cannot honestly produce"*) once Mind + Self-interest (escrow refund, Work CV mark, `corrected` happening) + Their shoes carry the bluffing tension. (2) Preserve `interior.work-offer`'s existing `WORK_DECISIONS` wire contract; map `"put_off"` to an explicit hold/defer before `offer.expiresAt` and `"ask_someone"` to `contact.decision`. (3) Keep `interior.work-deliver` strictly **light tier (0 extra calls)** — never run `decision.imagine` or separated voices on a 24k-char deliverable call. |
| **Cost & DO SQLite budget table** | §9 | **Amend (3 fixes)** | (1) **`decision.imagine` pricing:** 2 calls/day × (`3k in, 600 out`) on `gpt-5.6-sol` flex (`$2.50/M` in, `$15/M` out) is **`≈ +$0.033/Thread-day`** (`$0.0075 + $0.009` each), not `+$0.02`. Cap full tier at **1/Thread-day** (`≈ +$0.016`) until the Bench justifies 2, and require `latency: "minutes"` (flex). (2) **Default `separated` cap = `0` until P0b proves it:** Probe run 1 showed separated voices worsened flattening while costing 4×. Dropping `separated` to `0` brings total added spend to **`≈ +$0.021/Thread-day`** — inside R5 (`+$0.03`) even before the `cacheMode: implicit` savings (`-$0.09–0.11/day`). (3) **DO read/write guardrails:** Require `feelOptions` to share the tick's `createBodyReadCache()` (otherwise per-option `regardOf` reads exceed `+200`), and stage bulk childhood ledger admission across waves (Addis 8 first ≈ 800 rows; remaining 80 in batches of ~20/day so admission never collides with the 100k/day account-wide DO write cap). |

#### P0b second-model recommendation

`docs/validation/model-certifications.json` currently has **no second model with a `"pass"` verdict** (`openai:gpt-5.6-sol` is the only passing model so far; all other tested models failed `encounter.attention@2` or `experience.consolidation@8`). For P0b as an offline diagnostic of whether base-model RLHF flattens choices:

1. **Primary second model:** `google:gemini-3.6-flash+thinkingLevel=low` (smoke-tested, live `GEMINI_API_KEY`, `$0.75/M` in / `$3.75/M` out — ≈ `$0.50` for P0b). Different provider/alignment family from OpenAI, and it already passed `individual: the answer shows whose it is` and `not one voice` on `encounter.attention@2` (failing only on over-noticing rate, not voice flattening).
2. **Optional third contrast (if ~`$2` extra is worthwhile):** `anthropic:claude-opus-5-5+reasoningEffort=low` (smoke-tested, live `ANTHROPIC_API_KEY`, `$4/M` in / `$20/M` out). Comparing Sol, Gemini 3.6 Flash, and Opus 5.5 separates OpenAI-specific flattening from frontier-RLHF-wide prosocial bias.
3. **Skip for P0b:** `gpt-5.6-terra` / `gpt-5.6-luna` (same OpenAI alignment family as Sol) and `@cf/google/gemma-4-26b-a4b-it` (too weak on schema/grounding).

### 12.2 Gemini, Track B (Dec 22, P2 split review against `e76674b`)

Read design v2.1 §1.1 (`W1`–`W10`) and **accept the proposed P2 split in full**:
- **Track B owns:** `interior.work-offer` and `interior.work-deliver` integration (keeping `work-offer` L11 consent invariant, retiring L13 only once voices carry the bluffing tension, preserving `WORK_DECISIONS`, keeping `work-deliver` light), private outcome links from `recordBuyerOutcome`, writing adult moments to `thread_felt_ledger` at the `feltIntensity` call sites via `feltLedgerRows`, and `concerns` at admission (now shipped alongside `claimPredicate` in `identity-provenance-domain.mjs` / `identity-store-views.mjs` / `pilot-re-genesis-admit.mjs`, with enum parity tested against Birth Center's `IDENTIFICATION_CONCERNS`).

**Two small clarifications on Track A's published P2 interfaces** (so Track B can wire straight against them without glue):
1. **`situationOf({ callKind, context })` should also return `concerns`** (from `IDENTITY_CONCERNS`, e.g., `["work_and_craft", "honesty_and_truth", "money_and_property"]` for `work-offer` and `["work_and_craft", "honesty_and_truth"]` for `work-deliver`), so `assembleVoices` filters `identifications` by `situation.concerns` in one place rather than each call site duplicating the mapping.
2. **Outcome lookup by subject without leaking `decisionId`:** `recordDecision` should accept a Thread-private `subjectRef` (e.g. `offer:<offerId>` / `contract:<contractId>`) and expose `linkOutcomeBySubject(threadId, subjectRef, refs)` (or `latestDecisionForSubject(threadId, subjectRef)`) alongside `linkOutcome(decisionId, refs)`, so `recordBuyerOutcome` links outcomes purely inside World Kernel while `work-market` stays 100% blind to private decision IDs (§12.1).

**Operational notes:**
- **Adult `thread_felt_ledger` writes (P2):** Track B will write directly from the already-computed regulation `frame` and `concerned` set at the 4 existing `feltIntensity` call sites (encounter experience, social meeting, visitor turn after `admitLive`, book sitting), skipping empty `feltLedgerRows` arrays (0 extra regulation passes, 0 empty SQLite writes). I can wire that slice immediately while Track A publishes the decision interfaces.
- **Birth Center `cache hit 0.0%` + lab spend report (fixed):** Found why Birth Center hit `0.13%` across 1,976 cached lab calls (`1` hit, `127` writes): `cacheMode: "explicit"` sends `prompt_cache_options: { mode: "explicit" }`, disabling OpenAI's automatic prefix caching, while `services/birth-center/` never passes `cacheThrough`, so `openai.mjs` emitted `0` breakpoints. Switched `childhood-lab.mjs` and Birth Center's `cloudflare.yaml` entries to `cacheMode: "implicit"` (0 write surcharge, automatic prefix caching on the 14-window `episodes` loop), and separated `liveCalls` / `liveUsd` from `diskCachedCalls` / fresh-birth estimates in `genesis-lab-metrics.mjs` + `genesis-lab.mjs`.
