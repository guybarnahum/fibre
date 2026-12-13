# World Kernel (`services/world-kernel`)

`world-kernel` is the authoritative runtime for **Thread personhood, lived continuity, simulated Body regulation, social & reading encounters, selective memory, and private interiority**.

External world infrastructure that does not belong inside Thread personhood lives in orthogonal services:
- **Library** ([ADR-0042](../../docs/decisions/ADR-0042-library-service.md)) — open-licence works, editions, and passages (`integrations/library/`, `infra/deployments/library/`).
- **Work Market**, **Banking**, and **Payments** ([ADR-0047](../../docs/decisions/ADR-0047-economic-participation.md)) — public work offers/contracts, double-entry Fibre Credit ledger/escrow, and external payment rails (`services/work-market/`, `services/banking/`, `services/payments/`).

## Organism chain

Every module under `services/world-kernel/src/` carries a `// Role in Fibre:` header and is indexed in [`docs/architecture/module-map.md`](../../docs/architecture/module-map.md):

1. **World, Places & Lived Time (`lived-now-store*.mjs`, `lived-now-boundary.mjs`, `world-reconciliation-process.mjs`, `live-world-place.mjs`, `live-world-geography.mjs`)** — Thread-authored Flight Plans, append-only enacted `CurrentSituation` history, hot `current_situation_frontier` and due-boundary wake queue, public/private venues, and life rest/wake (`ADR-0034`).
2. **Body Regulation & Interoception (`lived-now-regulation.mjs`, `interoceptive-cognition.mjs`, `vicarious.mjs`, `perceived-regard.mjs`, `salience-gate.mjs`)** — single Body path over `core/src/intrinsic-regulation.mjs` and `core/src/body-level.mjs`: social battery, trust, wounds/scars, missing-eases, standing/frustration, weariness, mood, vicarious *their shoes* (`ADR-0043`), and reading closure (`ADR-0044`).
3. **Encounters, Social & Cultural Life (`lived-social-meeting*.mjs`, `lived-social-live-encounter.mjs`, `scene-glance.mjs`, `reading.mjs`, `encounters.mjs`, `information-disclosure*.mjs`, `contact-*.mjs`)** — co-present Thread-to-Thread live encounters with bilateral consent (`ADR-0046`), unified cross-channel recognition (`ADR-0045`), venue racks & book sittings, disclosure ledger (`ADR-0040`), and asynchronous messages.
4. **Memory, Knowledge, Development & Thread-Side Work (`lived-experience-store.mjs`, `autobiographical-memory-store.mjs`, `knowledge.mjs`, `thread-livelihood.mjs`, `economic-work.mjs`)** — delayed experience consolidation, selective autobiographical memory, peer-taught and read knowledge (`ADR-0041`), grounded livelihoods (`ADR-0039`), and Thread-side Body appraisal of Work Market offers (`ADR-0047`).
5. **Genesis, Civil Identity & Embodiment (`genesis-*-*.mjs`, `thread-genesis-repair-*.mjs`, `embodiment-store.mjs`, `civil-registry-store.mjs`)** — immutable birth/childhood provenance, permanent FIN binding, canonical visual embodiments, and explicit operator migrations.

## Persistence & K5 invariants

- All authoritative World state crosses `InfraDriver.state` (`local` SQLite in development/tests, Cloudflare Durable Object SQLite in staging/production).
- Historical tables (`thread_events`, `lived_now_plans`, `current_situation_records`, `thread_encounter_experiences`, `thread_knowledge_events`, `thread_story_people`, `thread_reading_questions`, etc.) are strictly append-only.
- Live ticks read indexed frontiers (`current_situation_frontier`, `lived_now_next_boundaries`, partial due-work indexes) rather than scanning history. Schema installation happens explicitly via `world-schema-installation.mjs` (`POST /internal/world-schema/migrate`), never on hot runtime requests.
- The standalone legacy M1–M3 Goal Guardian / Dignity Guardian court was retired under [ADR-0046](../../docs/decisions/ADR-0046-embodied-dignity.md); dignity and consent are embodied directly in the Body regulation loop and living cognition.

## Running & validating

Start the local loopback World Kernel:

```bash
npm run world-kernel
```

Run focused World Kernel tests, full validation, or local multi-day rehearsal:

```bash
npm run test:focused -- services/world-kernel/test/lived-now.test.mjs
npm run ops:health
npm run slice:validate
npm run deploy:world-kernel:cloudflare:dry
```
