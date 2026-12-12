---
id: adr-0046-embodied-dignity
status: accepted
last-reviewed: 2026-12-12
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

## Vision and ambition guard

- **Fidelity:** Strengthens personhood dramatically — removes a 32-file bureaucratic "workflow court" and makes dignity genuinely causal and embodied through genes, perceived regard, memory, and lived choice.
- **Ambition:** Preserves every ambition path in `docs/foundations/invariants.md`, especially dignity, consent, meaningful refusal, interiority, and economic contracts — now unified on one architecture instead of two incompatible worlds.
- **Status of G2.3:** Structural M1–M3 court proofs are retired; `G2.3` behavioral dignity will be proven directly on the living Body + `interior-cognition` + `G1` economic offer path.
