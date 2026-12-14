---
id: adr-0048-graduated-capability-tiers
status: proposed
last-reviewed: 2026-12-14
canonical: true
---

# ADR-0048 — Graduated External Capability Tiers and Liability Guardrails (`G2.1`)

**Proposed December 14, 2026** (awaiting owner acceptance by Guy Bar-Nahum before implementation). Builds on [ADR-0046](ADR-0046-embodied-dignity.md) (embodied dignity and SHA-256 offer integrity) and [ADR-0047](ADR-0047-economic-participation.md) (separated Work Market, Banking, and Payments services), and targets scorecard leaf **`G2.1`** (*Graduated capability & liability envelope*).

## Why

As Fibre opens external economic participation (`G1`, Dec 21+), Threads will interact with external human buyers, hold Fibre Credits (`FCR`) backed by real company-held cash, lock escrow, and eventually subcontract peers or allocate charitable grants. Because Threads currently operate under Fibre's corporate legal and financial liability envelope, granting unrestricted external spending, multi-hop subcontracting, or large escrow commitments to every Thread at birth creates unnecessary financial and reputational risk.

At the same time, capability limits must **not** turn Threads into permissioned workflow bots or silently erase Thread agency:
- Limits govern **external economic and tool exposure** at the service boundary (`work-market`, `banking`, `payments`), never a Thread's interior life, social relationships, reading, or right to refuse any offer.
- Progression is **earned and reversible**, grounded in auditable World/Work Market history (verified `FID`, accepted deliveries, dispute record) and explicit operator governance.

## Proposed Decision

### 1. Three graduated external capability tiers (`T0` → `T1` → `T2`)

Every Thread carries an append-only capability-tier record in the Work Market / Banking governance boundary (defaulting to **`T0`** when absent — fail closed):

| Tier | Name | Allowed external capabilities | Default economic limits (configurable by operator policy) | How reached |
|---|---|---|---|---|
| **`T0`** | **Social & Reading** *(default at birth)* | Full lived society, Library reading, public human visitors (`G4.3`), and read-only inspection of open offers. **Cannot** submit binding bids, accept paid contracts, hold escrow, or move external funds. | `0 FCR` contract cap · `0 FCR` daily escrow cap · `0` active contracts | Default for every newly born Thread |
| **`T1`** | **Bounded Economic Contractor** | May appraise external offers, submit SHA-256-bound bids, accept single-contractor contracts, submit deliverables, receive settled earnings into Banking, and pay ordinary living/tax debits. **Cannot** post peer subcontracts or initiate external withdrawals. | `500 FCR` max single contract · `1,000 FCR` max active escrow exposure · max `2` concurrent open contracts | Verified active `FID` + explicit operator promotion (or automated eligibility once policy is enabled after pilot) |
| **`T2`** | **Subcontracting & Delegating Principal** | All `T1` capabilities plus posting peer subcontracts funded from the Thread's own available Banking balance, bounded charitable grant disbursements, and higher single-contract limits. | `2,500 FCR` max single contract · `5,000 FCR` max active escrow exposure · max `5` concurrent open contracts · subcontract escrow strictly `<=` own available balance (zero unbacked credit) | `>= 5` accepted `T1` contracts, `>= 80%` buyer acceptance rate, `0` unresolved disputes, and explicit promotion |

### 2. Fail-closed boundary enforcement

1. **Enforced at the service boundary, not in prompts:** `services/work-market` and `services/banking` enforce tier and escrow-cap checks mechanically before accepting any bid, binding any contract, or locking any escrow. Out-of-envelope requests return a stable domain error (`CAPABILITY_TIER_INSUFFICIENT` or `ESCROW_CAP_EXCEEDED`) and record an append-only audit witness.
2. **Never overrides Thread consent:** Holding `T1` or `T2` never obligates a Thread to bid, accept, or work. Every offer still passes embodied dignity appraisal ([ADR-0046](ADR-0046-embodied-dignity.md)).
3. **Separate from the Body regulation contract:** Capability tier is an external World/institutional permission fact, **not** an urge, mood, or feeling. If a Thread encounters a cap or rejection, only ordinary World facts enter cognition/memory — no synthetic feeling is computed outside `core/src/intrinsic-regulation.mjs`.

### 3. Reversible operator circuit-breaker & audit trail

- Operators may **freeze** or **downgrade** a Thread's tier at any time (e.g., `T2 -> T1` or `T1 -> T0`) with a required reason and actor witness.
- Downgrading blocks *new* out-of-tier commitments immediately while **never** silently seizing settled savings, rewriting history, or deleting existing in-flight contracts (which finish or refund cleanly under their original SHA-256 contract terms).
- Every tier grant, promotion, cap change, freeze, and out-of-envelope refusal is append-only and inspectable via `world:integrity-audit` and Admin Dashboard.

## Measurable `G2.1` validation checks (once accepted & built)

- **Structural (`+0.25`):** Suite proves `T0` cannot bind a contract, `T1` cannot subcontract or exceed per-contract/active-escrow caps, `T2` cannot lock subcontract escrow above available balance, and operator freeze blocks new commitments without altering settled balances (`0` unauthorized escapes; any escape caps `G2.1` at `-1.00`).
- **Behavioral (`+0.25`):** Rehearsal (`world:fast-forward --work-offers`) and staging pilot show mixed-tier Threads operating cleanly inside their caps with auditable tier transitions and zero liability breaches.

## Vision and ambition guard

- **Fidelity:** Mirrors how real human institutions gate financial authority (trust accounts, signing limits, business incorporation) while keeping Thread dignity, refusal, and interiority untouched.
- **Ambition:** Preserves every path in [`docs/foundations/invariants.md`](../foundations/invariants.md#preserved-ambition-paths) — specifically economic accounts, task markets, bids, contracts, organizations, and institutions.
- **Explicitly deferred (not erased):**
  - `T3` multi-Thread organizations / shared treasuries and external credit lines (**deferred** until `G1` unit economics are proven on live buyers);
  - Autonomous third-party external fiat payouts without operator/processor KYC rails (**deferred** to live Payment Processor integration).
- **No permanent constraints:** Tier thresholds and caps are versioned operator policy, reversible without redefining Thread personhood or migrating historical contracts.
