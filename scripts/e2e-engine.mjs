#!/usr/bin/env node
// Integration test for the accounting engine against a live Postgres.
// Creates a throwaway client, posts invoices/expenses/payments, and asserts
// ledger balance, VAT boxes, P&L, balance sheet and CT/SA computations.
import assert from "node:assert";

process.env.DATABASE_URL = process.env.DATABASE_URL || "postgres://postgres:postgres@localhost:55432/leap";

// Import TS modules via tsx loader
const { sql } = await import("../src/lib/db.ts");
const { ensureChartOfAccounts, systemAccountId } = await import("../src/lib/chart.ts");
const posting = await import("../src/lib/posting.ts");
const reports = await import("../src/lib/reports.ts");
const { computeVatBoxes, getVatSettings, vatPeriods } = await import("../src/lib/vat.ts");
const { computeCorporationTax, computeSelfAssessment } = await import("../src/lib/filings.ts");

const NAME = `E2E ${Date.now()}`;
let clientId;
let pass = 0;

function ok(cond, msg) {
  assert.ok(cond, msg);
  pass++;
  console.log(`  ✓ ${msg}`);
}

console.log("\n== Setup client + chart ==");
clientId = (
  await sql(`INSERT INTO clients (name, company_number) VALUES ($1,'E2E0001') RETURNING id`, [NAME])
)[0].id;
await ensureChartOfAccounts(clientId);
const chart = await sql(`SELECT code FROM accounts WHERE client_id=$1`, [clientId]);
ok(chart.length >= 25, `chart of accounts seeded (${chart.length} accounts)`);

console.log("\n== Contacts ==");
const customer = (await sql(`INSERT INTO contacts (client_id, kind, name) VALUES ($1,'customer','Cust A') RETURNING id`, [clientId]))[0].id;
const vendor = (await sql(`INSERT INTO contacts (client_id, kind, name) VALUES ($1,'vendor','Vend B') RETURNING id`, [clientId]))[0].id;

console.log("\n== Sales invoice £1,000 + 20% VAT ==");
const salesAcc = await systemAccountId(clientId, "4000");
const sale = (
  await sql(
    `INSERT INTO invoices (client_id, kind, number, contact_id, issue_date, due_date, subtotal, vat_amount, total)
     VALUES ($1,'sale','S1',$2,'2026-06-15','2026-07-15',1000,200,1200) RETURNING id`,
    [clientId, customer]
  )
)[0].id;
await sql(
  `INSERT INTO invoice_lines (invoice_id, description, account_id, qty, unit_price, vat_rate, net_amount, vat_amount, gross_amount)
   VALUES ($1,'Widgets',$2,1,1000,20,1000,200,1200)`,
  [sale, salesAcc]
);
await sql(`UPDATE invoices SET status='posted' WHERE id=$1`, [sale]);
await posting.postSaleInvoice(clientId, sale);

let tb = await reports.trialBalance(clientId, "2026-06-01", "2026-06-30");
const find = (code) => tb.find((r) => r.code === code);
ok(find("1000").balance === 1200, "Debtors debited £1,200");
ok(find("4000").balance === 1000, "Sales credited £1,000 (net)");
ok(find("2010").balance === 200, "VAT control credited £200 output tax");
const je = await sql(`SELECT count(*)::int n FROM journal_entries WHERE client_id=$1 AND source='sale_invoice'`, [clientId]);
ok(je[0].n === 1, "one journal entry posted");

console.log("\n== Payment of £1,200 ==");
const bankRow = (await sql(`INSERT INTO bank_accounts (client_id, name) VALUES ($1,'Test Bank') RETURNING id`, [clientId]))[0].id;
const pay = (await sql(`INSERT INTO payments (client_id, invoice_id, amount, paid_on, bank_account_id) VALUES ($1,$2,1200,'2026-07-01',$3) RETURNING id`, [clientId, sale, bankRow]))[0].id;
await posting.postPayment(clientId, pay, "sale");
await posting.refreshInvoiceStatus(sql, sale);
const inv = (await sql(`SELECT status FROM invoices WHERE id=$1`, [sale]))[0];
ok(inv.status === "paid", "invoice status -> paid");
tb = await reports.trialBalance(clientId, "2026-06-01", "2026-07-31");
ok(tb.find((r) => r.code === "1000").balance === 0, "Debtors cleared after payment");
ok(tb.find((r) => r.code === "1010").balance === 1200, "Bank debited £1,200");

console.log("\n== Purchase invoice £400 + 20% VAT ==");
const cogsAcc = await systemAccountId(clientId, "5000");
const bill = (
  await sql(
    `INSERT INTO invoices (client_id, kind, number, contact_id, issue_date, due_date, subtotal, vat_amount, total)
     VALUES ($1,'purchase','P1',$2,'2026-06-20','2026-07-20',400,80,480) RETURNING id`,
    [clientId, vendor]
  )
)[0].id;
await sql(
  `INSERT INTO invoice_lines (invoice_id, description, account_id, qty, unit_price, vat_rate, net_amount, vat_amount, gross_amount)
   VALUES ($1,'Materials',$2,1,400,20,400,80,480)`,
  [bill, cogsAcc]
);
await sql(`UPDATE invoices SET status='posted' WHERE id=$1`, [bill]);
await posting.postPurchaseInvoice(clientId, bill);
tb = await reports.trialBalance(clientId, "2026-06-01", "2026-06-30");
ok(tb.find((r) => r.code === "2000").balance === 480, "Creditors credited £480");
ok(tb.find((r) => r.code === "5000").balance === 400, "COGS debited £400 (net)");

console.log("\n== Expense £100 + 20% VAT ==");
const offAcc = await systemAccountId(clientId, "6000");
const exp = (
  await sql(
    `INSERT INTO expenses (client_id, account_id, description, spent_on, net_amount, vat_amount, gross_amount, vat_reclaimable)
     VALUES ($1,$2,'Stationery','2026-06-25',100,20,120,true) RETURNING id`,
    [clientId, offAcc]
  )
)[0].id;
await posting.postExpense(clientId, exp);
tb = await reports.trialBalance(clientId, "2026-06-01", "2026-06-30");
ok(tb.find((r) => r.code === "6000").balance === 100, "Office expense debited £100");
ok(tb.find((r) => r.code === "2010").balance === 100, "VAT control net liability £100 (£200 output − £100 input)");

console.log("\n== VAT boxes (Jun 2026) ==");
const boxes = await computeVatBoxes(clientId, "2026-06-01", "2026-06-30");
ok(boxes.box1 === 200, `Box 1 output VAT = £200 (got ${boxes.box1})`);
ok(boxes.box4 === 100, `Box 4 input VAT = £100 (got ${boxes.box4})`);
ok(boxes.box5 === 100, `Box 5 net VAT due = £100 (got ${boxes.box5})`);
ok(boxes.box6 === 1000, `Box 6 sales excl VAT = £1,000 (got ${boxes.box6})`);
ok(boxes.box7 === 500, `Box 7 purchases+expenses excl VAT = £500 (got ${boxes.box7})`);

console.log("\n== Profit & Loss ==");
const pl = await reports.profitAndLoss(clientId, "2026-06-01", "2026-06-30");
ok(pl.income.total === 1000, `Income £1,000 (got ${pl.income.total})`);
ok(pl.grossProfit === 600, `Gross profit £600 (got ${pl.grossProfit})`);
ok(pl.netProfit === 500, `Net profit £500 (got ${pl.netProfit})`);

console.log("\n== Balance sheet balances ==");
const bs = await reports.balanceSheet(clientId, "2026-07-31");
ok(bs.assets.total === bs.liabilities.total + bs.equity.total, `Assets (${bs.assets.total}) = Liab (${bs.liabilities.total}) + Equity (${bs.equity.total})`);

console.log("\n== Corporation Tax bands ==");
ok(computeCorporationTax(40000).ctDue === 7600, "£40k profit -> 19% = £7,600");
ok(computeCorporationTax(300000).ctDue === 75000, "£300k profit -> 25% = £75,000");
const mid = computeCorporationTax(150000);
ok(Math.abs(mid.ctDue - (150000 * 0.25 - (250000 - 150000) * 0.015)) < 0.01, `£150k profit -> marginal relief (£${mid.ctDue})`);
ok(computeCorporationTax(-5000).ctDue === 0, "loss -> £0 CT");

console.log("\n== Self Assessment ==");
const sa = computeSelfAssessment({ employment: 50000, dividends: 0, interest: 0, selfEmployedProfit: 0, otherIncome: 0 });
// 50000 - 12570 = 37430 taxable, all basic band 20% = 7486
ok(sa.incomeTax === 7486, `£50k employment -> income tax £7,486 (got ${sa.incomeTax})`);
const se = computeSelfAssessment({ employment: 0, dividends: 0, interest: 0, selfEmployedProfit: 60000, otherIncome: 0 });
// NIC: (50270-12570)*0.06 + (60000-50270)*0.02 = 2262 + 194.6 = 2456.6
ok(Math.abs(se.class4Nic - 2456.6) < 0.01, `Class 4 NIC on £60k SE profit = £2,456.60 (got ${se.class4Nic})`);

console.log("\n== VAT period generation ==");
const periods = vatPeriods(3, "2020-01-01", new Date("2026-08-13"));
ok(periods.length > 0, `generated ${periods.length} quarterly periods`);
const last = periods[periods.length - 1];
ok(last.end.endsWith("-31") || last.end.endsWith("-30") || last.end.endsWith("-28"), `period ends on month-end (${last.end})`);

// cleanup throwaway client (explicit order to dodge FK cascade ordering)
for (const t of ["journal_entries", "payments", "invoice_lines_via", "expenses", "invoices", "contacts", "bank_accounts", "accounts", "client_modules"]) {
  if (t === "invoice_lines_via") {
    await sql(`DELETE FROM invoice_lines WHERE invoice_id IN (SELECT id FROM invoices WHERE client_id=$1)`, [clientId]);
  } else {
    await sql(`DELETE FROM ${t} WHERE client_id=$1`, [clientId]);
  }
}
await sql(`DELETE FROM clients WHERE id=$1`, [clientId]);

console.log(`\n✅ ALL ${pass} ENGINE ASSERTIONS PASSED\n`);
process.exit(0);
