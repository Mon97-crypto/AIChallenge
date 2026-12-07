# TESTING

```bash
npm test                 # Vitest: treasury (ledger, reservations, tiers, modes, shutdown, reconciliation) + AI gate
npm run lint && npm run typecheck && npm run build
# SQL: any PostgreSQL 16 / a Neon branch you can reset. Apply db/migrations/*.sql in order to an EMPTY database first.
PSQL="psql -h HOST -p PORT -U postgres -d DB" npm run test:sql   # on a freshly migrated DB
```
SQL suite covers: exact ₹1,000 seed, idempotent contribution/payments, append-only ledger, unbalanced-tx rejection, spend denials, partial settlement, mode blocking, RLS isolation (genesis_customer / app.user_id), server role cannot rewrite ledger, and a 10-session concurrent-reservation race.
Payments: HMAC helper + disabled-adapter tests. Not yet covered: Playwright e2e, UroPay webhook tests (blocked on docs), download auth tests (features not built).
