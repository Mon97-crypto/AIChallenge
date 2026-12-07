# SECURITY

Implemented: secure headers, fail-closed admin gate, RLS default-deny with `force row level security`, customers isolated to own rows, treasury functions executable only by `genesis_server`; `genesis_server` also cannot UPDATE/DELETE/TRUNCATE ledger or audit tables, append-only ledger/audit, AI cannot call founder-only methods (tested), strict AI proposal schema.
Not yet implemented (see ROADMAP): founder authentication/sessions, rate limiting, CSRF on mutations, raw-body UroPay webhook verification (scheme unverified; adapter rejects all webhooks until implemented), signed downloads, retention/export/deletion workflows, prompt-injection handling of customer inputs at generation time, dependency audit in CI (`npm audit` currently reports 0 vulnerabilities).
Reporting: contact the founder. Secrets live only in environment variables (see `.env.example`).
