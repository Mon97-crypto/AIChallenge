# PROJECT GENESIS / PENNY AI

A supervised, budget-constrained, AI-operated microbusiness experiment: a digital marketplace of small-business marketing kits for Indian customers, started with ₹1,000 of founder capital.

> **Honest framing.** The charter's milestones (₹2,500 → ₹1,00,000) are aspirational, not forecasts. Nothing here guarantees revenue, and ₹10,00,000 from ₹1,000 (1,000×) is not a realistic expectation for this business. The system is built to *measure* what happens, lose at most the seed capital, and never fake results.

## Status (what is real vs. not yet built)

| Area | Status | Verified how |
|---|---|---|
| Treasury controller (double-entry ledger, reservations, policy tiers, modes, shutdown latch, reconciliation) | **Built** (`src/lib/treasury`) | 45 Vitest tests |
| Postgres schema (35 tables), append-only ledger/audit, balanced-transaction trigger, atomic `treasury_reserve_spend`, RLS | **Built** (`supabase/migrations`) | Applied to real PostgreSQL 16; SQL invariant suite + 10-session race test |
| AI proposal gate (Zod allowlist, forced approvals) | **Built** (`src/lib/ai/decision.ts`) | Vitest |
| Storefront (home, products), `/experiment`, founder `/admin` overview | **Minimal** — SIMULATION data, labelled | `next build`, manual prod check that `/admin` fails closed |
| Supabase Auth founder login | **Not built** — gate fails closed in production | — |
| Razorpay checkout/webhooks, AI content generation, storage/downloads | **Not built** (Phase D) | — |
| Scheduler, experiments engine, marketing studio, full analytics | **Not built** (Phases E–G) | — |
| Playwright e2e, Vercel deployment | **Not built / not verified** (Phase H) | — |

No credentials were available; no third-party integration has been verified. Default mode is SIMULATION; nothing can charge money or call a paid API.

## Quick start
```bash
npm install
cp .env.example .env.local
npm run dev            # http://localhost:3000  (/admin works only in dev + SIMULATION)
npm test               # treasury + AI gate unit tests
npm run lint && npm run typecheck && npm run build
```
SQL tests need a Postgres: see TESTING.md. See ROADMAP.md for what comes next, DEPLOYMENT.md for hosting.
