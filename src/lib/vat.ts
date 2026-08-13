import { sql, round2 } from "./db";

export interface VatPeriod {
  start: string;
  end: string;
  dueBy: string;
  label: string;
}

/**
 * Generate quarterly VAT periods for a client up to `upTo`.
 * The stagger month (vat_settings.stagger_month) is the month the first period ends.
 * Period ends are the last day of that month.
 */
export function vatPeriods(staggerMonth: number, registeredOn: string | null, upTo: Date): VatPeriod[] {
  const periods: VatPeriod[] = [];
  // Walk period-end months backwards from the latest one <= upTo, up to 20 quarters back.
  const latestEnd = lastQuarterEndOnOrBefore(staggerMonth, upTo);
  for (let i = 0; i < 20; i++) {
    const end = addMonths(latestEnd, -3 * i);
    const start = addMonths(end, -3);
    start.setDate(start.getDate() + 1);
    if (registeredOn && start < new Date(registeredOn)) break;
    const dueBy = addMonths(end, 1);
    dueBy.setDate(7); // HMRC: payment & filing deadline = 1 calendar month + 7 days
    periods.push({
      start: iso(start),
      end: iso(end),
      dueBy: iso(dueBy),
      label: `${fmt(end, true)}`,
    });
    if (registeredOn && new Date(registeredOn) > addMonths(start, -1)) break;
  }
  return periods.reverse();
}

function lastQuarterEndOnOrBefore(staggerMonth: number, upTo: Date): Date {
  const fams = [staggerMonth, wrapMonth(staggerMonth + 3), wrapMonth(staggerMonth + 6), wrapMonth(staggerMonth + 9)];
  let best: Date | null = null;
  for (const m of fams) {
    for (let y = upTo.getUTCFullYear() - 1; y <= upTo.getUTCFullYear() + 1; y++) {
      const end = new Date(Date.UTC(y, m - 1, lastDayOfMonth(y, m - 1)));
      if (end <= upTo && (!best || end > best)) best = end;
    }
  }
  return best!;
}

const wrapMonth = (m: number) => ((m - 1) % 12) + 1;
function lastDayOfMonth(year: number, monthIndex: number) {
  return new Date(Date.UTC(year, monthIndex + 1, 0)).getUTCDate();
}
function addMonths(d: Date, n: number): Date {
  const r = new Date(d.getTime());
  const monthIndex = r.getUTCMonth() + n;
  const year = r.getUTCFullYear() + Math.floor(monthIndex / 12);
  const m = ((monthIndex % 12) + 12) % 12;
  const day = Math.min(r.getUTCDate(), lastDayOfMonth(year, m));
  return new Date(Date.UTC(year, m, day));
}
const iso = (d: Date) => d.toISOString().slice(0, 10);
const fmt = (d: Date, _withYear = false) =>
  new Intl.DateTimeFormat("en-GB", { month: "short", year: "numeric" }).format(d);

export interface VatBoxes {
  box1: number; box2: number; box3: number; box4: number; box5: number;
  box6: number; box7: number; box8: number; box9: number;
}

/**
 * Compute the 9 VAT boxes for a period from posted invoices & expenses
 * (standard tax-point = invoice date accounting).
 */
export async function computeVatBoxes(clientId: string, start: string, end: string): Promise<VatBoxes> {
  const [sales, purchases, expenses] = await Promise.all([
    sql(
      `SELECT COALESCE(SUM(i.vat_amount),0)::float8 AS vat, COALESCE(SUM(i.subtotal),0)::float8 AS net
         FROM invoices i
        WHERE i.client_id=$1 AND i.kind='sale' AND i.status IN ('posted','partial','paid')
          AND i.issue_date BETWEEN $2 AND $3`,
      [clientId, start, end]
    ),
    sql(
      `SELECT COALESCE(SUM(i.vat_amount),0)::float8 AS vat, COALESCE(SUM(i.subtotal),0)::float8 AS net
         FROM invoices i
        WHERE i.client_id=$1 AND i.kind='purchase' AND i.status IN ('posted','partial','paid')
          AND i.issue_date BETWEEN $2 AND $3`,
      [clientId, start, end]
    ),
    sql(
      `SELECT COALESCE(SUM(e.vat_amount),0)::float8 AS vat, COALESCE(SUM(e.net_amount),0)::float8 AS net
         FROM expenses e
        WHERE e.client_id=$1 AND e.status='posted' AND e.vat_reclaimable
          AND e.spent_on BETWEEN $2 AND $3`,
      [clientId, start, end]
    ),
  ]);

  const outputVat = round2(Number(sales[0].vat));
  const inputVat = round2(Number(purchases[0].vat) + Number(expenses[0].vat));
  const box1 = outputVat;
  const box2 = 0;
  const box3 = round2(box1 + box2);
  const box4 = inputVat;
  const box5 = round2(Math.abs(box3 - box4));
  return {
    box1, box2, box3, box4, box5,
    box6: round2(Number(sales[0].net)),
    box7: round2(Number(purchases[0].net) + Number(expenses[0].net)),
    box8: 0,
    box9: 0,
  };
}

export async function getVatSettings(clientId: string) {
  const rows = await sql(`SELECT * FROM vat_settings WHERE client_id = $1`, [clientId]);
  return rows[0] ?? null;
}

export function vatReturnStatusBadge(status: string) {
  switch (status) {
    case "filed": return { label: "Filed with HMRC", tone: "green" };
    case "approved": return { label: "Approved", tone: "blue" };
    case "rejected": return { label: "Rejected", tone: "red" };
    default: return { label: "Draft", tone: "slate" };
  }
}
