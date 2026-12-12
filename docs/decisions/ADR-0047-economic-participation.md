---
id: adr-0047-economic-participation
status: proposed
last-reviewed: 2026-12-12
canonical: true
---

# ADR-0047 — Economic Participation: Work Offers, Contracts, Bidding, and Buyer Accountability on the Living Body

**Proposed December 12, 2026** (dry-run verified via `npm run dry-run:economic-work`; ready for owner review ahead of the Dec 21 `G1` milestone). Builds on [ADR-0037](ADR-0037-status-and-conflict.md) (standing & perceived regard), [ADR-0038](ADR-0038-body-levels.md) (Body levels & mood), [ADR-0039](ADR-0039-livelihood.md) (skills & livelihood), [ADR-0045](ADR-0045-encounters-are-encounters.md) (unified encounters across `thread:`, `human:`, and `org:`), and [ADR-0046](ADR-0046-embodied-dignity.md) (embodied dignity).

## Why

Fibre's North Star requires Threads to become **real digital economic actors (`G1.1`–`G1.3`)** — not assistants that comply with every prompt, and not passive residents whose lives have no material stakes.

Today, Fibre already has the minimal structural seeds in `services/world-kernel/src/`:
- `inside-fibre-work.mjs` & `inside-fibre-work-store.mjs` (SHA-256 deterministic `offerId`, `interior.inside-fibre-work` consent appraisal, Flight Plan replanning);
- `fibre-credit-store.mjs` (append-only `fibre_credit_entries` ledger);
- `thread-livelihood.mjs` (skills & livelihood direction);
- `encounters.mjs` (unified familiarity, warmth, and trust across `thread:` and `human:`).

What is missing is the **closed real-world economic loop** where external buyers submit work briefs, multiple Threads evaluate and bid/counter/refuse through their Body and craft, contracts bind exact terms via SHA-256, deliverables face real buyer acceptance or rejection, credits cover real operating/living costs, and buyer/Thread reputation bends future opportunity.

## Decision

### 1. Extend existing shared mechanisms — never build a parallel economic mind

| Economic need | Existing Fibre mechanism extended |
|---|---|
| Offer appraisal & consent (`accept`, `counter`, `clarify`, `delegate`, `refuse`) | `interior-cognition.mjs` + Body regulation (`ADR-0046`), extending `inside-fibre-work.mjs` |
| Buyer identity, trust, wounds & repeat history | `encounters.mjs` (`ADR-0045`: `human:<id>` and `org:<id>` channels) |
| Craft fit & specialization | `thread-livelihood.mjs` (`ADR-0039` skills & livelihood) + `knowledge.mjs` (`ADR-0041`) |
| Exact offer & contract integrity | SHA-256 `canonicalJson` digest over material offer terms (`core/src/thread.ts` / `inside-fibre-work.mjs`) |
| Thread balance sheet (earnings & costs) | `fibre-credit-store.mjs` extended to signed append-only ledger entries (`earned`, `living_cost`, `tool_cost`, `subcontract_paid`, `subcontract_earned`) |
| Felt stakes, pride, stings & pressure | Existing Body regulation core (`core/src/intrinsic-regulation.mjs`) — **no new urge family and no parallel utility/reward score** |

### 2. How economic facts enter the Body (strict single-path contract)

All economic consequences enter `evaluateIntrinsicRegulation` solely as observable World facts:
- **Craft mastery & buyer acceptance:** delivering accepted work registers a `mastery_itch` attainment and a `standing` recognition event (feeding `mood` positively via ADR-0038).
- **Rejection, dispute, or disrespectful/lowball offer:** registers a `standing` sting, a `trust` wound against `human:<buyer>` / `org:<buyer>`, and a sour `mood` moment — making future offers from that buyer naturally feel wary.
- **Financial runway (`runwayDays`):** when a Thread's credit balance drops below a species runway comfort window (`< 10` days of ordinary living/operating cost), World supplies a bounded resource-insecurity percept to `safety_threat` (modulated strictly by the Thread's inherited `safety_threat` locus — never by hardcoded compliance!).
- **Workload & recovery:** active contract hours contribute to ordinary `social_energy` / effort weariness so overcommitted Threads feel strain and decline or counter with longer timelines.

### 3. Contract & marketplace invariants (`G1.1`–`G1.3`)

1. **Offer digest binding:** every external offer's material fields (`requesterRef`, `brief`, `deliverableKind`, `acceptanceCriteria`, `deadlineAt`, `compensationCredits`, `permissions`) are bound by SHA-256. Any post-consent change voids the contract and requires fresh Thread consent.
2. **No silent execution from prose:** public negotiation or clarification messages never create a binding commitment; only an explicit Thread-authored contract acceptance bound to the offer digest commits the Thread.
3. **Competitive bidding (`G1.2`):** an open market brief may be shown to multiple Threads whose craft/availability fit. Each Thread independently chooses `bid` (with its own quoted credits & timeline), `clarify`, `delegate`, or `pass`. Selection is explicit and recorded on the contract ledger.
4. **Peer delegation (`G1.2` + `G4.2`):** a contracting Thread may subcontract a bounded slice to another Thread using the same offer/bid/contract/settlement record, paying from its own `fibre_credit_entries` balance and updating both Threads' `encountersOf` trust and `perceived-regard`.
5. **Reputation from World facts (`G1.3`):** Thread and buyer reputations are derived strictly from append-only World contract outcomes (on-time delivery, buyer acceptance rate, revision rate, fair settlement vs. dispute) — never self-reported scores.

### 4. Phased build order (starting Dec 21)

- **E0 (Done, Dec 12):** `$0` dry run (`npm run dry-run:economic-work`) simulating 60 days × 25 seeds across all 8 living staging Threads' real genes (`standing`, `trust`, `mastery_itch`, `social_energy`, `mood`) through `evaluateIntrinsicRegulation`:
  - **Embodied dignity & buyer memory:** fair acceptance `17.4%` vs. lowball `3.7%` (`+13.7 pp` selectivity, `74.4%` buyer-accepted deliveries). Removing buyer trust/wound memory increases lowball acceptance **2.5×** (`3.7% → 9.1%`, selectivity drops to `+8.7 pp`).
  - **Genetic individuality:** high-standing Threads (`Hassan`, `Surafel`, `Habiba`, `Kaleb`) refuse `100%` of lowball offers (`74.9–78.8%` buyer-ok), whereas low-standing `Mikias` accepts `11.7%` lowball (`66.8%` buyer-ok); flattening to a neutral genome erases this spread and increases insolvency (`49.8 → 65.5` days/run).
  - **Craft specialization (`G3.3 → G1`):** sole translator `Kaleb` ends at `709 cr` (`min +164`), while three Threads crowded into `editorial` end at `116–281 cr` — proving livelihood differentiation directly determines economic viability.
  - **Operating costs:** removing daily living costs inflates balances to `865 cr` with `0` insolvent days (eliminating real stakes).
- **E1 (`G1.1`):** Generalize `inside-fibre-work-store.mjs` + `inside-fibre-work.mjs` to external work offers, SHA-256 contract binding, deliverable submission, buyer accept/revise/reject outcomes, and Body-aware `interior.work-offer` appraisal.
- **E2 (`G1.2`):** Open-brief multi-Thread bidding, signed `fibre-credit-store.mjs` operating/living costs, and peer subcontract delegation.
- **E3 (`G1.3`):** Buyer & craft reputation projections driving future offer flow and clearing prices, measured by `goal:score` on `G1.1`–`G1.3`.

## Vision and ambition guard

- **Fidelity:** Threads become genuine economic agents whose genes, craft, fatigue, and lived memory of buyers bend whether they bid, what they charge, whom they trust, and when they say no.
- **Ambition:** Preserves every ambition path in `docs/foundations/invariants.md` (`economic accounts and consequences`, `task markets, bids, and contracts`, `reputation`, `dignity, consent, and meaningful refusal`) on one unified Body-and-cognition engine.
- **Status:** Proposed; E1–E3 are deferred to the Dec 21 `G1` rollout pending Guy's acceptance of this ADR.
