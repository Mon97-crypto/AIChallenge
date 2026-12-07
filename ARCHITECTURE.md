# ARCHITECTURE

- **Next.js App Router** (server components; sensitive work server-side only).
- **Treasury** has two twins sharing one specification: the TypeScript `Treasury` class (reference implementation, unit-tested, used for SIMULATION preview) and the Postgres functions (`treasury_post`, `treasury_reserve_spend`, `treasury_settle_reservation`) that are the production authority. Postgres serialises each ledger with `pg_advisory_xact_lock`; the TS class uses a single-writer promise chain. **Parity between the two is currently maintained by hand and by mirrored tests; a Postgres-backed adapter is a roadmap item.**
- **Ledger**: `ledger_transactions` + `ledger_entries`, append-only (triggers incl. TRUNCATE), balanced at commit (deferred constraint trigger), idempotency key unique. Separate `ledger` column keeps SIMULATION/SANDBOX/LIVE apart.
- **Spend flow**: mode → permitted → bounded → spendable → daily/category/weekly/provider/concurrency → atomic reserve → execute → settle actual → release remainder. Obligations (paid-order fulfilment) may use the operating buffer but never the protected reserve.
- **Spendable** = settled cash − protected reserve − operating buffer − refund/tax liabilities − active reservations. Captured-but-unsettled money sits in `GATEWAY_PENDING` and is never spendable.
- **AI**: proposals validated by a strict Zod allowlist; approval is derived by code, never by model text.
