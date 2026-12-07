# BUSINESS RULES

- Seed: exactly 100,000 paise = 40,000 protected reserve + 30,000 AI + 20,000 growth + 10,000 contingency (parts of the seed, not extra).
- Daily discretionary cap by reconciled capital: <₹500 → 0; ₹500 → ₹2; ₹1,000 → ₹5; ₹2,500 → ₹15; ₹5,000 → ₹30; ₹10,000 → ₹75; ₹25,000 → ₹150; ₹50,000+ → ₹300. **Note:** at exactly ₹1,000 any spend drops capital below the tier boundary, so the effective cap becomes ₹2/day until revenue restores it. This follows the charter literally and is deliberately conservative.
- Default policy: marketing spend is 0 (no paid acquisition before organic validation); AI spend ≤ ₹3/day, ≤ ₹0.50/request, ≤ 3 concurrent jobs.
- Modes: SIMULATION (default), SANDBOX, LIVE (founder only), PAUSED, WIND_DOWN. Checkout is enabled only in SIMULATION/SANDBOX/LIVE with safe fulfilment funds (PAUSED also disables new checkout — a conservative interpretation). Downloads/refunds/support for existing customers work in every mode.
- **Zero-capital hard stop:** if settled cash reaches ₹0 the ledger latches WIND_DOWN automatically (TypeScript `Treasury` and a Postgres trigger). New sales and spending stop; existing customers keep downloads/refunds. Only the founder can release it.
- Only the founder changes mode, policy, budgets, shutdown. SYSTEM may only tighten (PAUSED/WIND_DOWN). AI can do neither.
- Products (paise): 2,900 / 4,900 / 9,900. No fake reviews, statistics or guarantees.
