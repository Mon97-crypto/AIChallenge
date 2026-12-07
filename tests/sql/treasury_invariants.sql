-- Run against a freshly migrated DB. Fails (non-zero exit) on any broken invariant.
\set ON_ERROR_STOP on
create or replace function t_expect_denied(p_sql text, p_code text) returns void language plpgsql as $$
begin
  begin execute p_sql; exception when others then
    if sqlerrm like '%' || p_code || '%' then return; end if;
    raise exception 'expected % but got: %', p_code, sqlerrm;
  end;
  raise exception 'expected denial % but statement succeeded: %', p_code, p_sql;
end $$;

do $$ begin
  assert account_balance('SIMULATION','BANK_SETTLED') = 100000, 'initial capital must be exactly 100000 paise';
  perform treasury_seed('SIMULATION'); perform treasury_seed('SIMULATION');
  assert account_balance('SIMULATION','BANK_SETTLED') = 100000, 'duplicate founder contribution must be a no-op';
  assert (select count(*) from ledger_transactions where kind='FOUNDER_CONTRIBUTION') = 1;
  assert (select allocation_paise from budget_categories where ledger='SIMULATION' and code='AI')
       + (select allocation_paise from budget_categories where ledger='SIMULATION' and code='GROWTH')
       + (select allocation_paise from budget_categories where ledger='SIMULATION' and code='CONTINGENCY') + 40000 = 100000;
end $$;

-- append-only
select t_expect_denied($$update ledger_entries set debit = 1$$, 'append-only');
select t_expect_denied($$delete from ledger_transactions$$, 'append-only');
select t_expect_denied($$truncate ledger_entries$$, 'append-only');
select t_expect_denied($$update audit_logs set detail='x'$$, 'append-only');
-- (unbalanced-transaction rejection is deferred to commit; asserted in run.sh)

-- duplicate payment webhook posts revenue once; pending is not spendable
do $$ declare before_cash bigint; begin
  perform treasury_post('SIMULATION','PAYMENT_CAPTURED','payment:p1','','t','[{"account":"GATEWAY_PENDING","debit":2900},{"account":"REVENUE_SALES","credit":2900}]'::jsonb);
  perform treasury_post('SIMULATION','PAYMENT_CAPTURED','payment:p1','','t','[{"account":"GATEWAY_PENDING","debit":2900},{"account":"REVENUE_SALES","credit":2900}]'::jsonb);
  assert account_balance('SIMULATION','REVENUE_SALES') = 2900, 'duplicate webhook must not duplicate revenue';
  assert account_balance('SIMULATION','BANK_SETTLED') = 100000, 'pending settlement must not be cash';
end $$;

-- spend rules (capital 100000 => daily cap 500)
update spending_policies set max_cost_per_request = 400, max_concurrent = 10,
  daily_category_limit = '{"AI_PROCESSING":10000,"MARKETING":10000}', weekly_category_limit = '{"AI_PROCESSING":10000,"MARKETING":10000}',
  provider_daily_limit = '{"gemini":10000}' where ledger = 'SIMULATION';
select t_expect_denied($$select treasury_reserve_spend('SIMULATION','a1','AI_PROCESSING','rogue',10,'DISCRETIONARY','ai:x','AI')$$, 'PROVIDER_LIMIT');
select t_expect_denied($$select treasury_reserve_spend('SIMULATION','a2','AI_PROCESSING','gemini',0,'DISCRETIONARY','ai:x','AI')$$, 'COST_NOT_BOUNDED');
select t_expect_denied($$select treasury_reserve_spend('SIMULATION','a3','AI_PROCESSING','gemini',401,'DISCRETIONARY','ai:x','AI')$$, 'PER_REQUEST_LIMIT');
select t_expect_denied($$select treasury_reserve_spend('SIMULATION','a4','AI_PROCESSING','gemini',10,'OBLIGATION','ai:x','AI')$$, 'ACTION_NOT_PERMITTED');
do $$ declare r1 uuid; r2 uuid; begin
  r1 := treasury_reserve_spend('SIMULATION','ok1','AI_PROCESSING','gemini',300,'DISCRETIONARY','ai:x','AI');
  assert r1 = treasury_reserve_spend('SIMULATION','ok1','AI_PROCESSING','gemini',300,'DISCRETIONARY','ai:x','AI'), 'idempotent';
end $$;
select t_expect_denied($$select treasury_reserve_spend('SIMULATION','ok2','AI_PROCESSING','gemini',300,'DISCRETIONARY','ai:x','AI')$$, 'DAILY_BUDGET_EXCEEDED');
-- settle partially: releases the unused remainder, posts expense
do $$ declare r uuid; begin
  select id into r from spending_reservations where idempotency_key='ok1';
  perform treasury_settle_reservation(r, 120); perform treasury_settle_reservation(r, 120);
  assert account_balance('SIMULATION','EXP_AI') = 120, 'expense recorded once';
  assert account_balance('SIMULATION','BANK_SETTLED') = 100000-120;
  assert (select status from spending_reservations where id=r) = 'SETTLED';
end $$;
-- marketing: protected reserve + refund obligation leave zero spendable
do $$ begin
  perform treasury_post('SIMULATION','REFUND_OBLIGATION','ro1','','t','[{"account":"REVENUE_SALES","debit":2900},{"account":"LIAB_REFUNDS","credit":2900}]'::jsonb);
  update spending_policies set protected_reserve = 99880 - 2900 - 100 where ledger='SIMULATION';  -- leaves exactly 100 spendable after buffer
  update spending_policies set min_operating_buffer = 0 where ledger='SIMULATION';
end $$;
select t_expect_denied($$select treasury_reserve_spend('SIMULATION','m1','MARKETING','gemini',200,'DISCRETIONARY','ai:x','AI')$$, 'INSUFFICIENT_SPENDABLE_CAPITAL');
update spending_policies set protected_reserve = 99880 - 2900 where ledger='SIMULATION';
select t_expect_denied($$select treasury_reserve_spend('SIMULATION','m2','MARKETING','gemini',10,'DISCRETIONARY','ai:x','AI')$$, 'ZERO_SPENDABLE');
-- paused mode blocks discretionary spend
update operating_state set mode='PAUSED' where ledger='SIMULATION';
select t_expect_denied($$select treasury_reserve_spend('SIMULATION','p1','AI_PROCESSING','gemini',10,'DISCRETIONARY','ai:x','AI')$$, 'MODE_NOT_PERMITTED');
update operating_state set mode='SIMULATION' where ledger='SIMULATION';

-- RLS: customers are isolated
insert into profiles(id,email) values ('00000000-0000-0000-0000-00000000000a','a@x'),('00000000-0000-0000-0000-00000000000b','b@x');
insert into orders(ledger,user_id,total_paise,idempotency_key) values ('SIMULATION','00000000-0000-0000-0000-00000000000a',2900,'o-a'),('SIMULATION','00000000-0000-0000-0000-00000000000b',2900,'o-b');
insert into products(slug,name,price_paise,active) values ('p-live','P',2900,true),('p-draft','D',2900,false);
set role genesis_customer; set app.user_id = '00000000-0000-0000-0000-00000000000a';
do $$ begin
  assert (select count(*) from orders) = 1, 'customer sees only own orders';
  assert (select count(*) from products) = 1, 'customer sees only active products';
  assert (select count(*) from ledger_entries) = 0, 'customer cannot read ledger';
  assert (select count(*) from operating_state) = 0, 'customer cannot read operating state';
  assert (select count(*) from audit_logs) = 0 and (select count(*) from admin_roles) = 0;
end $$;
select t_expect_denied($$update products set price_paise = 1$$, 'permission denied');
select t_expect_denied($$insert into ledger_transactions(ledger,kind,idempotency_key,actor) values ('LIVE','X','hack','me')$$, 'permission denied');
select t_expect_denied($$select treasury_post('SIMULATION','X','hack2','','me','[]'::jsonb)$$, 'permission denied');
reset role;
-- the server role cannot rewrite history either
set role genesis_server;
select t_expect_denied($$update ledger_entries set debit = 1$$, 'permission denied');
select t_expect_denied($$delete from audit_logs$$, 'permission denied');
do $$ begin assert (select count(*) from orders) = 2, 'server role bypasses RLS'; end $$;
reset role;
-- founder can read admin tables
insert into admin_roles(user_id, role) select id,'FOUNDER' from profiles where email='a@x';
set role genesis_customer;
do $$ begin assert (select count(*) from ledger_entries) > 0, 'founder can read ledger'; end $$;
reset role;
\echo ALL SQL INVARIANTS PASSED
