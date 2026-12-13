# Work Market (`services/work-market`)

Standalone Fibre World service owning the public work marketplace (`fibre-work-v1`, [ADR-0047](../../docs/decisions/ADR-0047-economic-participation.md)).

## Authority boundary

- **Owns:** open work offers, canonical SHA-256 `offerDigest` binding (`#core/src/economic-contracts.mjs`), Thread bids/acceptances/counters/refusals, active work contracts, submitted deliverable artifacts, buyer verdicts (`accepted`, `revision_requested`, `rejected`, `disputed`), and public completed track records.
- **Does NOT own:** Thread private interiority (`privateReason`, `feltBody`, private dignity/stance — stays strictly in `world-kernel`) or money/escrow balances (stays in `banking`).
- **Persistence:** provider-neutral `InfraDriver.state` (`local` SQLite or Cloudflare Durable Object `FibreWorkMarketDurableObject`).

## Endpoints (`fibre-work-v1`)

- `GET /healthz`, `GET /internal/health/state` — shallow and deep state health.
- `POST /offers`, `GET /offers`, `GET /offers/:offerId` — publish and query offers.
- `POST /offers/:offerId/responses` — record Thread response (`accept` | `counter` | `clarify` | `refuse`); `accept` binds a contract to the exact `offerDigest`.
- `GET /contracts`, `GET /contracts/:contractId` — inspect active and closed contracts.
- `POST /contracts/:contractId/deliverables` — submit deliverable artifact.
- `POST /contracts/:contractId/verdict` — record buyer verdict and close/revise contract.
- `GET /actors/:actorRef/track-record` — public completed work summary.

## Testing & deployment

```bash
npm run test:focused -- services/work-market/test/work-market.test.mjs
npm run deploy:work-market:cloudflare:dry
npm run economy:deploy -- --env staging --service work-market --file .env
```
