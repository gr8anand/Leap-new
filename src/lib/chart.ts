import { sql } from "./db";

export const SYSTEM_CODES = {
  debtors: "1000",
  bank: "1010",
  fixedAssets: "1100",
  creditors: "2000",
  vatControl: "2010",
  ctLiability: "2020",
  shareCapital: "3000",
  retainedEarnings: "3100",
  sales: "4000",
  otherIncome: "4100",
  cogs: "5000",
} as const;

export const DEFAULT_CHART: Array<{ code: string; name: string; type: string; system?: boolean }> = [
  { code: "1000", name: "Debtors (Accounts Receivable)", type: "asset", system: true },
  { code: "1010", name: "Bank Account", type: "asset", system: true },
  { code: "1020", name: "Petty Cash", type: "asset" },
  { code: "1100", name: "Equipment & Fixed Assets", type: "asset", system: true },
  { code: "2000", name: "Creditors (Accounts Payable)", type: "liability", system: true },
  { code: "2010", name: "VAT Control", type: "liability", system: true },
  { code: "2020", name: "Corporation Tax Due", type: "liability", system: true },
  { code: "2100", name: "Other Tax & PAYE", type: "liability" },
  { code: "3000", name: "Share Capital", type: "equity", system: true },
  { code: "3100", name: "Retained Earnings", type: "equity", system: true },
  { code: "3200", name: "Directors' Loan Account", type: "equity" },
  { code: "4000", name: "Sales Revenue", type: "income", system: true },
  { code: "4100", name: "Consulting Income", type: "income" },
  { code: "4200", name: "Other Income", type: "income", system: true },
  { code: "5000", name: "Cost of Sales", type: "expense", system: true },
  { code: "6000", name: "Office & Administration", type: "expense" },
  { code: "6010", name: "Rent & Rates", type: "expense" },
  { code: "6020", name: "Marketing & Advertising", type: "expense" },
  { code: "6030", name: "Professional Fees", type: "expense" },
  { code: "6040", name: "Travel & Accommodation", type: "expense" },
  { code: "6050", name: "Staff Costs & Salaries", type: "expense" },
  { code: "6060", name: "Software & Subscriptions", type: "expense" },
  { code: "6070", name: "Insurance", type: "expense" },
  { code: "6080", name: "Utilities & Telecoms", type: "expense" },
  { code: "6090", name: "Bank Charges & Interest", type: "expense" },
  { code: "6100", name: "Depreciation", type: "expense" },
  { code: "6110", name: "Other Expenses", type: "expense" },
];

/** Seed the default chart of accounts for a client (idempotent). */
export async function ensureChartOfAccounts(clientId: string) {
  for (const a of DEFAULT_CHART) {
    await sql(
      `INSERT INTO accounts (client_id, code, name, type, is_system)
       VALUES ($1,$2,$3,$4,$5)
       ON CONFLICT (client_id, code) DO NOTHING`,
      [clientId, a.code, a.name, a.type, !!a.system]
    );
  }
}

export async function systemAccountId(clientId: string, code: string): Promise<string> {
  const rows = await sql(`SELECT id FROM accounts WHERE client_id = $1 AND code = $2`, [clientId, code]);
  if (!rows[0]) throw new Error(`System account ${code} missing for client`);
  return rows[0].id;
}
