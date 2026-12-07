# SECURITY

Implemented: secure headers, fail-closed admin gate, RLS default-deny with `force row level security`, customers isolated to own rows, treasury functions executable only by `service_role`, append-only ledger/audit, AI cannot call founder-only methods (tested), strict AI proposal schema.
Not yet implemented (see ROADMAP): Supabase Auth sessions, rate limiting, CSRF on mutations, raw-body Razorpay signature verification, signed downloads, retention/export/deletion workflows, prompt-injection handling of customer inputs at generation time, dependency audit in CI (`npm audit` currently reports 0 vulnerabilities).
Reporting: contact the founder. Secrets live only in environment variables (see `.env.example`).
