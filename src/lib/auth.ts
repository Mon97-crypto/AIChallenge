import { headers } from "next/headers";

/**
 * Founder gate for every /admin route. Supabase Auth integration lands in Phase A2; until
 * Supabase is configured the gate FAILS CLOSED in production. A local-only preview is allowed
 * when NODE_ENV=development AND APP_MODE=SIMULATION (no real money exists in that configuration).
 */
export async function founderAccess(): Promise<{ allowed: boolean; reason: string }> {
  await headers(); // opt into dynamic rendering: never cache the gate
  const supabaseConfigured = Boolean(process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY);
  if (supabaseConfigured) {
    return { allowed: false, reason: "Founder session verification is not wired yet (roadmap A2). Access denied." };
  }
  if (process.env.NODE_ENV === "development" && (process.env.APP_MODE ?? "SIMULATION") === "SIMULATION") {
    return { allowed: true, reason: "local simulation preview" };
  }
  return { allowed: false, reason: "Founder authentication is required." };
}
