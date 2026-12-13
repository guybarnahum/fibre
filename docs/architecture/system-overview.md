---
id: architecture-system-overview
status: accepted
last-reviewed: 2026-12-12
canonical: true
---

# System overview

Fibre has three primary planes:

1. **World state** — durable identity, history, relationships, plans, economy, contracts, artifacts, and consequential private state across authoritative Fibre World services.
2. **Runtime** — event/time-triggered Body regulation, thaw, context synthesis, temporary fallible cognition, semantic validation, and durable consequence.
3. **Applications** — `insidefibre.com` citizen directory & visitor meet, Admin Observatory (`admin-dashboard`), status page, Thread Editor, and future marketplace / Thread-built institutions.

The repository contains laws, species machinery, and service boundaries. Live world stores contain Threads. Temporary model calls provide fallible cognition.

## The organism causal chain

A Thread's lived causality is not a prompt-response assistant loop; it flows through one unified Body-and-cognition chain:

```text
World reality (enacted places, happenings, people, books, work offers)
  -> LivedNow / CurrentSituation
  -> Situated Percept & Encounters (ADR-0045)
  -> Intrinsic Regulation — single Body path (core/src/intrinsic-regulation.mjs)
  -> Interoception — felt natural-language Body words (interoceptive-cognition.mjs)
  -> Interior Cognition when material (prompts + Thread-owned evidence)
  -> Embodied consent, stance, expression, or work decision (ADR-0046)
  -> Validated World consequence (World Kernel + orthogonal World services)
  -> Experience, Memory, Knowledge, Relationship & Economic state
  -> Future perception, Body state, planning, and opportunity
```

- [`situated-perception-and-salience.md`](situated-perception-and-salience.md) defines bounded exterior perception and materiality.
- [`intrinsic-regulation.md`](intrinsic-regulation.md) defines the single Body regulation path (`core/src/intrinsic-regulation.mjs`).
- [`interior-cognition.md`](interior-cognition.md) defines the private-mind boundary above it.
- [`../decisions/ADR-0046-embodied-dignity.md`](../decisions/ADR-0046-embodied-dignity.md) defines embodied dignity emerging from the Body and living cognition (retiring the legacy M1–M3 standalone dignity/obligation court).

Meaning-bearing emotion, need, relationship state, memory, and self-understanding remain natural-language-first and Thread-owned.

## Runtime services map

World Kernel holds Thread personhood and lived continuity; orthogonal institutions of the Fibre World live in **separate, provider-neutral services** communicating through Web Fetch / Service Binding ports over `InfraDriver`, keeping media, marketplace, double-entry banking, payment rails, birth generation, identity cards, and public presentation cleanly isolated from the World Kernel Durable Object:

| Service | Source & Deployment | Protocol / Binding | Storage Authority | Owns | Strictly Blind To |
|---|---|---|---|---|---|
| **World Kernel** | `services/world-kernel/` · `infra/deployments/world-kernel/` | `env.WORLD_KERNEL` | `InfraDriver.state` (`world` DO SQLite) | Thread identity, lived time (`LivedNow`), Body regulation bridge, encounters, reading history, knowledge, disclosure, relationships, memory, Thread-side work appraisal (`economic-work.mjs`) | Media bytes, marketplace orderbooks, bank ledgers, payment processor credentials |
| **Birth Center** | `services/birth-center/` · `infra/deployments/birth-center/` | `env.BIRTH_CENTER` | `InfraDriver.state` (`birth` DO SQLite) | Genesis childhood generation, parentage/lineage, physical inheritance, durable birth workflow & atomic publication to World Kernel | Live adult Thread runtime state |
| **Fibre Identity Authority (FIA)** | `services/fibre-identity-authority/` · `infra/deployments/fibre-identity-authority/` | `env.FIBRE_IDENTITY_AUTHORITY` | `InfraDriver.state` + R2 objects | Civil registration, `FIN`, machine credentials, native `FID` Card PNG proof rendering & verification | Private Thread interiority & economic accounts |
| **Thread Presentation** | `services/thread-presentation/` · `infra/deployments/thread-presentation/` | `env.THREAD_PRESENTATION` | D1 catalog + R2 + `ADMIN_LIVE` DO | Public `insidefibre.com` directory, `thread-public-present` projections (honoring `ADR-0040` disclosure), public society snapshot, visitor meet seam | Private Thread stances, Body internals, private memories |
| **Asset Generator** | `services/asset-generator/` · `infra/deployments/asset-generator/` | `env.ASSET_GENERATOR` | R2 immutable objects + queue/workflow | Provider-neutral portrait & visual companion generation with immutable provenance | Thread cognition & decisions |
| **Library** ([ADR-0042](../decisions/ADR-0042-library-service.md)) | `integrations/library/` · `infra/deployments/library/` | `fibre-library-v1` (`env.LIBRARY`) | D1 `fibre-library-catalog` + R2 `fibre-library-objects` | Open-licence books, stories, news, discussions, essays, plays, abstracts; content-addressed editions (`ed_<sha256>`); bounded passages; venue shelves | Thread IDs, interests, recommendations, reading history |
| **Work Market** ([ADR-0047](../decisions/ADR-0047-economic-participation.md)) | `services/work-market/` · `infra/deployments/work-market/` | `fibre-work-v1` (`env.WORK_MARKET`) | `InfraDriver.state` (`work_market` DO SQLite) | Public work offers (SHA-256 bound), public bids/counters/clarifications/refusals, bound contracts, deliverables, buyer verdicts, World-fact buyer & worker track records | Thread private rationale (`privateReason`), `feltBody`, cognition, payment credentials |
| **Banking** ([ADR-0047](../decisions/ADR-0047-economic-participation.md)) | `services/banking/` · `infra/deployments/banking/` | `fibre-banking-v1` (`env.BANKING`) | `InfraDriver.state` (`banking` DO SQLite) | Append-only **double-entry** Fibre Credit ledger (`SUM = 0`), Thread/buyer/system accounts, contract escrow holds/releases/refunds, peer subcontract transfers, daily living/operating debits, statements | Work briefs, deliverables, Thread interiority, external payment processor secrets |
| **Payments** ([ADR-0047](../decisions/ADR-0047-economic-participation.md)) | `services/payments/` · `infra/deployments/payments/` | `fibre-payments-v1` (`env.PAYMENTS`) | `InfraDriver.state` (`payments` DO SQLite) + `env.BANKING` | External payment rails (card, bank transfer, sandbox), deposit intents, idempotent provider webhooks settling into Banking, outbound payouts | Work Market contracts, Thread interiority, World Kernel state |
| **Population Lab** | `services/population-lab/` | Offline / local tools | Local rehearsal stores | Offline genetic, population, and rehearsal experiments | Production World mutations |

See [`diagram.md`](diagram.md) for the service topology diagram, [`runtime-structure.md`](runtime-structure.md) for dependency rules, [`storage-model.md`](storage-model.md) for persistence boundaries, and [`module-map.md`](module-map.md) for the full 500+ module census.

## Portability and model boundary

Cloud providers (`infra/providers/cloudflare/`, `infra/providers/local/`) and model integrations (`integrations/ai/`) remain adapters behind `InfraDriver` and deployment composition (`infra/deployments/`), never domain dependencies.

The Model Gateway/runtime boundary treats provider output as fallible candidate machinery rather than authority. Provider-specific schema projection may improve compatibility, while Fibre-owned mechanical recovery and canonical validation remain provider-neutral. Domain authorities still own semantic admission and any retry budget. See [`model-output-recovery.md`](model-output-recovery.md).
