# Runtime Name Debt

All active runtime files under `services/*/src` now use **semantic capability filenames** (`RUNTIME_NAME_DEBT_PATHS = []`). Version identifiers remain only in serialized contracts, policy/evidence IDs, migrations, and historical artifacts where compatibility or chronology is genuinely the subject.

## Remaining runtime naming debt

**None (0 files).**

## Retired debt

The following live runtime names have been currentized to semantic capability names (preserving serialized contract versions, evidence IDs, prompts, schemas, deterministic identities, and policy witnesses unchanged):

- `m2-identity-causal-wire.mjs` → `identity-causal-influence.mjs`
- `m1-deterministic-actor.mjs` → `deterministic-actor.mjs` (later retired with M1 court under ADR-0046)
- `embodiment-store-personhood-v2.mjs` → `embodiment-persistence-store.mjs`
- `identity-schema-v2-repair.mjs` → `identity-schema-compatibility.mjs`
- `identity-domain-registry-v2.mjs` → `identity-domain-registry-definition.mjs`
- `dignity-guardian-v4.mjs` → `dignity-guardian-evaluation.mjs` (later retired under ADR-0046)
- `genesis-event-structure-pool-v2.mjs` → `genesis-event-structure-catalog.mjs`
- `genesis-event-structure-pool-v3.mjs` → `genesis-event-structure-pool.mjs`
- `genesis-historical-envelope-v1.mjs` → `genesis-historical-envelope.mjs`
- `genesis-historical-realization-v1.mjs` → `genesis-historical-realization.mjs`
- `genesis-life-continuity-v1.mjs` → `genesis-life-continuity.mjs`
- `genesis-pass-a-reliability-v3.mjs` → `genesis-history-reliability.mjs`
- `genesis-pass-a-cognition.mjs` → `genesis-history-cognition.mjs`
- `genesis-pass-a-domain.mjs` → `genesis-history-domain.mjs`
- `genesis-pass-b-cognition.mjs` → `genesis-memory-cognition.mjs`
- `genesis-pass-b-domain.mjs` → `genesis-memory-domain.mjs`
- `genesis-pass-c-cognition.mjs` → `genesis-meaning-cognition.mjs`
- `genesis-pass-c-domain.mjs` → `genesis-meaning-domain.mjs`
- `genesis-pass-c-reinterpretation.mjs` → `genesis-meaning-reinterpretation.mjs`
- World-owned Genesis provider runners and prompts → Birth Center semantic history, memory, and meaning generation modules

## What is not debt

Serialized values such as `thread-presentation-packet-v0.1`, `asset-generation-job-v0.1`, a policy version, or a persistent workflow key legitimately carry a version because they identify data/protocol compatibility or exact evidence.
