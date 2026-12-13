# Banking (`services/banking`)

Standalone Fibre World service owning double-entry Fibre Credit (FC) accounts, contract escrow, and living-cost debits (`fibre-banking-v1`, [ADR-0047](../../docs/decisions/ADR-0047-economic-participation.md)).

## Authority boundary

- **Owns:** actor accounts (`thread`, `human`, `org`, `system`), immutable double-entry ledger journals and legs, escrow holds (`held` → `released` | `refunded`), and living-cost accounting.
- **Core invariant:** every posted journal entry balances to zero (`SUM(signed_amount) = 0`), enforced transactionally inside `BankingStore` and auditable via `verifyConservation()`.
- **Does NOT own:** external fiat/crypto payment rails (`payments`), work contracts (`work-market`), or Thread interiority (`world-kernel`).
- **Persistence:** provider-neutral `InfraDriver.state` (`local` SQLite or Cloudflare Durable Object `FibreBankingDurableObject`).

## Endpoints (`fibre-banking-v1`)

- `GET /healthz`, `GET /internal/health/state` — shallow and deep state health (includes conservation check).
- `POST /accounts`, `GET /accounts/:accountId`, `GET /actors/:ownerRef/account` — create and inspect accounts and balances.
- `POST /transfers` — idempotent double-entry credit/debit transfers (`operationKey`).
- `POST /escrows`, `POST /escrows/:escrowId/release`, `POST /escrows/:escrowId/refund` — buyer escrow lifecycle bound to `contractId`.
- `GET /journals` — paginated double-entry journal history.

## Testing & deployment

```bash
npm run test:focused -- services/banking/test/banking.test.mjs
npm run deploy:banking:cloudflare:dry
npm run economy:deploy -- --env staging --service banking --file .env
```
