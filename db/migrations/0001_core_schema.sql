-- PROJECT GENESIS 0001: core schema. Money = bigint paise. Idempotency keys are UNIQUE.
create extension if not exists pgcrypto;

create table profiles (
  id uuid primary key,                       -- app-level user id (set as app.user_id per transaction)
  email text not null,
  display_name text,
  created_at timestamptz not null default now()
);
create table admin_roles (
  user_id uuid primary key references profiles(id) on delete cascade,
  role text not null check (role in ('FOUNDER')),
  created_at timestamptz not null default now()
);
create table business_config (
  key text primary key, value jsonb not null, updated_at timestamptz not null default now()
);
insert into business_config(key,value) values
  ('public_reporting_enabled','false'), ('timezone','"Asia/Kolkata"'), ('launch_date','null');

create table operating_state (
  ledger text primary key check (ledger in ('SIMULATION','SANDBOX','LIVE')),
  mode text not null default 'SIMULATION' check (mode in ('SIMULATION','SANDBOX','LIVE','PAUSED','WIND_DOWN')),
  shutdown_latched boolean not null default false,
  updated_by text not null default 'system:init',
  updated_at timestamptz not null default now()
);
insert into operating_state(ledger, mode) values ('SIMULATION','SIMULATION'),('SANDBOX','PAUSED'),('LIVE','PAUSED');

-- ===== accounting =====
create table financial_accounts (
  code text primary key,
  type text not null check (type in ('ASSET','EQUITY','REVENUE','EXPENSE','LIABILITY')),
  contra boolean not null default false
);
insert into financial_accounts(code,type,contra) values
 ('BANK_SETTLED','ASSET',false),('GATEWAY_PENDING','ASSET',false),('FOUNDER_CAPITAL','EQUITY',false),
 ('FOUNDER_WITHDRAWALS','EQUITY',true),('REVENUE_SALES','REVENUE',false),('EXP_AI','EXPENSE',false),
 ('EXP_HOSTING','EXPENSE',false),('EXP_MARKETING','EXPENSE',false),('EXP_GATEWAY_FEES','EXPENSE',false),
 ('EXP_GATEWAY_FEE_TAX','EXPENSE',false),('EXP_OTHER','EXPENSE',false),('LIAB_REFUNDS','LIABILITY',false),
 ('LIAB_TAX','LIABILITY',false);

create table ledger_transactions (
  id uuid primary key default gen_random_uuid(),
  ledger text not null check (ledger in ('SIMULATION','SANDBOX','LIVE')),
  kind text not null,
  idempotency_key text not null unique,
  memo text not null default '',
  actor text not null,
  created_at timestamptz not null default now()
);
create table ledger_entries (
  id bigint generated always as identity primary key,
  transaction_id uuid not null references ledger_transactions(id),
  account text not null references financial_accounts(code),
  debit bigint not null default 0 check (debit >= 0),
  credit bigint not null default 0 check (credit >= 0),
  check (not (debit > 0 and credit > 0)),
  check (debit > 0 or credit > 0)
);
create index on ledger_entries(transaction_id);
create index on ledger_entries(account);

create table budget_categories (
  ledger text not null, code text not null check (code in ('AI','GROWTH','CONTINGENCY')),
  allocation_paise bigint not null check (allocation_paise >= 0),
  primary key (ledger, code)
);
create table spending_policies (
  ledger text primary key,
  max_cost_per_request bigint not null default 50 check (max_cost_per_request >= 0),
  max_requests_per_day int not null default 200,
  max_concurrent int not null default 3,
  protected_reserve bigint not null default 40000,
  min_operating_buffer bigint not null default 10000,
  daily_category_limit jsonb not null default '{"AI_PROCESSING":300,"MARKETING":0,"HOSTING":0,"OTHER":0}',
  weekly_category_limit jsonb not null default '{"AI_PROCESSING":1500,"MARKETING":0,"HOSTING":0,"OTHER":0}',
  provider_daily_limit jsonb not null default '{"gemini":300,"openai":300,"anthropic":300}',
  reservation_ttl_seconds int not null default 300,
  updated_by text not null default 'system:init',
  updated_at timestamptz not null default now()
);
create table spending_reservations (
  id uuid primary key default gen_random_uuid(),
  ledger text not null,
  idempotency_key text not null unique,
  spend_category text not null check (spend_category in ('AI_PROCESSING','MARKETING','HOSTING','OTHER')),
  budget text not null check (budget in ('AI','GROWTH','CONTINGENCY')),
  provider text not null,
  kind text not null check (kind in ('DISCRETIONARY','OBLIGATION')),
  max_cost_paise bigint not null check (max_cost_paise > 0),
  actual_cost_paise bigint check (actual_cost_paise >= 0),
  status text not null default 'ACTIVE' check (status in ('ACTIVE','SETTLED','RELEASED','EXPIRED')),
  day_key date not null, week_key text not null,
  actor text not null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null
);
create index on spending_reservations(ledger, status);
create index on spending_reservations(ledger, day_key);

-- ===== catalogue & orders =====
create table product_categories (id uuid primary key default gen_random_uuid(), slug text unique not null, name text not null, active boolean not null default true);
create table products (
  id uuid primary key default gen_random_uuid(),
  slug text unique not null, category_id uuid references product_categories(id),
  name text not null, summary text not null default '',
  price_paise bigint not null check (price_paise > 0),
  active boolean not null default false, created_at timestamptz not null default now()
);
create table product_versions (
  id uuid primary key default gen_random_uuid(), product_id uuid not null references products(id),
  version int not null, price_paise bigint not null check (price_paise > 0), spec jsonb not null default '{}',
  created_at timestamptz not null default now(), unique (product_id, version)
);
create table orders (
  id uuid primary key default gen_random_uuid(),
  ledger text not null check (ledger in ('SIMULATION','SANDBOX','LIVE')),
  user_id uuid references profiles(id),
  status text not null default 'CREATED' check (status in ('CREATED','PAID','FULFILLING','DELIVERED','REFUND_PENDING','REFUNDED','FAILED')),
  total_paise bigint not null check (total_paise > 0),
  gateway_order_id text unique, idempotency_key text not null unique,
  created_at timestamptz not null default now()
);
create table order_items (
  id uuid primary key default gen_random_uuid(), order_id uuid not null references orders(id),
  product_version_id uuid not null references product_versions(id),
  price_paise bigint not null check (price_paise > 0), config jsonb not null default '{}'
);
create table payment_events (
  id uuid primary key default gen_random_uuid(),
  gateway_event_id text not null unique,          -- replay / duplicate protection
  event_type text not null, order_id uuid references orders(id), payload jsonb not null,
  received_at timestamptz not null default now(), processed_at timestamptz
);
create table settlements (
  id uuid primary key default gen_random_uuid(), gateway_settlement_id text not null unique,
  ledger text not null, gross_paise bigint not null, fee_paise bigint not null default 0, fee_tax_paise bigint not null default 0,
  settled_at timestamptz, reconciled_at timestamptz, reconciled_by uuid references profiles(id)
);
create table refund_requests (
  id uuid primary key default gen_random_uuid(), order_id uuid not null references orders(id),
  reason text not null, amount_paise bigint not null check (amount_paise > 0),
  status text not null default 'REQUESTED' check (status in ('REQUESTED','APPROVED','PAID','REJECTED')),
  created_at timestamptz not null default now()
);
create table generated_assets (
  id uuid primary key default gen_random_uuid(), order_id uuid not null references orders(id),
  storage_path text not null, mime_type text not null, bytes bigint, created_at timestamptz not null default now()
);
create table download_tokens (
  id uuid primary key default gen_random_uuid(), asset_id uuid not null references generated_assets(id),
  token_hash text not null unique, expires_at timestamptz not null, used_count int not null default 0
);

-- ===== AI & experiments =====
create table ai_runs (id uuid primary key default gen_random_uuid(), module text not null, provider text not null, model text not null,
  reservation_id uuid references spending_reservations(id), status text not null, started_at timestamptz not null default now(), finished_at timestamptz);
create table ai_usage (id uuid primary key default gen_random_uuid(), run_id uuid not null references ai_runs(id),
  input_tokens int not null default 0, output_tokens int not null default 0, cost_paise bigint not null default 0 check (cost_paise >= 0));
create table ai_decisions (
  id uuid primary key default gen_random_uuid(), created_at timestamptz not null default now(),
  action_type text not null, objective text not null, evidence_ids jsonb not null default '[]',
  estimated_cost_paise bigint not null, maximum_cost_paise bigint not null,
  expected_benefit text not null, success_metric text not null, risk_level text not null,
  requires_approval boolean not null, parameters jsonb not null default '{}',
  status text not null default 'PROPOSED' check (status in ('PROPOSED','REJECTED','AWAITING_APPROVAL','APPROVED','EXECUTED','FAILED')),
  execution_result jsonb, measured_outcome jsonb
);
create table experiments (
  id uuid primary key default gen_random_uuid(), hypothesis text not null, segment text not null,
  product_id uuid references products(id), channel text not null, max_budget_paise bigint not null check (max_budget_paise >= 0),
  starts_on date, evaluates_on date, success_criteria text not null, stop_loss text not null,
  status text not null default 'DRAFT' check (status in ('DRAFT','APPROVED','ACTIVE','COMPLETED','FAILED','PAUSED','INCONCLUSIVE')),
  results jsonb
);
create table experiment_metrics (id bigint generated always as identity primary key, experiment_id uuid not null references experiments(id),
  metric text not null, value numeric not null, recorded_at timestamptz not null default now());
create table marketing_campaigns (id uuid primary key default gen_random_uuid(), name text not null, utm_campaign text unique not null,
  channel text not null, max_lifetime_spend_paise bigint not null default 0, status text not null default 'DRAFT');
create table marketing_content (id uuid primary key default gen_random_uuid(), campaign_id uuid references marketing_campaigns(id),
  body text not null, status text not null default 'DRAFT' check (status in ('DRAFT','PENDING_APPROVAL','APPROVED','PUBLISHED','REJECTED')),
  scheduled_for timestamptz, created_at timestamptz not null default now());
create table approval_requests (id uuid primary key default gen_random_uuid(), subject_type text not null, subject_id uuid not null,
  summary text not null, status text not null default 'PENDING' check (status in ('PENDING','APPROVED','REJECTED')),
  decided_by uuid references profiles(id), decided_at timestamptz, created_at timestamptz not null default now());
create table customer_feedback (id uuid primary key default gen_random_uuid(), order_id uuid references orders(id), rating int check (rating between 1 and 5),
  comment text, publish_permission boolean not null default false, created_at timestamptz not null default now());
create table scheduled_jobs (name text primary key, cron_utc text not null, max_duration_seconds int not null, max_cost_paise bigint not null default 0, enabled boolean not null default true);
create table job_executions (id uuid primary key default gen_random_uuid(), job_name text not null references scheduled_jobs(name),
  run_key text not null, status text not null, started_at timestamptz not null default now(), finished_at timestamptz, log jsonb not null default '[]',
  unique (job_name, run_key));            -- idempotency / execution lock
create table analytics_events (id bigint generated always as identity primary key, event text not null, utm jsonb, order_id uuid, created_at timestamptz not null default now());
create table system_alerts (id uuid primary key default gen_random_uuid(), severity text not null, code text not null, message text not null,
  created_at timestamptz not null default now(), acknowledged_at timestamptz);
create table audit_logs (id bigint generated always as identity primary key, at timestamptz not null default now(), actor text not null, action text not null, detail text not null default '');
create table capital_milestones (target_paise bigint primary key, reached_at timestamptz, label text not null);
insert into capital_milestones(target_paise,label) values
 (100000,'₹1,000'),(250000,'₹2,500'),(500000,'₹5,000'),(1000000,'₹10,000'),(2500000,'₹25,000'),(5000000,'₹50,000'),(10000000,'₹1,00,000');
