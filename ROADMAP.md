# ROADMAP

- [x] **A. Foundation (partial)** — Next.js/TS strict/Tailwind scaffold, 35-table Neon-compatible migrations, RLS, security headers, fail-closed admin gate, minimal storefront + admin overview.
  - [ ] A2 Founder login + session (Neon has no auth; pick Auth.js/own signed sessions); shadcn/ui components; remaining admin pages.
- [x] **B. Financial core** — ledger, reservations, policy tiers, modes, shutdown latch, depletion/wind-down, reconciliation. (Not yet: Postgres-backed adapter for the TS `Treasury` calling the SQL functions; founder reconciliation UI.)
- [ ] **C. Marketplace** — product pages, configuration forms (Zod), free previews, accounts, legal pages, EN/Hinglish i18n.
- [ ] **D. Payment & delivery** — UroPay adapter (read official docs first; currently disabled stub), raw-body webhook signature verification, idempotent `payment_events`, fulfilment queue, AI provider abstraction, PDF generation, private object storage (Neon has none), signed downloads.
- [ ] **E. AI business manager** — decision persistence/UI, restricted tools, scheduled cycles, experiments engine.
- [ ] **F. Marketing** — drafts, approval queue, UTM attribution, manual-export publishing.
- [ ] **G. Analytics** — reports, milestone/stage gating, public `/experiment` on real data (founder toggle).
- [ ] **H. Production readiness** — Playwright e2e, security review, Vercel cron, deployment verification.
