-- PROJECT GENESIS 0003: Row Level Security. Default deny; customers see only their own rows; treasury is founder-only.
create function is_founder() returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from admin_roles where user_id = app_user_id() and role = 'FOUNDER')
$$;

do $$ declare t text; begin
  for t in select tablename from pg_tables where schemaname = 'public' loop
    execute format('alter table %I enable row level security', t);
    execute format('alter table %I force row level security', t);
  end loop;
end $$;

-- founder: read everything operational (writes go through server-side service role / security-definer functions)
do $$ declare t text; begin
  for t in select tablename from pg_tables where schemaname = 'public' loop
    execute format('create policy founder_read on %I for select to genesis_customer using (is_founder())', t);
  end loop;
end $$;

-- customers
create policy own_profile on profiles for select to genesis_customer using (id = app_user_id());
create policy own_profile_update on profiles for update to genesis_customer using (id = app_user_id()) with check (id = app_user_id());
create policy public_products on products for select to genesis_customer using (active);
create policy public_categories on product_categories for select to genesis_customer using (active);
create policy own_orders on orders for select to genesis_customer using (user_id = app_user_id());
create policy own_order_items on order_items for select to genesis_customer using (exists (select 1 from orders o where o.id = order_id and o.user_id = app_user_id()));
create policy own_assets on generated_assets for select to genesis_customer using (exists (select 1 from orders o where o.id = order_id and o.user_id = app_user_id()));
create policy own_refunds on refund_requests for select to genesis_customer using (exists (select 1 from orders o where o.id = order_id and o.user_id = app_user_id()));
create policy own_feedback on customer_feedback for select to genesis_customer using (exists (select 1 from orders o where o.id = order_id and o.user_id = app_user_id()));
-- No customer policies exist on: ledger_*, operating_state, spending_*, ai_*, experiments, marketing_*, audit_logs, payment_events, download_tokens, etc.

-- The customer role can never write money tables or execute treasury functions.
revoke all on all tables in schema public from genesis_customer;
grant usage on schema public to genesis_customer;
grant select on products, product_categories, profiles, orders, order_items, generated_assets, refund_requests, customer_feedback to genesis_customer;
grant select on all tables in schema public to genesis_customer;  -- narrowed by RLS: only founder_read matches admin tables
grant update (display_name) on profiles to genesis_customer;
-- genesis_server owns day-to-day writes; it bypasses RLS, so ALL server code paths must authorise explicitly.
grant select, insert, update, delete on all tables in schema public to genesis_server;
grant usage, select on all sequences in schema public to genesis_server;
revoke update, delete, truncate on ledger_transactions, ledger_entries, audit_logs from genesis_server;
