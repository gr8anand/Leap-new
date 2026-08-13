import { sql, num, round2 } from "./db";

export interface AccountBalance {
  code: string;
  name: string;
  type: string;
  debit: number;
  credit: number;
  balance: number; // natural-sign balance (assets/expenses: dr-cr; others: cr-dr)
}

/** Trial balance between two dates (inclusive). */
export async function trialBalance(clientId: string, from: string, to: string): Promise<AccountBalance[]> {
  const rows = await sql(
    `SELECT a.code, a.name, a.type,
            COALESCE(SUM(jl.debit),0)::float8  AS debit,
            COALESCE(SUM(jl.credit),0)::float8 AS credit
       FROM accounts a
       JOIN journal_lines jl ON jl.account_id = a.id
       JOIN journal_entries je ON je.id = jl.entry_id
      WHERE je.client_id = $1 AND je.entry_date BETWEEN $2 AND $3
      GROUP BY a.code, a.name, a.type
      ORDER BY a.code`,
    [clientId, from, to]
  );
  return rows.map((r) => ({
    code: r.code,
    name: r.name,
    type: r.type,
    debit: round2(r.debit),
    credit: round2(r.credit),
    balance: round2(r.type === "asset" || r.type === "expense" ? r.debit - r.credit : r.credit - r.debit),
  }));
}

export interface PLSection {
  accounts: Array<{ code: string; name: string; amount: number }>;
  total: number;
}

export interface ProfitAndLoss {
  income: PLSection;
  cogs: PLSection;
  grossProfit: number;
  expenses: PLSection;
  netProfit: number;
}

export async function profitAndLoss(clientId: string, from: string, to: string): Promise<ProfitAndLoss> {
  const tb = await trialBalance(clientId, from, to);
  const bucket = (type: string, codes: (c: string) => boolean): PLSection => {
    const accounts = tb
      .filter((a) => a.type === type && codes(a.code))
      .map((a) => ({ code: a.code, name: a.name, amount: a.balance }))
      .filter((a) => a.amount !== 0);
    return { accounts, total: round2(accounts.reduce((s, a) => s + a.amount, 0)) };
  };
  const income = bucket("income", () => true);
  const cogs = bucket("expense", (c) => c.startsWith("5"));
  const expenses = bucket("expense", (c) => c.startsWith("6"));
  const grossProfit = round2(income.total - cogs.total);
  return { income, cogs, grossProfit, expenses, netProfit: round2(grossProfit - expenses.total) };
}

export interface BalanceSheet {
  assets: PLSection;
  liabilities: PLSection;
  equity: PLSection;
  netAssets: number;
  asOf: string;
}

/** Balance sheet as at a date (ledger life-to-date). */
export async function balanceSheet(clientId: string, asOf: string): Promise<BalanceSheet> {
  const tb = await trialBalance(clientId, "1900-01-01", asOf);
  const bucket = (type: string): PLSection => {
    const accounts = tb
      .filter((a) => a.type === type)
      .map((a) => ({ code: a.code, name: a.name, amount: a.balance }))
      .filter((a) => a.amount !== 0);
    return { accounts, total: round2(accounts.reduce((s, a) => s + a.amount, 0)) };
  };
  const assets = bucket("asset");
  const liabilities = bucket("liability");
  const equity = bucket("equity");
  // Retained earnings plug = current + prior period profit not yet moved to equity.
  const pl = await profitAndLoss(clientId, "1900-01-01", asOf);
  if (pl.netProfit !== 0) equity.accounts.push({ code: "—", name: "Profit & loss (accumulated)", amount: pl.netProfit });
  equity.total = round2(equity.total + pl.netProfit);
  return { assets, liabilities, equity, netAssets: round2(assets.total - liabilities.total), asOf };
}

export interface AgeingRow {
  contact: string;
  number: string;
  issue_date: string;
  due_date: string;
  total: number;
  paid: number;
  outstanding: number;
  bucket: "current" | "1-30" | "31-60" | "60+";
}

export async function receivablesAgeing(clientId: string): Promise<{ rows: AgeingRow[]; totals: Record<string, number> }> {
  return ageing(clientId, "sale");
}

export async function payablesAgeing(clientId: string): Promise<{ rows: AgeingRow[]; totals: Record<string, number> }> {
  return ageing(clientId, "purchase");
}

async function ageing(clientId: string, kind: string) {
  const rows = await sql(
    `SELECT i.id, i.number, i.issue_date, i.due_date, i.total::float8 AS total, c.name AS contact,
            COALESCE((SELECT SUM(p.amount) FROM payments p WHERE p.invoice_id = i.id),0)::float8 AS paid
       FROM invoices i LEFT JOIN contacts c ON c.id = i.contact_id
      WHERE i.client_id = $1 AND i.kind = $2 AND i.status IN ('posted','partial')
      ORDER BY i.due_date`,
    [clientId, kind]
  );
  const today = new Date();
  const out: AgeingRow[] = rows
    .map((r) => {
      const outstanding = round2(r.total - r.paid);
      if (outstanding <= 0.005) return null;
      const days = Math.floor((today.getTime() - new Date(r.due_date).getTime()) / 86400000);
      const bucket = days <= 0 ? "current" : days <= 30 ? "1-30" : days <= 60 ? "31-60" : "60+";
      return { contact: r.contact ?? "—", number: r.number, issue_date: r.issue_date, due_date: r.due_date, total: r.total, paid: r.paid, outstanding, bucket };
    })
    .filter(Boolean) as AgeingRow[];
  const totals = { current: 0, "1-30": 0, "31-60": 0, "60+": 0 };
  for (const r of out) totals[r.bucket] = round2(totals[r.bucket] + r.outstanding);
  return { rows: out, totals };
}

export async function monthlySeries(clientId: string, months = 6): Promise<Array<{ label: string; income: number; expenses: number }>> {
  const rows = await sql(
    `SELECT to_char(je.entry_date, 'YYYY-MM') AS m, a.type,
            SUM(CASE WHEN a.type='income' THEN jl.credit - jl.debit ELSE jl.debit - jl.credit END)::float8 AS amt
       FROM journal_lines jl
       JOIN journal_entries je ON je.id = jl.entry_id
       JOIN accounts a ON a.id = jl.account_id
      WHERE je.client_id = $1
        AND je.entry_date >= date_trunc('month', now()) - ($2 || ' months')::interval
        AND a.type IN ('income','expense') AND a.code NOT LIKE '5%'
      GROUP BY 1,2 ORDER BY 1`,
    [clientId, String(months)]
  );
  const map = new Map<string, { income: number; expenses: number }>();
  const now = new Date();
  for (let i = months - 1; i >= 0; i--) {
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1));
    const key = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
    map.set(key, { income: 0, expenses: 0 });
  }
  for (const r of rows) {
    const e = map.get(r.m);
    if (!e) continue;
    if (r.type === "income") e.income = round2(r.amt);
    else e.expenses = round2(r.amt);
  }
  return [...map.entries()].map(([k, v]) => {
    const [y, m] = k.split("-").map(Number);
    const label = new Intl.DateTimeFormat("en-GB", { month: "short" }).format(new Date(Date.UTC(y, m - 1, 1)));
    return { label, ...v };
  });
}

export async function dashboardStats(clientId: string) {
  const today = new Date().toISOString().slice(0, 10);
  const [outSales, outPurch, bank, openInvoices] = await Promise.all([
    sql(
      `SELECT COALESCE(SUM(i.total - COALESCE(pp.paid,0)),0)::float8 AS amt
         FROM invoices i
         LEFT JOIN LATERAL (SELECT SUM(amount) paid FROM payments p WHERE p.invoice_id = i.id) pp ON true
        WHERE i.client_id=$1 AND i.kind='sale' AND i.status IN ('posted','partial')`,
      [clientId]
    ),
    sql(
      `SELECT COALESCE(SUM(i.total - COALESCE(pp.paid,0)),0)::float8 AS amt
         FROM invoices i
         LEFT JOIN LATERAL (SELECT SUM(amount) paid FROM payments p WHERE p.invoice_id = i.id) pp ON true
        WHERE i.client_id=$1 AND i.kind='purchase' AND i.status IN ('posted','partial')`,
      [clientId]
    ),
    sql(
      `SELECT COALESCE(SUM(CASE WHEN a.code='1010' THEN jl.debit - jl.credit ELSE 0 END),0)::float8 AS bank
         FROM journal_lines jl
         JOIN journal_entries je ON je.id = jl.entry_id
         JOIN accounts a ON a.id = jl.account_id
        WHERE je.client_id = $1`,
      [clientId]
    ),
    sql(
      `SELECT count(*)::int AS n FROM invoices WHERE client_id=$1 AND status='draft'`,
      [clientId]
    ),
  ]);
  const pl = await profitAndLoss(clientId, "1900-01-01", today);
  return {
    outstandingSales: round2(num(outSales[0].amt)),
    outstandingPurchases: round2(num(outPurch[0].amt)),
    cashOnHand: round2(num(bank[0].bank)),
    drafts: num(openInvoices[0].n),
    ytdProfit: pl.netProfit,
    ytdIncome: pl.income.total,
    ytdExpenses: round2(pl.cogs.total + pl.expenses.total),
  };
}
