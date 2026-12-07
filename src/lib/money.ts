/** All money is integer paise. No floats, ever. */
export type Paise = number;

export function assertPaise(v: unknown, label = "amount"): asserts v is Paise {
  if (typeof v !== "number" || !Number.isSafeInteger(v)) {
    throw new RangeError(`${label} must be a safe integer number of paise`);
  }
}

export function assertPositivePaise(v: unknown, label = "amount"): asserts v is Paise {
  assertPaise(v, label);
  if (v <= 0) throw new RangeError(`${label} must be > 0`);
}

export const rupees = (r: number): Paise => {
  const p = r * 100;
  if (!Number.isSafeInteger(p)) throw new RangeError("rupees() accepts whole paise only");
  return p;
};

/** Format integer paise for display only (never for arithmetic). */
export function formatINR(p: Paise): string {
  const sign = p < 0 ? "-" : "";
  const abs = Math.abs(p);
  const whole = Math.floor(abs / 100).toString();
  const frac = (abs % 100).toString().padStart(2, "0");
  // Indian digit grouping: last 3, then groups of 2
  const last3 = whole.slice(-3);
  const rest = whole.slice(0, -3);
  const grouped = rest ? rest.replace(/\B(?=(\d{2})+(?!\d))/g, ",") + "," + last3 : last3;
  return `${sign}₹${grouped}.${frac}`;
}

/** Business reporting day (Asia/Kolkata, UTC+5:30, no DST) as YYYY-MM-DD. */
export function istDayKey(d: Date): string {
  const ist = new Date(d.getTime() + 330 * 60_000);
  return ist.toISOString().slice(0, 10);
}

/** ISO week key (Monday-start) in IST, e.g. 2026-W50 */
export function istWeekKey(d: Date): string {
  const ist = new Date(d.getTime() + 330 * 60_000);
  const t = new Date(Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate()));
  const day = t.getUTCDay() || 7;
  t.setUTCDate(t.getUTCDate() + 4 - day);
  const yearStart = Date.UTC(t.getUTCFullYear(), 0, 1);
  const week = Math.ceil(((t.getTime() - yearStart) / 86_400_000 + 1) / 7);
  return `${t.getUTCFullYear()}-W${String(week).padStart(2, "0")}`;
}
