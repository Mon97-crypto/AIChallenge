# DEPLOYMENT (draft — not yet verified end-to-end)

1. `npm install`; copy `.env.example` → `.env.local`.
2. Create a Supabase project; apply `supabase/migrations/*.sql` in order (`supabase db push` or SQL editor). Migrations were verified on PostgreSQL 16 with stubbed Supabase roles, not on a hosted Supabase project.
3. Provision the founder: create the auth user, then `insert into profiles ...; insert into admin_roles(user_id,role) values ('<uuid>','FOUNDER');`.
4. Vercel: import repo, set env vars from `.env.example` (server-only secrets must not be `NEXT_PUBLIC_*`), keep `APP_MODE=SIMULATION`.
5. Cron (Phase E/H): Vercel Cron with `CRON_SECRET`; schedules in UTC converted from Asia/Kolkata (IST = UTC+5:30).
6. Razorpay (Phase D): test keys only; webhook endpoint `/api/webhooks/razorpay` with `RAZORPAY_WEBHOOK_SECRET`.
7. Going LIVE requires the founder to change `operating_state.mode`; the AI cannot.
8. Emergency shutdown: founder sets `operating_state.shutdown_latched=true, mode='WIND_DOWN'` (admin button planned in "Shutdown controls").
