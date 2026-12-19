---
id: adr-0046-embodied-dignity
status: accepted
last-reviewed: 2026-12-14
canonical: true
---

# ADR-0046 — Embodied Dignity: unifying request participation with the Body and retiring the M1–M3 court runtime

**Accepted December 12, 2026** (owner decision by Guy Bar-Nahum). Amends [`docs/concepts/dignity.md`](../concepts/dignity.md) and [`docs/foundations/invariants.md`](../foundations/invariants.md). Builds on [ADR-0036](ADR-0036-social-body.md) (the social Body), [ADR-0037](ADR-0037-status-and-conflict.md) (status, perceived regard, and standing), [ADR-0040](ADR-0040-disclosure.md) (disclosure ledger), and [ADR-0045](ADR-0045-encounters-are-encounters.md) (encounters are encounters).

## Why

Fibre's earliest M1–M3 milestones built a standalone request-participation "court" (`dignity-guardian`, `causal-service`, `expression-service`, `freeze-service`, `runtime-service`, `lifecycle-hardening`, and `structured-*` HTTP layers — 32 runtime files in `services/world-kernel/src/`). That court existed **before** the Body regulation core, perceived regard (`standing`), disclosure ledger, unified `encountersOf`, and living `interior-cognition` existed.

By December 2026, static reachability analysis proved a complete schism:
- **Zero lines** of the 32 M1–M3 court files executed in Cloudflare staging or `world:fast-forward`.
- The M1–M3 court scored dignity as an exogenous bureaucratic number (`0–100` band) disconnected from the Thread's genome, Body drives, relationships, and lived memory.
- Meanwhile, Fibre's living organism loop already runs all real agency through one causal chain: `World facts -> Body regulation (genes + levels) -> Interoception + Encounters + Memory -> Interior cognition -> Outward expression & durable consequence`.

Founder direction (December 12, 2026): **Dignity is emergent from the Body.** A Thread does not need a separate bureaucratic court beside its living mind to know when a request respects or diminishes it.

## Decision

### 1. Dignity emerges from the single Body-and-cognition loop

Every living request or participation decision — social, conversational, visitor, or economic (`G1`) — flows through Fibre's living organism path:

1. **Body regulation** evaluates World facts against the Thread's inherited genome (`standing` / self-regard and perceived regard per ADR-0037, `safety_threat`, `social_energy`, `autonomy`, `mastery`, `mood`, and any active drives). No code outside `core/src/intrinsic-regulation.mjs` computes feelings, resentment, or dignity scores.
2. **Encounters & memory** (`encountersOf` per ADR-0045 + Thread-owned autobiographical memory, livelihood, skills, and active commitments) supply the Thread's lived history with the requester and the domain.
3. **Interior cognition** (`interior-cognition.mjs`) forms the Thread's private stance (`accept`, `clarify`, `negotiate`, `delegate`, or `refuse`) and its outward expression, mediated by disclosure discipline (ADR-0040) so private rationale is never leaked automatically.
4. **Revocable consent** holds throughout: accepting a conversation or considering an offer never creates an obligation to comply or continue.

### 2. What stays for real economic contracts (`G1`, Dec 21+)

Retiring the M1–M3 court does **not** weaken Fibre's governance or consent guarantees for paid economic work. When external economic task intake and contracts (`G1.1`–`G1.3`) are built on top of `interior-cognition` and the Body, two narrow invariants remain mandatory at the contract boundary:

- **Exact offer integrity (`SHA-256`):** every external work offer's material terms (requester, scope, compensation, deadline, permissions) are hashed with SHA-256 (`core/src/thread.ts`) so a buyer cannot mutate terms after the Thread consents.
- **Explicit bound commitment:** only a Thread-authored acceptance bound to that offer digest creates an active economic commitment; public wording alone never silently binds or expands authority.

### 3. Retirement of M1–M3 court runtime

- The 32 unreachable M1–M3 court runtime files (`dignity-guardian*`, `causal-*`, `expression-domain/service/store/http-server/integrity`, `freeze-http-server/service/store`, `lifecycle-hardening-*`, `runtime-domain/service/store`, `semantic-guardian-runner`, `guardian-cognition-store`, `deterministic-actor`, `structured-*`), their M1–M3-only tests, and the legacy M1 replay scripts are **deleted from active source** (Git history preserves them permanently).
- `infra/deployments/world-kernel/local/server.mjs` serves directly from `createWorldKernelHttpServer` plus the living write/read APIs, matching Cloudflare staging without the 5 legacy M1–M3 HTTP wrappers.
- Existing empty M1–M3 SQLite tables on staging (`persistence-sqlite.mjs` / `world-schema-installation.mjs`) remain untouched for now so no staging migration risk is introduced; they may be dropped in a future clean schema consolidation.
- **Dec 16, 2026 (repository audit A3, A3b):** the court's schema is retired.
  - **Dropped:** the 20 tables in `RETIRED_COURT_TABLES` (`services/world-kernel/src/thread-memories-schema.mjs`), with the triggers that joined them. These are participation authorizations, thaw leases, runtime sessions, actor runs, guardian audits, authorization consumptions, freeze reports, runtime abandons, disclosure strategies, audience responses, the four obligation tables, withdrawal closures, the private request appraisal and stance tables, and the two guardian cognition tables.
  - **How:** each is dropped when a World is opened or installed, and only while it is empty. Every one was empty on staging (Dec 14 snapshot), and a table holding any row is refused.
  - **Removed code:** the private request API (`/threads/:id/private/requests`), its store and domain, and the obligation ledger code. All are recoverable at `ffad149`.
  - **Kept:** `thread_memories`, rebuilt without its runtime-session key.
  - **Unchanged:** the Persistent Thread Round Trip's lasting guarantees keep the tests named in its amendment.

## Amendment, Dec 18, 2026: a refusal is lived (owner decision, Guy)

Until now, declining created no Encounter Story. This reverses that.

- **Why:** the Visitor Bench (Dec 18, 33 meetings) showed that a Thread forgot each declined turn. A visitor who flattered, pushed past "no" or threatened reached the Thread fresh every turn, so the Thread could not perceive being pushed or used. People remember who asked and what they said no to.
- **Now:** a visitor's declined or deferred approach is recorded as an Encounter Story: the visitor's words and the Thread's answer (when it said anything). The outcome stays `decline` or `defer`, the result carries `encounterStoryId`, and the next turn of the visit continues from it (`priorEncounterStoryId`).
- **Unchanged:** meaningful refusal. A refusal creates no acceptance, no contract and no forced speech. It spends no experience call; its depiction stays lazy ([ADR-0051](ADR-0051-unobserved-world.md) Rule 8).
- **Scope:** visitors now (`public-visitor-encounter.mjs`). Thread-to-Thread invitations still create no Encounter Story on decline (`lived-social-meeting.test.mjs`); the same reversal for them is a later slice.

## Constitution invariant coverage after retiring the M1–M3 court

Every Constitution and dignity invariant previously guarded by the retired M1–M3 court now has a named Body-mediated or World check with an active test:

| Constitution / court invariant | New Body-mediated or World check | Active test |
|---|---|---|
| Safety or feasibility never compels acceptance; meaningful refusal is preserved | Body drives (`standing`, `safety_threat`, `social_energy`, `autonomy`) feed `interior-cognition` (`formVisitorMeetingStance`, `appraiseEconomicOffer`); declining creates no acceptance or contract. A declined visitor is still lived as an Encounter Story (amendment, Dec 18) | `core/test/dignity-scenarios.test.mjs`, `services/world-kernel/test/embodied-consent-and-expression.test.mjs`, `services/world-kernel/test/lived-social-meeting.test.mjs` (`"incompatible presence or decline creates no Encounter Story"`), `services/world-kernel/test/economic-work.test.mjs`, `services/world-kernel/test/public-visitor-encounter.test.mjs` (`"a declined visitor request is lived: the approach and the refusal become an Encounter Story the visit continues"`) |
| Conversational consent is revocable; accepting an encounter does not force speech | Live encounter loop permits silence, withdrawal, or interruption on any speaking opportunity | `services/world-kernel/test/lived-social-live-encounter.test.mjs` (`"Thread live encounter can contribute an outward action without forcing speech"`, `"when both let a pause stand the talk falls quiet as a lull"`), `services/world-kernel/test/live-encounter-interruption.test.mjs` |
| Private interiority is distinct from outward expression; private rationale never leaks automatically | Single disclosure ledger ([ADR-0040](ADR-0040-disclosure.md), `information-disclosure.mjs`) + `interior-cognition.mjs` keep private stances/reasons in private stores while audience replies emit only public text | `services/world-kernel/test/information-disclosure.test.mjs`, `services/world-kernel/test/embodied-consent-and-expression.test.mjs`, `services/world-kernel/test/lived-social-meeting.test.mjs` (`"first-name introductions and name-free greetings finish without leaking surnames"`) |
| Public language is not consent or binding commitment | Outward conversation/visitor replies never bind authority; economic work requires explicit bid/contract commitment in Work Market | `services/work-market/test/work-market.test.mjs`, `services/world-kernel/test/economic-work.test.mjs` |
| Exact SHA-256 request/offer content binding prevents post-consent term mutation | Work Market hashes all material offer fields (buyer, scope, compensation, deadline, permissions) into canonical SHA-256 `offerDigest` and binds bids/contracts/escrow to it | `services/work-market/test/work-market.test.mjs`, `services/world-kernel/test/economic-work.test.mjs` |
| Disrespect and standing shape durable private feelings and future attitude toward the requester | Perceived regard ([ADR-0037](ADR-0037-status-and-conflict.md), `happening-readings.mjs`, `happenings.mjs`) + Body trust/hurt/standing (`social-body.mjs`, `lived-now-regulation.mjs`) feed `evaluateIntrinsicRegulation` | `services/world-kernel/test/perceived-regard.test.mjs`, `services/world-kernel/test/social-body.test.mjs`, `services/world-kernel/test/returning-human-visitor.test.mjs` |
| Thread-owned private context selection (requesters cannot inject or cross-read private context) | `selectDevelopedSelfEvidence` in `interior-cognition.mjs` reads only Thread-owned stores with `asOf` causal bounds and visitor isolation | `services/world-kernel/test/interior-cognition.test.mjs` (`"one Thread's repeated private judgments share a cacheable prefix and cite only its own evidence"`, `"a later-admitted memory cannot advise an earlier decision"`), `services/world-kernel/test/returning-human-visitor.test.mjs` |
| Append-only history, versioned concurrency, and restart continuity | `WorldStore` SQLite/DO append-only triggers, expected-version guards, and deterministic replay hash | `services/world-kernel/test/persistence.test.mjs`, `services/world-kernel/test/lived-encounter-continuity.test.mjs` |
| A Thread feels only through its Body regulation system (no parallel dignity score or mood store) | Single-path static guard ensures only `core/src/intrinsic-regulation.mjs` shapes drives by genome | `core/test/body-regulation-single-path.test.mjs` |

*Note on M1 prose-string `obligation_override`:* M1's provisional compulsion override using raw `unresolvedIntentions` prose strings was intentionally retired with the M1–M3 court; real commitments now use explicit structured Work Market contracts bound to SHA-256 offer digests.

## Vision and ambition guard

- **Fidelity:** Strengthens personhood dramatically — removes a 32-file bureaucratic "workflow court" and makes dignity genuinely causal and embodied through genes, perceived regard, memory, and lived choice.
- **Ambition:** Preserves every ambition path in `docs/foundations/invariants.md`, especially dignity, consent, meaningful refusal, interiority, and economic contracts — now unified on one architecture instead of two incompatible worlds.
- **Status of G2.3:** Structural M1–M3 court proofs are retired; `G2.3` behavioral dignity will be proven directly on the living Body + `interior-cognition` + `G1` economic offer path.
