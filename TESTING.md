# TESTING

```bash
npm test                 # Vitest: treasury (ledger, reservations, tiers, modes, shutdown, reconciliation) + AI gate
npm run lint && npm run typecheck && npm run build
# SQL (needs PostgreSQL 16 with Supabase role stubs: anon, authenticated, service_role, auth.uid())
PSQL="psql -h HOST -p PORT -U postgres -d DB" npm run test:sql   # on a freshly migrated DB
```
SQL suite covers: exact ₹1,000 seed, idempotent contribution/payments, append-only ledger, unbalanced-tx rejection, spend denials, partial settlement, mode blocking, RLS isolation, and a 10-session concurrent-reservation race.
Not yet covered: Playwright e2e, webhook signature tests, download auth tests (features not built).
