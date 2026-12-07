# DEPLOYMENT (draft — not verified on Neon or Vercel yet)

1. `npm install`; copy `.env.example` → `.env.local`.
2. **Neon:** create a project; use a *branch* for testing. Apply `db/migrations/0000…0003` in order with the owner connection string (psql or Neon SQL editor). Migrations were verified on plain PostgreSQL 16, not yet on a Neon project.
3. Create a login for the `genesis_server` role (`alter role genesis_server login password '…'`) and use *its* pooled connection string as `DATABASE_URL`. Never use the owner string in the app.
4. Founder: insert a row in `profiles`, then `insert into admin_roles(user_id, role) values ('<uuid>','FOUNDER');`. Founder login/session code is not built yet (roadmap A2) — `/admin` stays locked in production until it is.
5. **Vercel:** import repo, set env vars from `.env.example` (secrets never `NEXT_PUBLIC_*`), keep `APP_MODE=SIMULATION`.
6. **UroPay:** obtain account + sandbox/test credentials; read UroPay's official docs; implement `src/lib/payments/uropay.ts` and its tests. Until then checkout stays disabled by design.
7. Cron (Phase E/H): Vercel Cron with `CRON_SECRET`; schedules in UTC converted from IST (UTC+5:30).
8. LIVE requires the founder to change `operating_state.mode`; the AI cannot.
9. Emergency shutdown: founder sets `operating_state.shutdown_latched=true, mode='WIND_DOWN'` (admin button planned).
