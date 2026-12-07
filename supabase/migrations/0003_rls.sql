-- PROJECT GENESIS 0003: Row Level Security. Default deny; customers see only their own rows; treasury is founder-only.
create function is_founder() returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from admin_roles where user_id = auth.uid() and role = 'FOUNDER')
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
    execute format('create policy founder_read on %I for select to authenticated using (is_founder())', t);
  end loop;
end $$;

-- customers
create policy own_profile on profiles for select to authenticated using (id = auth.uid());
create policy own_profile_update on profiles for update to authenticated using (id = auth.uid()) with check (id = auth.uid());
create policy public_products on products for select to anon, authenticated using (active);
create policy public_categories on product_categories for select to anon, authenticated using (active);
create policy own_orders on orders for select to authenticated using (user_id = auth.uid());
create policy own_order_items on order_items for select to authenticated using (exists (select 1 from orders o where o.id = order_id and o.user_id = auth.uid()));
create policy own_assets on generated_assets for select to authenticated using (exists (select 1 from orders o where o.id = order_id and o.user_id = auth.uid()));
create policy own_refunds on refund_requests for select to authenticated using (exists (select 1 from orders o where o.id = order_id and o.user_id = auth.uid()));
create policy own_feedback on customer_feedback for select to authenticated using (exists (select 1 from orders o where o.id = order_id and o.user_id = auth.uid()));
-- No customer policies exist on: ledger_*, operating_state, spending_*, ai_*, experiments, marketing_*, audit_logs, payment_events, download_tokens, etc.

-- Browser roles can never write money tables or execute treasury functions.
revoke all on all tables in schema public from anon, authenticated;
grant select on products, product_categories to anon;
grant select on profiles, orders, order_items, generated_assets, refund_requests, customer_feedback, products, product_categories to authenticated;
grant select on all tables in schema public to authenticated;  -- narrowed by RLS: only founder_read policy matches on admin tables
grant update (display_name) on profiles to authenticated;
