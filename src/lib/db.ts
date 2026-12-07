import { Pool } from "@neondatabase/serverless";

let pool: Pool | undefined;

/** Server-only Neon pool (DATABASE_URL, role genesis_server). Never import from client components. */
export function getPool(): Pool {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is not configured");
  pool ??= new Pool({ connectionString: url });
  return pool;
}

/**
 * Run `fn` with Row Level Security enforced for a customer: the transaction drops to the
 * NOLOGIN genesis_customer role and sets app.user_id, so the database (not just app code) limits rows.
 */
export async function withCustomer<T>(userId: string, fn: (q: (sql: string, params?: unknown[]) => Promise<unknown[]>) => Promise<T>): Promise<T> {
  if (!/^[0-9a-f-]{36}$/i.test(userId)) throw new Error("invalid user id");
  const client = await getPool().connect();
  try {
    await client.query("begin");
    await client.query("set local role genesis_customer");
    await client.query("select set_config('app.user_id', $1, true)", [userId]);
    const out = await fn(async (sql, params) => (await client.query(sql, params as unknown[])).rows);
    await client.query("commit");
    return out;
  } catch (e) {
    await client.query("rollback").catch(() => undefined);
    throw e;
  } finally {
    client.release();
  }
}
