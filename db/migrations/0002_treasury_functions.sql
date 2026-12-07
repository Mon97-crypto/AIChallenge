-- PROJECT GENESIS 0002: ledger invariants + atomic treasury functions.

-- Append-only enforcement (applies to every role incl. genesis_server; only a superuser migration can drop triggers).
create function forbid_mutation() returns trigger language plpgsql as $$
begin raise exception '% is append-only (% blocked)', tg_table_name, tg_op using errcode = '42501'; end $$;
create trigger ledger_tx_append_only before update or delete on ledger_transactions for each row execute function forbid_mutation();
create trigger ledger_entries_append_only before update or delete on ledger_entries for each row execute function forbid_mutation();
create trigger audit_append_only before update or delete on audit_logs for each row execute function forbid_mutation();
create trigger payment_events_no_delete before delete on payment_events for each row execute function forbid_mutation();
create trigger ledger_tx_no_truncate before truncate on ledger_transactions for each statement execute function forbid_mutation();
create trigger ledger_entries_no_truncate before truncate on ledger_entries for each statement execute function forbid_mutation();
create trigger audit_no_truncate before truncate on audit_logs for each statement execute function forbid_mutation();

-- Every transaction must balance (checked at commit).
create function assert_tx_balanced() returns trigger language plpgsql as $$
declare d bigint; c bigint;
begin
  select coalesce(sum(debit),0), coalesce(sum(credit),0) into d, c from ledger_entries where transaction_id = new.transaction_id;
  if d <> c then raise exception 'unbalanced ledger transaction % (debit % <> credit %)', new.transaction_id, d, c; end if;
  return null;
end $$;
create constraint trigger ledger_balanced after insert on ledger_entries
  deferrable initially deferred for each row execute function assert_tx_balanced();

create function account_balance(p_ledger text, p_account text) returns bigint language sql stable as $$
  select coalesce(sum(case when fa.type in ('ASSET','EXPENSE') or fa.contra then e.debit - e.credit else e.credit - e.debit end), 0)::bigint
  from ledger_entries e join ledger_transactions t on t.id = e.transaction_id
  join financial_accounts fa on fa.code = e.account
  where t.ledger = p_ledger and e.account = p_account
$$;

create function daily_cap_for_capital(p bigint) returns bigint language sql immutable as $$
  select case when p >= 5000000 then 30000 when p >= 2500000 then 15000 when p >= 1000000 then 7500
              when p >= 500000 then 3000 when p >= 250000 then 1500 when p >= 100000 then 500
              when p >= 50000 then 200 else 0 end::bigint
$$;

-- Idempotent ledger posting. p_entries: [{"account":"...","debit":n,"credit":n}, ...]
create function treasury_post(p_ledger text, p_kind text, p_key text, p_memo text, p_actor text, p_entries jsonb)
returns uuid language plpgsql as $$
declare v_id uuid; e jsonb;
begin
  perform pg_advisory_xact_lock(hashtext('treasury:' || p_ledger));
  select id into v_id from ledger_transactions where idempotency_key = p_key;
  if found then return v_id; end if;
  insert into ledger_transactions(ledger, kind, idempotency_key, memo, actor) values (p_ledger, p_kind, p_key, p_memo, p_actor) returning id into v_id;
  for e in select * from jsonb_array_elements(p_entries) loop
    insert into ledger_entries(transaction_id, account, debit, credit)
    values (v_id, e->>'account', coalesce((e->>'debit')::bigint,0), coalesce((e->>'credit')::bigint,0));
  end loop;
  insert into audit_logs(actor, action, detail) values (p_actor, 'LEDGER_' || p_kind, p_key);
  return v_id;
end $$;

create function treasury_reserve_spend(
  p_ledger text, p_key text, p_category text, p_provider text, p_max bigint, p_kind text, p_actor text, p_actor_kind text
) returns uuid language plpgsql as $$
declare
  pol spending_policies%rowtype; st operating_state%rowtype; v_id uuid;
  cash bigint; refunds bigint; tax bigint; reserved bigint; spendable bigint; free bigint;
  v_budget text; v_day date; v_week text; used bigint; lim bigint; cap bigint; alloc bigint;
begin
  perform pg_advisory_xact_lock(hashtext('treasury:' || p_ledger));        -- single writer per ledger
  select id into v_id from spending_reservations where idempotency_key = p_key;
  if found then return v_id; end if;

  select * into pol from spending_policies where ledger = p_ledger;
  select * into st from operating_state where ledger = p_ledger;
  if pol.ledger is null or st.ledger is null then raise exception 'DENIED:ACTION_NOT_PERMITTED:no policy'; end if;

  -- 1 mode / 2 permitted
  if p_kind = 'DISCRETIONARY' and (st.mode <> p_ledger or st.shutdown_latched) then raise exception 'DENIED:MODE_NOT_PERMITTED:mode %', st.mode; end if;
  if p_actor_kind = 'AI' and p_kind = 'OBLIGATION' then raise exception 'DENIED:ACTION_NOT_PERMITTED:AI obligation'; end if;
  if not (pol.provider_daily_limit ? p_provider) then raise exception 'DENIED:PROVIDER_LIMIT:unapproved provider'; end if;
  -- 3 bounded
  if p_max is null or p_max <= 0 then raise exception 'DENIED:COST_NOT_BOUNDED:max cost'; end if;
  if p_max > pol.max_cost_per_request then raise exception 'DENIED:PER_REQUEST_LIMIT:%', p_max; end if;

  v_budget := case p_category when 'AI_PROCESSING' then 'AI' when 'MARKETING' then 'GROWTH' else 'CONTINGENCY' end;
  v_day := (now() at time zone 'Asia/Kolkata')::date;
  v_week := to_char(v_day, 'IYYY-"W"IW');

  cash := account_balance(p_ledger,'BANK_SETTLED');
  refunds := account_balance(p_ledger,'LIAB_REFUNDS');
  tax := account_balance(p_ledger,'LIAB_TAX');
  select coalesce(sum(max_cost_paise),0) into reserved from spending_reservations where ledger = p_ledger and status = 'ACTIVE';

  if p_kind = 'OBLIGATION' then
    free := cash - pol.protected_reserve - refunds - tax - reserved;
    if p_max > free then raise exception 'DENIED:INSUFFICIENT_SPENDABLE_CAPITAL:obligation'; end if;
  else
    spendable := greatest(0, cash - pol.protected_reserve - pol.min_operating_buffer - refunds - tax - reserved);
    if spendable <= 0 then raise exception 'DENIED:ZERO_SPENDABLE:none'; end if;
    if p_max > spendable then raise exception 'DENIED:INSUFFICIENT_SPENDABLE_CAPITAL:%', spendable; end if;

    cap := daily_cap_for_capital(cash);
    select coalesce(sum(case status when 'ACTIVE' then max_cost_paise else coalesce(actual_cost_paise,0) end),0) into used
      from spending_reservations where ledger = p_ledger and kind = 'DISCRETIONARY' and day_key = v_day and status in ('ACTIVE','SETTLED');
    if used + p_max > cap then raise exception 'DENIED:DAILY_BUDGET_EXCEEDED:cap %', cap; end if;

    lim := coalesce((pol.daily_category_limit->>p_category)::bigint, 0);
    select coalesce(sum(case status when 'ACTIVE' then max_cost_paise else coalesce(actual_cost_paise,0) end),0) into used
      from spending_reservations where ledger = p_ledger and kind = 'DISCRETIONARY' and day_key = v_day and spend_category = p_category and status in ('ACTIVE','SETTLED');
    if used + p_max > lim then raise exception 'DENIED:DAILY_CATEGORY_LIMIT:%', p_category; end if;

    lim := coalesce((pol.weekly_category_limit->>p_category)::bigint, 0);
    select coalesce(sum(case status when 'ACTIVE' then max_cost_paise else coalesce(actual_cost_paise,0) end),0) into used
      from spending_reservations where ledger = p_ledger and kind = 'DISCRETIONARY' and week_key = v_week and spend_category = p_category and status in ('ACTIVE','SETTLED');
    if used + p_max > lim then raise exception 'DENIED:WEEKLY_CATEGORY_LIMIT:%', p_category; end if;

    select allocation_paise into alloc from budget_categories where ledger = p_ledger and code = v_budget;
    select coalesce(sum(case status when 'ACTIVE' then max_cost_paise else coalesce(actual_cost_paise,0) end),0) into used
      from spending_reservations where ledger = p_ledger and kind = 'DISCRETIONARY' and budget = v_budget and status in ('ACTIVE','SETTLED');
    if used + p_max > coalesce(alloc,0) then raise exception 'DENIED:CATEGORY_BUDGET_EXHAUSTED:%', v_budget; end if;

    lim := (pol.provider_daily_limit->>p_provider)::bigint;
    select coalesce(sum(case status when 'ACTIVE' then max_cost_paise else coalesce(actual_cost_paise,0) end),0) into used
      from spending_reservations where ledger = p_ledger and kind = 'DISCRETIONARY' and day_key = v_day and provider = p_provider and status in ('ACTIVE','SETTLED');
    if used + p_max > lim then raise exception 'DENIED:PROVIDER_LIMIT:%', p_provider; end if;

    select count(*) into used from spending_reservations where ledger = p_ledger and kind = 'DISCRETIONARY' and day_key = v_day;
    if used >= pol.max_requests_per_day then raise exception 'DENIED:DAILY_REQUEST_LIMIT:max'; end if;
    select count(*) into used from spending_reservations where ledger = p_ledger and status = 'ACTIVE';
    if used >= pol.max_concurrent then raise exception 'DENIED:CONCURRENCY_LIMIT:max'; end if;
  end if;

  insert into spending_reservations(ledger, idempotency_key, spend_category, budget, provider, kind, max_cost_paise, day_key, week_key, actor, expires_at)
  values (p_ledger, p_key, p_category, v_budget, p_provider, p_kind, p_max, v_day, v_week, p_actor, now() + make_interval(secs => pol.reservation_ttl_seconds))
  returning id into v_id;
  insert into audit_logs(actor, action, detail) values (p_actor, 'RESERVE', v_id::text || ' max ' || p_max);
  return v_id;
end $$;

create function treasury_settle_reservation(p_id uuid, p_actual bigint) returns void language plpgsql as $$
declare r spending_reservations%rowtype; v_acct text;
begin
  select * into r from spending_reservations where id = p_id;
  if not found then raise exception 'unknown reservation'; end if;
  perform pg_advisory_xact_lock(hashtext('treasury:' || r.ledger));
  select * into r from spending_reservations where id = p_id for update;
  if r.status <> 'ACTIVE' then return; end if;                 -- idempotent
  if p_actual is null or p_actual < 0 then raise exception 'invalid actual cost'; end if;
  if p_actual > r.max_cost_paise then
    insert into system_alerts(severity, code, message) values ('CRITICAL','COST_OVERRUN', r.id::text || ' actual ' || p_actual || ' > authorised ' || r.max_cost_paise);
  end if;
  if p_actual > 0 then
    v_acct := case r.spend_category when 'AI_PROCESSING' then 'EXP_AI' when 'MARKETING' then 'EXP_MARKETING' when 'HOSTING' then 'EXP_HOSTING' else 'EXP_OTHER' end;
    perform treasury_post(r.ledger, 'EXPENSE', 'expense:' || r.id, r.spend_category || ' via ' || r.provider, 'system:treasury',
      jsonb_build_array(jsonb_build_object('account', v_acct, 'debit', p_actual), jsonb_build_object('account','BANK_SETTLED','credit', p_actual)));
  end if;
  update spending_reservations set actual_cost_paise = p_actual, status = case when p_actual = 0 then 'RELEASED' else 'SETTLED' end where id = p_id;
end $$;

create function treasury_expire_reservations(p_ledger text) returns int language plpgsql as $$
declare n int;
begin
  perform pg_advisory_xact_lock(hashtext('treasury:' || p_ledger));
  update spending_reservations set status = 'EXPIRED', actual_cost_paise = 0 where ledger = p_ledger and status = 'ACTIVE' and expires_at <= now();
  get diagnostics n = row_count; return n;
end $$;

-- Seed: exactly 100,000 paise founder contribution per ledger, 40/30/20/10 split (parts of, not added to, the 100,000).
create function treasury_seed(p_ledger text) returns void language plpgsql as $$
begin
  insert into spending_policies(ledger) values (p_ledger) on conflict do nothing;
  insert into budget_categories(ledger, code, allocation_paise) values (p_ledger,'AI',30000),(p_ledger,'GROWTH',20000),(p_ledger,'CONTINGENCY',10000) on conflict do nothing;
  perform treasury_post(p_ledger,'FOUNDER_CONTRIBUTION','founder-initial-contribution:' || p_ledger,'Initial founder contribution','founder',
    '[{"account":"BANK_SETTLED","debit":100000},{"account":"FOUNDER_CAPITAL","credit":100000}]'::jsonb);
end $$;
select treasury_seed('SIMULATION');

-- Only the server role (genesis_server) may execute treasury functions; never customers.
revoke all on function treasury_post, treasury_reserve_spend, treasury_settle_reservation, treasury_expire_reservations, treasury_seed from public;
grant usage on schema public to genesis_server;
grant execute on function treasury_post, treasury_reserve_spend, treasury_settle_reservation, treasury_expire_reservations to genesis_server;

-- Hard stop at zero: if money leaves BANK_SETTLED and the ledger's settled cash reaches <= 0, latch WIND_DOWN.
-- Enforced by the database itself, so no application or AI code path can skip it. Only a founder-run UPDATE can release it.
create function halt_if_capital_exhausted() returns trigger language plpgsql security definer set search_path = public as $$
declare v_ledger text;
begin
  if new.account = 'BANK_SETTLED' and new.credit > 0 then
    select ledger into v_ledger from ledger_transactions where id = new.transaction_id;
    if account_balance(v_ledger, 'BANK_SETTLED') <= 0 then
      update operating_state set mode = 'WIND_DOWN', shutdown_latched = true, updated_by = 'system:zero-capital', updated_at = now() where ledger = v_ledger;
      insert into system_alerts(severity, code, message) values ('CRITICAL','ZERO_CAPITAL_SHUTDOWN', v_ledger || ' settled cash reached zero: WIND_DOWN latched');
      insert into audit_logs(actor, action, detail) values ('system:zero-capital','SHUTDOWN_ENGAGED', v_ledger);
    end if;
  end if;
  return null;
end $$;
create trigger zero_capital_shutdown after insert on ledger_entries for each row execute function halt_if_capital_exhausted();
