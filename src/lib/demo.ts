import { Treasury } from "./treasury/controller";
import type { Actor } from "./treasury/types";

/** Deterministic SIMULATION books for the admin preview. Never shown as real revenue. */
export async function simulatedTreasury() {
  const t = new Treasury("SIMULATION", () => new Date("2026-12-07T06:00:00Z"));
  const founder: Actor = { kind: "FOUNDER", userId: "founder" };
  await t.recordFounderContribution(founder);
  return t;
}
