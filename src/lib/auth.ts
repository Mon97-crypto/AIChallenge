import { headers } from "next/headers";

/**
 * Founder gate for every /admin route. Founder session login (Phase A2) is not built yet, so the gate
 * FAILS CLOSED whenever a database is configured or NODE_ENV is production. A local-only preview is
 * allowed when NODE_ENV=development, APP_MODE=SIMULATION and no DATABASE_URL (no real money exists).
 */
export async function founderAccess(): Promise<{ allowed: boolean; reason: string }> {
  await headers(); // opt into dynamic rendering: never cache the gate
  if (process.env.DATABASE_URL) {
    return { allowed: false, reason: "Founder session verification is not wired yet (roadmap A2). Access denied." };
  }
  if (process.env.NODE_ENV === "development" && (process.env.APP_MODE ?? "SIMULATION") === "SIMULATION") {
    return { allowed: true, reason: "local simulation preview" };
  }
  return { allowed: false, reason: "Founder authentication is required." };
}
