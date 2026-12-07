# CLAUDE.md — rules for AI contributors

- Money is **integer paise**. Never floats. Format only at the UI edge (`formatINR`).
- The treasury (`src/lib/treasury`, `supabase/migrations/0002`) is deterministic and independent of any LLM. LLM output is only a *proposal* (`src/lib/ai/decision.ts`).
- Never let AI-triggered code path call `setMode`, `setPolicy`, `setBudget`, `engageShutdown`, `releaseShutdown`, `recordFounder*`, or `reconcileBank`. These require a FOUNDER actor.
- Never mix ledgers: SIMULATION / SANDBOX / LIVE are separate books.
- No live payments, paid APIs, paid ads or auto-publishing without explicit founder approval. No fake reviews, stats or purchase notifications.
- Never commit secrets. Do not claim an integration is verified unless it was exercised with real credentials.
- After each phase: `npm test && npm run lint && npm run typecheck && npm run build` (+ `npm run test:sql`).
