# Fibre Services

`services/` is the primary provider-neutral runtime surface of Fibre. Each directory represents a durable Fibre capability with a clear authority boundary, not the development milestone or cloud platform that happened to introduce it.

Provider-specific executable composition belongs under `infra/deployments/`. Provider implementations of infrastructure guarantees belong under `infra/providers/`.

## Runtime map

- `world-kernel/` — authoritative Thread personhood runtime: lived continuity (`LivedNow`), Body regulation bridge, social & reading encounters, selective memory, disclosure, knowledge, Genesis provenance, and Thread-side offer appraisal.
- `birth-center/` — Genesis candidate construction, admission, and atomic birth into the authoritative runtime.
- `fibre-identity-authority/` — replaceable FIN-card credential issuance and lifecycle for already-born Threads; it never mints FINs or owns Thread identity.
- `thread-presentation/` — non-cognitive, human-facing projection of already-authorized Thread and World truth. Stable integration boundary for external viewers (`insidefibre.com`).
- `asset-generator/` — provider-neutral execution of admissible media-generation briefs plus immutable generation provenance.
- `work-market/` — standalone public work offers, bids, SHA-256 bound contracts, deliverable reviews, and completed track records (`fibre-work-v1`, [ADR-0047](../docs/decisions/ADR-0047-economic-participation.md)).
- `banking/` — standalone double-entry Fibre Credit accounts, escrow holds/releases/refunds, and living-cost debits (`fibre-banking-v1`, [ADR-0047](../docs/decisions/ADR-0047-economic-participation.md)).
- `payments/` — standalone external payment rail boundary: deposit intents, idempotent webhooks settling into Banking, and buyer/owner payouts (`fibre-payments-v1`, [ADR-0047](../docs/decisions/ADR-0047-economic-participation.md)).
- `population-lab/` — offline genetic, demographic, and human-appearance calibration experiments.

*(The standalone **Library** Worker — open-licence works, content-addressed editions, and passages under [ADR-0042](../docs/decisions/ADR-0042-library-service.md) — lives in `integrations/library/` + `infra/deployments/library/`.)*

A service may depend on another service only through its documented public entry point (`package.json#exports`), shared pure contracts in `#core/src/*`, or injected HTTP / Service Binding clients. No service under `services/<A>/src/` may import private files from `services/<B>/src/` (enforced with zero exceptions by `tools/repository/runtime-dependency-policy.mjs`).

## Deployment composition

The accepted dependency direction is:

```text
infra/deployments -> services
infra/deployments -> infra/providers
services          -> #infra (InfraDriver contracts) & #core/src/*
```

A service receives its infrastructure dependency rather than choosing Cloudflare, AWS, GCP, Azure, or another platform itself. `infra/providers/` implements reusable provider mappings and never knows which Fibre service uses them.

Versioned deployment manifests under `infra/deployments/environments/` (`local.yaml`, `cloudflare.yaml`) select the runtime provider and `InfraDriver` provider for each service. See [ADR-0019](../docs/decisions/ADR-0019-deployment-provider-selection.md) and [deployment-provider-selection.md](../docs/architecture/deployment-provider-selection.md).

## Production persistence boundary

All services follow [`../docs/architecture/production-persistence.md`](../docs/architecture/production-persistence.md) and [`ADR-0017`](../docs/decisions/ADR-0017-provider-neutral-production-persistence.md):

```text
service/domain behavior
  -> semantic store/repository
  -> InfraDriver capability
  -> provider adapter/mechanism
```

- Transactional domain state targets `infra.state` (`local` SQLite / Cloudflare Durable Object SQLite).
- Generated immutable bytes and byte-level receipts use `infra.objects`.
- Ordered service/delivery streams use `infra.streams`.
- Derived query indexes use `infra.catalog` and never replace semantic authority.
- Scheduling, queues, secrets, and telemetry use their matching `InfraDriver` capability.
- Provider-native storage IDs, bucket keys, database IDs, and paths stay inside `infra/providers/` and `infra/deployments/`.

## Richness & naming rules

- Every runtime module under `services/*/src/` carries a `// Role in Fibre:` header (verified at 100% by `npm run ops:module-map -- --check` and `npm run ops:health`).
- Durable runtime files are named for their stable Fibre capability, never development chronology (`RUNTIME_NAME_DEBT_PATHS = []`, see [runtime-name-debt.md](runtime-name-debt.md)).
- Tests for major entities prove Fibre semantics and continuity rather than implementation trivia (see [`../docs/foundations/rich-life.md`](../docs/foundations/rich-life.md)).
