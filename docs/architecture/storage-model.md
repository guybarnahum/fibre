---
id: architecture-storage-model
status: accepted
last-reviewed: 2026-11-09
canonical: true
---

# Storage model

A Thread is a logical aggregate reconstructed from durable world state. It is not one source file, prompt, row or temporary process.

The long-term architecture may use several physical stores—relational state, append-only events, graphs, semantic indexes, object storage, secrets and double-entry ledgers—but domain authority is defined by explicit records, provenance, versions and replay contracts rather than by a particular cloud/database product.

## Three distinct costs and authorities

**World schema fingerprint (November 2026).** The operator now computes a conservative SHA-256 fingerprint of schema-bearing World source files and the installation entrypoint. The digest travels in `FIBRE_WORLD_SCHEMA_DIGEST` and is recorded in `world_schema_installation`. The serving source revision remains a separate full Git SHA and is still checked before migration. A source deploy with an unchanged schema fingerprint does not repeat the installation scan and backfill. The fingerprint deliberately includes entire schema-bearing modules to avoid silently missing migrations; editing runtime logic inside such a module may therefore trigger a conservative installation. The first installation from a legacy Git-only stamp necessarily performs the normal migration once. This is a deployment optimization, not a change in Thread authority.

1. **Schema shape belongs to installation.** Creation, migration, indexes,
   structural inspection, and the deployment revision stamp are operator/deploy
   operations. A ready World runs under a runtime SQL guard and does not probe
   or repair schema. Cloudflare reports unexpected access; local installed-World
   tests reject it.
2. **Storage re-verification belongs to an explicit integrity audit.** Admitted
   records are parsed and projected without continually replaying their digest,
   lineage, and projection witnesses on every read. The private
   `world:integrity-audit` command runs bounded, cursored families on demand.
   A full audit intentionally reads the entire World once; it is never run
   automatically at deployment or reconciliation.
3. **Semantic authority remains live.** Request-bound consent and authorization,
   request digests, evidence resolution at admission, append-only triggers,
   storage CHECK constraints, and obligations, authorizations, and ledger
   re-validation at consumption remain load-bearing. Trusting admitted storage
   does **not** make an old authorization valid for a new request.

The installed World stamp must match the running deployment Git revision.
A missing or mismatched stamp returns `WORLD_SCHEMA_NOT_INSTALLED`; a failed
stamp read returns its classified storage-unavailable code (including quota
exhaustion). Alarms stay scheduled while installation is pending and resume
when installation succeeds, without SQL-based wake recovery.

### Known exceptions, to be converted

The runtime read-audit separation is not yet exhaustive. The following
ordinary read paths still repeat storage verification and are **not** listed
as authority-bearing consumption:

- `situated-life-store.mjs` — `lifeRelationHistory` and `placeEpisodeHistory`
  still verify canonical JSON, digests, revision chains, and head witnesses;
  `listCurrentLifeRelations` and `listCurrentPlaceEpisodes` now have trusted
  runtime fast paths on installed Worlds.
- `genesis-store.mjs` — remaining readers including raised-language
  projections and Genesis inspection/attempt histories still normalize or
  cross-check admitted data on read; the principal WorldSpec, manifest,
  and historical-envelope readers have a trusted runtime path.
- `autobiographical-memory-store.mjs` — memory history and selected
  current-head verification paths still reread lineage and Thread-history
  anchors; the ordinary current-memory list has a trusted runtime path.
- `embodiment-persistence-store.mjs` — embodiment history readers still check
  revision/head chains (distinct from rights-authority validation, which
  remains live); `listCurrent` now has a trusted runtime fast path on
  installed Worlds.
- `live-world-geography.mjs` and `symbolic-genome-persistence.mjs` —
  specialized read paths retain some digest/normalization work beyond
  their installed-World fast paths.

These are explicit migration debt for a subsequent small, measured slice.
Do not disable the checks that validate consent, request binding, evidence
admission, obligations, authorization, withdrawal, or ledger consumption.

## Current transactional persistence profile

Authoritative World stores receive one provider-neutral state binding:

```text
{
  infraDriver,
  stateScopeId: "world"
}
```

They open relational state only through `openWorldStateDatabase(...)`, which requires the Fibre transactional-state guarantees before returning a session. The local deployment maps the logical `world` scope to one SQLite database through the local `InfraDriver.state` provider; the Cloudflare provider maps the same contract to one named SQLite-backed Durable Object scope.

```text
WORLD_STORE_SCHEMA_VERSION = 6
```

SQLite remains the current local physical implementation, not a World/domain dependency or permanent Fibre constraint. The durable contracts are the important part: identity, event order, versions, hashes, idempotency, authorization, append-only history, privacy boundaries, schema migration, rollback and cross-record causal witnesses must remain portable across providers.

## Core Thread world authority

The main world schema contains the persistent M1/runtime/social/identity/life substrate.

### Thread projection and history

- `threads` — current Thread projection, lifecycle status, version, state hash and last-event witness;
- `thread_events` — immutable ordered life/world events with expected/resulting versions, causation/correlation, actor/provenance and state hashes;
- `commands` — accepted idempotency keys, operation digests and resulting event/version witnesses.

The current event vocabulary includes, among others:

```text
THREAD_SEEDED
THREAD_LIFE_EPISODE_RECORDED
SELF_MODEL_UPDATED
THREAD_FROZEN
COMPELLED_EPISODE_INTERRUPTED
AUTOBIOGRAPHICAL_MEMORY_RECORDED
```

Snapshots accelerate reads but do not replace history. Replay must be able to rederive the authoritative projection.

### Private participation/runtime authority

Restricted tables preserve the request-to-life chain, including activation requests, request-appraisal capsules, private participation stances, request-bound authorizations, thaw leases/runtime sessions, Actor/Guardian records, closure outcomes, authorization consumption, freeze reports and expression/disclosure records.

Private stance, authorization, disclosure, expression and performed action remain distinct authorities. Public routes expose only their appropriate safe projection.

### Structured Obligation authority

Structured Obligation v1 uses stable append-only records for obligation revisions, Fibre-owned applicability decisions, legacy consumed-authority tombstones, one-shot discharge witnesses and authority-withdrawal closures.

A caller may nominate an obligation; only Fibre determines whether it governs the request. Successful compelled completion must leave the matching durable social consequence atomically. Historical applicability is evidence, not perpetual authority.

## M2 life authorities through #38

#37/#38 added the durable person/life substrate needed by Genesis and later causal consumption.

### Identity

`identity_assertion_records` stores append-only claim-level identity revisions with stable claim identity, provenance, authorship, visibility, temporal state, evidence/behavioral classification, canonical content and digest.

The Passport and `asOf` identity views are derived. Legacy flat identity remains a compatibility projection rather than the authoritative mutation surface.

### Lineage, place and embodiment

#38 adds dedicated durable authorities for situated life, including lineage/family relationships, temporal place/culture formation and versioned embodiment/asset provenance. These records remain distinct from identity assertions even when identity claims cite them as evidence.

A `parent_genome_source` is a specifically typed `biological_parent` relation whose related party is a live Thread or synthetic ancestor. That record is the durable #38 authority by which a synthetic-lineage birth states which source persons/ancestors contributed symbolic inherited origin.

### Autobiographical memory and meaning

Autobiographical memory is distinct from historical fact. Current memory records preserve stable memory identity, event evidence, subject period, uncertainty, authorship/provenance, append-only revisions and exact history anchors.

Genesis-capable memory records distinguish remembered content from durable remembered meaning. Reinterpretation appends/supersedes meaning without rewriting the underlying event or prior memory revision.

Many ordinary historical reads now trust admitted storage and retain optional-field compatibility shaping; remaining read-time verification exceptions are listed above. Explicit integrity audits re-verify durable structure and lineage without retroactively applying every future current-write content-size policy. New writes still obey current admission policy.

### Memory visual companions

Every admitted memory has a visual companion lineage. A generated reconstruction is explicitly synthetic representation and may never be relabeled captured historical evidence.

## #39 Genesis and symbolic-genome provenance

Genesis adds **provenance and compilation authority**, not a parallel biography authority.

`GenesisStore` opens the same named transactional World state scope and creates bounded additive Genesis tables when needed:

```text
genesis_world_specs
genesis_manifests
genesis_generation_attempts
genesis_origin_authorities
```

These preserve factual WorldSpec/authorship, exact cognition/publication provenance, repair/attempt failures, source-rights/status witnesses and the first-live publication witness. They do **not** own admitted biography, memory, identity, place, relationship or embodiment.

The symbolic-genome store separately uses immutable additive tables:

```text
symbolic_genomes
symbolic_genome_loci
symbolic_genome_mutations
```

Those records preserve textual locus order, source provenance, deterministic recombination and explicit mutation witnesses. They are inherited origin authority, not developed character or a hidden numeric personality state.

### Pre-G genome/lineage publication binding

The symbolic genome is intentionally persisted **before** live Thread publication as a frozen/provisional Genesis input. Birth does not copy or recreate it.

When `GenesisManifest.genomeRef` is present, `GenesisStore.publishBirth()` now verifies the referenced persisted bundle inside its existing transaction using the same transaction-level verifier as `SymbolicGenomeStore`:

```text
genomeRef resolves and canonical/digest verification passes
genome owner == child Thread
genome genesisId == manifest genesisId
recombined source owners/digests/replay remain exact
```

For `originMode=synthetic_lineage`, publication additionally requires the ordered manifest parent/ancestor refs to equal the symbolic-genome source-owner IDs and requires exactly matching revision-1 #38 relations:

```text
relationKind             biological_parent
geneticContributionRole parent_genome_source
relatedParty.kind        synthetic_ancestor
provenance               genesis_created
current at birth         yes
source witness           birth seed event
```

Those relation revisions are appended through the same shared persistence primitive as `SituatedLifeStore`, including the #38 lineage-head and relation-revision evidence witness. Genesis therefore binds domains; it does not reimplement genome or relationship storage authority.

Pass A remains genome blind. Publication-time provenance validation is not a childhood-history cognition input.

## Transaction boundaries

Fibre uses separate store interfaces to preserve responsibility boundaries even when they share one named relational consistency domain. Provider composition, not the store classes, decides whether that scope is local SQLite or Cloudflare Durable Object SQLite.

A consequential write transaction rereads the exact current versions, IDs, hashes, lifecycle state and authority witnesses it depends on. Cross-store invariants are not trusted from an earlier application read.

Representative atomic boundaries include:

- normal command/event/projection update;
- request/appraisal persistence;
- runtime authorization plus lease/session acquisition;
- freeze, including authorization consumption and accepted life changes;
- Structured Obligation discharge;
- interrupted compelled authority-withdrawal closure;
- Genesis live-birth publication across child projection, seed/history, identity bootstrap, #38 synthetic-lineage relations, admitted memory/visual obligations and final Genesis manifest.

The symbolic genome itself is a pre-existing immutable input to that birth transaction. If birth fails after lineage insertion, the live child, lineage records, memory and manifest roll back together while the pre-birth genome remains as inspectable provisional provenance.

A mid-transaction failure must not leave half a life, half a discharge or half a live birth.

## Append-only and correction discipline

Meaningful historical records are immutable or append-only. Current projections may change only through validated transitions.

Fibre does not repair life history by overwriting it. Legitimate correction patterns include appending a new event, superseding an identity assertion, appending a memory revision/reinterpretation, appending relationship/obligation revisions, or rebuilding a damaged current projection from intact history.

Projection repair may reconstruct current state from authoritative events; it may not rewrite the events to make the projection convenient.

## Deployment schema boundary

Cloudflare Durable Object schema creation, indexing, and migration are explicit deployment operations. Normal World wakeups and read-only inspection operate on the installed schema; they must never repair tables or scan the SQLite catalog merely to confirm the deployed contract. Local development may initialize a fresh fixture database.

**Installs must cost what they touch, not more.** The Durable Object free tier stops the World for the rest of the UTC day once 5,000,000 rows are read or 100,000 written, account-wide. On November 9, 2026, adding one kind of Thread event rebuilt `thread_events` (about 2,400 events) and read 15.9 million rows: dropping and re-inserting the events made SQLite scan `commands`, which refers to events by an unindexed column, once per event. Three rules follow:

- **Kinds of Thread event are data.** `thread_event_types` lists every kind and whether a command authors it, guarded on insert by `thread_events_known_kind`; the list is `THREAD_EVENT_TYPES` in `thread-event-schema.mjs`. A new kind is one row at install; the event table is never rebuilt for it. Kinds are never removed or changed.
- **Every column that refers to a Thread event is indexed** (`indexThreadEventReferences`, at install and before any rebuild), so a rebuild, should one be needed, costs about what it copies.
- **The deploy samples both budgets before upload** (`tools/deployment/do-headroom.mjs`) and refuses below 10% of either. `npm run infra:state-usage` shows a day's reads and writes by hour; the hour that stands out is traced in that hour's `world-state-cost` logs.

The deployment SQL path must not load Thread cognition, model adapters, prompts, or reasoning modules. In particular, Guardian cognition tables come from the pure `guardian-cognition-schema.mjs` definition and civil identity tables from `civil-registry-schema.mjs`, not from their operational services. Identity-context policy is independently defined without loading prompt assets. The focused schema-isolation test follows local module dependencies to catch accidental prompt initialization in the deployment installer.

## Read-only inspection

Human/operator inspection uses bounded read-only surfaces. World inspection stores request read-only `InfraDriver.state` sessions. The local database inspector additionally opens its source SQLite file read-only and uses `PRAGMA query_only` where applicable before verifying a temporary snapshot through the provider-neutral stores. Inspection verifies chains rather than silently repairing them.

Current inspection families include world/replay, identity, Structured Obligations, Genesis and symbolic genome. The Thread Editor remains a human-facing application over validated APIs, not a raw database mutation surface.

## Development and validation storage

During active development, repository storage follows the current capability,
not the chronology of how Fibre discovered it.

    fixtures/
      reusable synthetic Worlds, Threads, genomes and deterministic inputs

    .fibre/
      disposable generation runs, candidates, diagnostics and dev databases

    docs/validation/
      current validation plans and concise accepted milestone outcomes

    artifacts/validation/
      exceptional exact-byte evidence retained only for a continuing reason

    world storage
      authoritative living Worlds and Threads

Git history records failed and superseded development states. The checked-out
repository should normally contain one current implementation and the smallest
evidence needed to prove its durable invariants.

For #39, reusable development inputs live under fixtures/genesis/pr39/.
Generated development lives and local births live under ignored .fibre/
storage.

The current closure protocol belongs in the milestone plan and current tools,
not in a reconstructed G/H freeze hierarchy.

> Fixtures exercise current behavior. Local runs support development. Exact
> historical artifacts remain only when a current claim truly needs them.

## Production object storage boundary

Object storage is not a second semantic life authority. Transactional World storage owns authoritative Thread/World state and cross-record invariants; object storage owns substantial artifacts referenced from that life.

Cloudflare immutable presentation objects remain behind `InfraDriver.objects`, under the provider-owned `fibre/objects/<opaque Fibre objectRef>` mapping. Asset generation, publication snapshots, FID media and recovery depend on that contract.

Private Thread Journals are not mutable objects. World state admits each subjective Journal entry once, separately from objective encounters and autobiographical memory. A small per-Thread profile stores the Thread's chosen title and aesthetic; the readable Markdown book is formed from the admitted entry stream on demand. This preserves Thread authorship without a duplicate mutable document or extra per-entry storage writes.

The former private Journal R2 binding and compatibility reader are not part of the runtime. No immutable presentation assets are migrated.

Domain records should prefer stable Fibre references over vendor-specific `r2://...` or `s3://...` semantics so the physical provider remains replaceable.

A useful architectural shorthand is:

> **Transactional storage owns the life. Object storage owns the objects. Git owns the laws, current fixtures and intentionally retained evidence.**

## Orthogonal Fibre World service stores

To keep the World Kernel Durable Object lean (row-read budget, clear domain isolation, and independent scaling/compliance), external-world institutions own separate stores behind their own service contracts:

- **Library (`fibre-library-v1`, [ADR-0042](../decisions/ADR-0042-library-service.md)):** D1 catalogue (`fibre-library-catalog`) + R2 immutable edition bytes (`fibre-library-objects`), mirrored to `.fibre/library/library.sqlite` for offline rehearsals. World Kernel stores only `editionId` references and the verbatim passages read.
- **Work Market (`fibre-work-v1`, [ADR-0047](../decisions/ADR-0047-economic-participation.md)):** Dedicated `InfraDriver.state` (`work_market` DO SQLite) holding append-only SHA-256 bound `work_offers`, public `work_responses`, `work_contracts`, `work_deliverables`, and `work_outcomes`. Strictly blind to Thread private interiority.
- **Banking (`fibre-banking-v1`, [ADR-0047](../decisions/ADR-0047-economic-participation.md)):** Dedicated `InfraDriver.state` (`banking` DO SQLite) holding append-only **double-entry** `bank_accounts`, `bank_journals`, `bank_postings` (`SUM(signed_amount) = 0`), `bank_escrow_holds`, and `bank_escrow_resolutions`.
- **Payments (`fibre-payments-v1`, [ADR-0047](../decisions/ADR-0047-economic-participation.md)):** Dedicated `InfraDriver.state` (`payments` DO SQLite) holding append-only `payment_intents`, idempotent `payment_webhook_events`, `payment_settlements`, and `payment_payouts`, isolating external rail credentials and settlement receipts from Banking and World Kernel.

## Repository/world separation

Live Thread data is not committed to Git. The repository may contain schemas/migrations, synthetic fixtures, deterministic examples, redacted/frozen experiment artifacts, retained proof/replay instruments and human-readable validation reports.

The database/object-store world contains the living Threads. Git contains the laws, current machinery, fixtures and the limited scientific evidence still needed to build and audit that world.
