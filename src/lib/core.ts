/** Pure helpers shared by server and client code (no Node/server deps). */

export function num(v: unknown, fallback = 0): number {
  if (v === null || v === undefined || v === "") return fallback;
  const n = typeof v === "number" ? v : parseFloat(String(v));
  return Number.isFinite(n) ? n : fallback;
}

/** Round to 2dp. */
export function round2(v: number): number {
  return Math.round((v + Number.EPSILON) * 100) / 100;
}

/** Current UTC date as YYYY-MM-DD. */
export function todayISO(): string {
  return new Date().toISOString().slice(0, 10);
}

export function roleLabel(role: string): string {
  switch (role) {
    case "leap_admin": return "Leap Admin";
    case "account_manager": return "Account Manager";
    default: return "Client";
  }
}
