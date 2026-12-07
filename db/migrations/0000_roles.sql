-- PROJECT GENESIS 0000: database roles (Neon / any PostgreSQL). Run as the project owner role.
-- genesis_server  : used ONLY by server code (BYPASSRLS so it can run treasury functions & webhooks). Never exposed to the browser.
-- genesis_customer: NOLOGIN; server code does `SET LOCAL ROLE genesis_customer` + `SET LOCAL app.user_id = '<uuid>'`
--                   for customer-scoped reads so Row Level Security is enforced by the database, not just by app code.
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'genesis_server') then create role genesis_server nologin bypassrls; end if;
  if not exists (select 1 from pg_roles where rolname = 'genesis_customer') then create role genesis_customer nologin; end if;
end $$;
-- the connecting (owner) role must be able to SET ROLE to both:
do $$ begin execute format('grant genesis_server, genesis_customer to %I', current_user); end $$;

-- Identity helpers (replace Supabase auth.uid()). Value is set per transaction by the server after it authenticates the session.
create function app_user_id() returns uuid language sql stable as $$
  select nullif(current_setting('app.user_id', true), '')::uuid
$$;
