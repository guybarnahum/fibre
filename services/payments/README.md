# Payments (`services/payments`)

Standalone Fibre World service isolating external payment rails (Stripe/card/crypto/etc.) from Fibre's internal Banking ledger (`fibre-payments-v1`, [ADR-0047](../../docs/decisions/ADR-0047-economic-participation.md)).

## Authority boundary

- **Owns:** external deposit intents, idempotent provider webhook ingestion (`providerEventId`), external payout requests, and settlement correlation to `banking` journal entries.
- **Core invariant:** every external money-in/money-out transition settles into `banking` through an injected `bankingClient` port (Cloudflare `env.BANKING` Service Binding or local HTTP/in-memory adapter) using deterministic idempotency keys — duplicate webhooks never double-credit.
- **Does NOT own:** internal account balances (`banking`), work offers (`work-market`), or Thread state (`world-kernel`).
- **Persistence:** provider-neutral `InfraDriver.state` (`local` SQLite or Cloudflare Durable Object `FibrePaymentsDurableObject`).

## Endpoints (`fibre-payments-v1`)

- `GET /healthz`, `GET /internal/health/state` — shallow and deep state health.
- `POST /deposits`, `GET /deposits/:depositId` — create and inspect external deposit intents.
- `POST /webhooks/:provider` — idempotent provider webhook handler settling verified deposits into Banking.
- `POST /payouts`, `GET /payouts/:payoutId` — initiate and track external payouts backed by Banking debits.

## Testing & deployment

```bash
npm run test:focused -- services/payments/test/payments.test.mjs
npm run deploy:payments:cloudflare:dry
npm run economy:deploy -- --env staging --service payments --file .env
```
