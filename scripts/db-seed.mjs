#!/usr/bin/env node
// Seeds the Neon database with a demo practice, client and transactions.
// Usage: npm run db:push && npm run db:seed
import { randomBytes, scryptSync } from "node:crypto";
import { getSql } from "./_db.mjs";

const sql = getSql();
const hash = (p) => {
  const salt = randomBytes(16).toString("hex");
  return `scrypt$${salt}$${scryptSync(p, salt, 64).toString("hex")}`;
};
const round2 = (n) => Math.round((n + Number.EPSILON) * 100) / 100;
const d = (offsetDays) => {
  const dt = new Date();
  dt.setUTCDate(dt.getUTCDate() + offsetDays);
  return dt.toISOString().slice(0, 10);
};

console.log("Seeding Leap demo data…");

// ---------------------------------------------------------------- users
async function upsertUser(email, password, fullName, role, clientId = null) {
  const existing = await sql(`SELECT id FROM users WHERE lower(email)=lower($1)`, [email]);
  if (existing[0]) return existing[0].id;
  const rows = await sql(
    `INSERT INTO users (email, password_hash, full_name, role, client_id) VALUES ($1,$2,$3,$4,$5) RETURNING id`,
    [email, hash(password), fullName, role, clientId]
  );
  return rows[0].id;
}

const adminId = await upsertUser("admin@leap.co.uk", "LeapAdmin123!", "Alex Leap", "leap_admin");
const managerId = await upsertUser("sarah@leap.co.uk", "LeapManager123!", "Sarah Whitfield", "account_manager");

// ---------------------------------------------------------------- client
let [client] = await sql(`SELECT id FROM clients WHERE name = 'Acme Trading Ltd'`);
if (!client) {
  [client] = await sql(
    `INSERT INTO clients (name, company_number, utr, vat_number, email, phone, address_line_1, city, postcode,
                          industry, incorporation_date, accounting_reference_month, created_by)
     VALUES ('Acme Trading Ltd','09218374','1234567890','GB 987 6543 21','accounts@acmetrading.co.uk','020 7946 0958',
             '12 Fenchurch Street','London','EC3M 5BA','Wholesale trade','2016-02-11',3,$1) RETURNING id`,
    [adminId]
  );
}
const clientId = client.id;
await upsertUser("james@acmetrading.co.uk", "AcmeClient123!", "James Director", "client_user", clientId);
await upsertUser("priya@acmetrading.co.uk", "AcmeClient123!", "Priya Finance", "client_user", clientId);

// modules + manager mapping
for (const [mod, on] of [["accounting", true], ["crm", true], ["outsourcing", true]]) {
  await sql(
    `INSERT INTO client_modules (client_id, module, enabled, enabled_by) VALUES ($1,$2,$3,$4)
     ON CONFLICT (client_id,module) DO UPDATE SET enabled = EXCLUDED.enabled`,
    [clientId, mod, on, adminId]
  );
}
await sql(
  `INSERT INTO client_account_managers (client_id, user_id, is_primary) VALUES ($1,$2,true) ON CONFLICT DO NOTHING`,
  [clientId, managerId]
);

// chart of accounts
const CHART = [
  ["1000", "Debtors (Accounts Receivable)", "asset", true], ["1010", "Bank Account", "asset", true],
  ["1020", "Petty Cash", "asset", false], ["1100", "Equipment & Fixed Assets", "asset", true],
  ["2000", "Creditors (Accounts Payable)", "liability", true], ["2010", "VAT Control", "liability", true],
  ["2020", "Corporation Tax Due", "liability", true], ["2100", "Other Tax & PAYE", "liability", false],
  ["3000", "Share Capital", "equity", true], ["3100", "Retained Earnings", "equity", true],
  ["3200", "Directors' Loan Account", "equity", false],
  ["4000", "Sales Revenue", "income", true], ["4100", "Consulting Income", "income", false],
  ["4200", "Other Income", "income", true], ["5000", "Cost of Sales", "expense", true],
  ["6000", "Office & Administration", "expense", false], ["6010", "Rent & Rates", "expense", false],
  ["6020", "Marketing & Advertising", "expense", false], ["6030", "Professional Fees", "expense", false],
  ["6040", "Travel & Accommodation", "expense", false], ["6050", "Staff Costs & Salaries", "expense", false],
  ["6060", "Software & Subscriptions", "expense", false], ["6070", "Insurance", "expense", false],
  ["6080", "Utilities & Telecoms", "expense", false], ["6090", "Bank Charges & Interest", "expense", false],
  ["6100", "Depreciation", "expense", false], ["6110", "Other Expenses", "expense", false],
];
for (const [code, name, type, sys] of CHART) {
  await sql(
    `INSERT INTO accounts (client_id, code, name, type, is_system) VALUES ($1,$2,$3,$4,$5)
     ON CONFLICT (client_id, code) DO NOTHING`,
    [clientId, code, name, type, sys]
  );
}
const acct = async (code) => (await sql(`SELECT id FROM accounts WHERE client_id=$1 AND code=$2`, [clientId, code]))[0].id;

await sql(`INSERT INTO bank_accounts (client_id, name, account_number_4) SELECT $1,'Business Bank Account','7264' WHERE NOT EXISTS (SELECT 1 FROM bank_accounts WHERE client_id=$1)`, [clientId]);
await sql(
  `INSERT INTO vat_settings (client_id, vat_number, registered_on, stagger_month)
   VALUES ($1,'GB 987 6543 21','2018-01-01',3) ON CONFLICT (client_id) DO NOTHING`,
  [clientId]
);
await sql(
  `INSERT INTO accounting_periods (client_id, name, starts_on, ends_on)
   SELECT $1,'Year ended 31 March 2026',$2,$3
    WHERE NOT EXISTS (SELECT 1 FROM accounting_periods WHERE client_id=$1)`,
  [clientId, d(-160), d(205)]
);

// ---------------------------------------------------------------- contacts
async function contact(kind, name, email, city) {
  const ex = await sql(`SELECT id FROM contacts WHERE client_id=$1 AND name=$2`, [clientId, name]);
  if (ex[0]) return ex[0].id;
  return (await sql(`INSERT INTO contacts (client_id, kind, name, email, city) VALUES ($1,$2,$3,$4,$5) RETURNING id`, [clientId, kind, name, email, city]))[0].id;
}
const northwind = await contact("customer", "Northwind Retail Ltd", "ap@northwindretail.co.uk", "Manchester");
const harbour = await contact("customer", "Harbour Coffee Co", "finance@harbourcoffee.co.uk", "Bristol");
const cloudhost = await contact("vendor", "CloudHost UK", "billing@cloudhost.uk", "London");
const officeSup = await contact("vendor", "Office Supplies Direct", "sales@officesuppliesdirect.co.uk", "Leeds");

// ---------------------------------------------------------------- journal helpers
const year = new Date().getUTCFullYear();
async function nextNumber(kind) {
  const prefix = kind === "sale" ? "INV" : "BILL";
  const rows = await sql(`SELECT count(*)::int AS n FROM invoices WHERE client_id=$1 AND kind=$2 AND number LIKE $3`, [clientId, kind, `${prefix}-${year}-%`]);
  return `${prefix}-${year}-${String(rows[0].n + 1).padStart(4, "0")}`;
}
async function writeEntry(date, ref, source, sourceId, memo, lines) {
  const [e] = await sql(
    `INSERT INTO journal_entries (client_id, entry_date, ref, source, source_id, memo) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id`,
    [clientId, date, ref, source, sourceId, memo]
  );
  for (const [accountId, debit, credit] of lines) {
    await sql(`INSERT INTO journal_lines (entry_id, account_id, debit, credit) VALUES ($1,$2,$3,$4)`, [e.id, accountId, round2(debit), round2(credit)]);
  }
}

const debtors = await acct("1000"), bank = await acct("1010"), creditors = await acct("2000"),
      vatCtl = await acct("2010"), sales = await acct("4000"), consulting = await acct("4100"),
      software = await acct("6060"), office = await acct("6000"), travel = await acct("6040"), marketing = await acct("6020");

async function invoice(kind, contactId, number, issueDate, dueDate, lines, status) {
  const ex = await sql(`SELECT id FROM invoices WHERE client_id=$1 AND number=$2`, [clientId, number]);
  if (ex[0]) return ex[0].id;
  let subtotal = 0, vat = 0;
  const computed = lines.map(([desc, accountId, qty, price, rate]) => {
    const net = round2(qty * price), v = round2((net * rate) / 100);
    subtotal += net; vat += v;
    return [desc, accountId, qty, price, rate, net, v, round2(net + v)];
  });
  subtotal = round2(subtotal); vat = round2(vat);
  const total = round2(subtotal + vat);
  const [inv] = await sql(
    `INSERT INTO invoices (client_id, kind, number, contact_id, issue_date, due_date, subtotal, vat_amount, total, status, posted_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,'posted',now()) RETURNING id`,
    [clientId, kind, number, contactId, issueDate, dueDate, subtotal, vat, total]
  );
  for (let i = 0; i < computed.length; i++) {
    const [desc, accountId, qty, price, rate, net, v, gross] = computed[i];
    await sql(
      `INSERT INTO invoice_lines (invoice_id, description, account_id, qty, unit_price, vat_rate, net_amount, vat_amount, gross_amount, sort_order)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
      [inv.id, desc, accountId, qty, price, rate, net, v, gross, i]
    );
  }
  if (kind === "sale") {
    await writeEntry(issueDate, number, "sale_invoice", inv.id, `Sales invoice ${number}`, [
      [debtors, total, 0], ...computed.map((c) => [c[1], 0, c[5]]), [vatCtl, 0, vat],
    ]);
  } else {
    await writeEntry(issueDate, number, "purchase_invoice", inv.id, `Purchase invoice ${number}`, [
      ...computed.map((c) => [c[1], c[5], 0]), [vatCtl, vat, 0], [creditors, 0, total],
    ]);
  }
  return inv.id;
}

async function pay(invoiceId, amount, date) {
  const ex = await sql(`SELECT id FROM payments WHERE invoice_id=$1`, [invoiceId]);
  if (ex[0]) return;
  const [p] = await sql(
    `INSERT INTO payments (client_id, invoice_id, amount, paid_on, method, reference) VALUES ($1,$2,$3,$4,'bank_transfer',$5) RETURNING id`,
    [clientId, invoiceId, amount, date, `REM-${String(invoiceId).slice(0, 6)}`]
  );
  await writeEntry(date, "PAY", "payment", p.id, "Payment", [[bank, amount, 0], [debtors, 0, amount]]);
  const tot = (await sql(`SELECT total::float8 AS t FROM invoices WHERE id=$1`, [invoiceId]))[0].t;
  await sql(`UPDATE invoices SET status=$2 WHERE id=$1`, [invoiceId, amount >= tot - 0.005 ? "paid" : "partial"]);
}

const inv1 = await invoice("sale", northwind, `${"INV"}-${year}-0001`, d(-75), d(-45), [["Wholesale order — spring range", sales, 1, 8400, 20]], "posted");
await pay(inv1, 10080, d(-40));
const inv2 = await invoice("sale", harbour, `${"INV"}-${year}-0002`, d(-35), d(-5), [["Consulting: supply chain review", consulting, 12, 95, 20]], "posted");
await pay(inv2, 500, d(-10));
await invoice("sale", northwind, `${"INV"}-${year}-0003`, d(-8), d(22), [["Wholesale order — summer range", sales, 1, 6200, 20]], "posted");
const bill1 = await invoice("purchase", cloudhost, `BILL-${year}-0001`, d(-60), d(-30), [["Cloud hosting — quarterly", software, 1, 720, 20]], "posted");
await invoice("purchase", officeSup, `BILL-${year}-0002`, d(-20), d(10), [["Stationery & packaging", office, 1, 340, 20]], "posted");

// expenses
async function expense(accountId, desc, date, net, rate, contactId = null) {
  const ex = await sql(`SELECT id FROM expenses WHERE client_id=$1 AND description=$2`, [clientId, desc]);
  if (ex[0]) return;
  const vat = round2((net * rate) / 100), gross = round2(net + vat);
  const [e] = await sql(
    `INSERT INTO expenses (client_id, account_id, contact_id, description, spent_on, net_amount, vat_amount, gross_amount, vat_reclaimable)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,true) RETURNING id`,
    [clientId, accountId, contactId, desc, date, net, vat, gross]
  );
  await writeEntry(date, "EXP", "expense", e.id, desc, [[accountId, net, 0], [vatCtl, vat, 0], [bank, 0, gross]]);
}
await expense(travel, "Train — Manchester client visit", d(-30), 86, 0);
await expense(software, "Xero subscription", d(-15), 45, 20);
await expense(marketing, "Google Ads", d(-12), 420, 20);
await expense(office, "Team lunch", d(-5), 96.4, 20);

// ---------------------------------------------------------------- CRM
async function crmCompany(name, number, industry) {
  const ex = await sql(`SELECT id FROM crm_companies WHERE client_id=$1 AND name=$2`, [clientId, name]);
  if (ex[0]) return ex[0].id;
  return (await sql(
    `INSERT INTO crm_companies (client_id, name, company_number, industry, stage, vat_registered, accounting_reference_month, next_accounts_due, city)
     VALUES ($1,$2,$3,$4,'active',true,9,$5,'Manchester') RETURNING id`,
    [clientId, name, number, industry, d(80)]
  ))[0].id;
}
const nw = await crmCompany("Northwind Retail Ltd", "04412987", "Retail");
const hb = await crmCompany("Harbour Coffee Co", "07731245", "Food & drink");

async function officer(companyId, name, role, appointed) {
  const ex = await sql(`SELECT id FROM crm_officers WHERE company_id=$1 AND full_name=$2`, [companyId, name]);
  if (ex[0]) return;
  await sql(`INSERT INTO crm_officers (company_id, full_name, role, appointed_on, nationality, occupation) VALUES ($1,$2,$3,$4,'British',$5)`,
    [companyId, name, role, appointed, role === "director" ? "Company Director" : "Chartered Secretary"]);
}
await officer(nw, "Mary Hollis", "director", "2015-06-01");
await officer(nw, "Tom Archer", "director", "2018-02-01");
await officer(nw, "Claire Boyd", "secretary", "2016-01-15");
await officer(hb, "Dev Patel", "director", "2019-09-01");

async function crmPeriod(companyId, label, start, end, status) {
  const ex = await sql(`SELECT id FROM crm_company_periods WHERE company_id=$1 AND label=$2`, [companyId, label]);
  if (ex[0]) return;
  await sql(`INSERT INTO crm_company_periods (company_id, label, starts_on, ends_on, status) VALUES ($1,$2,$3,$4,$5)`, [companyId, label, start, end, status]);
}
await crmPeriod(nw, "Year ended Sep 2024", "2023-10-01", "2024-09-30", "filed");
await crmPeriod(nw, "Year ended Sep 2025", "2024-10-01", "2025-09-30", "open");
await crmPeriod(hb, "Year ended Sep 2025", "2024-10-01", "2025-09-30", "open");

async function crmContact(companyId, first, last, title, email) {
  const ex = await sql(`SELECT id FROM crm_contacts WHERE client_id=$1 AND first_name=$2 AND last_name=$3`, [clientId, first, last]);
  if (ex[0]) return;
  await sql(`INSERT INTO crm_contacts (client_id, company_id, first_name, last_name, job_title, email) VALUES ($1,$2,$3,$4,$5,$6)`, [clientId, companyId, first, last, title, email]);
}
await crmContact(nw, "Mary", "Hollis", "Managing Director", "mary@northwindretail.co.uk");
await crmContact(hb, "Dev", "Patel", "Founder", "dev@harbourcoffee.co.uk");

async function deal(companyId, title, stage, value) {
  const ex = await sql(`SELECT id FROM crm_deals WHERE client_id=$1 AND title=$2`, [clientId, title]);
  if (ex[0]) return;
  await sql(`INSERT INTO crm_deals (client_id, company_id, title, stage, value, expected_close_on) VALUES ($1,$2,$3,$4,$5,$6)`, [clientId, companyId, title, stage, value, d(45)]);
}
await deal(nw, "Annual accounts & CT600 package", "proposal", 3800);
await deal(nw, "Payroll outsourcing", "negotiation", 2400);
await deal(hb, "VAT registration & first returns", "qualified", 950);

async function activity(companyId, kind, subject) {
  const ex = await sql(`SELECT id FROM crm_activities WHERE client_id=$1 AND subject=$2`, [clientId, subject]);
  if (ex[0]) return;
  await sql(`INSERT INTO crm_activities (client_id, company_id, kind, subject, created_by) VALUES ($1,$2,$3,$4,$5)`, [clientId, companyId, kind, subject, managerId]);
}
await activity(nw, "call", "Year-end planning call with Mary");
await activity(hb, "meeting", "VAT onboarding workshop");

// ---------------------------------------------------------------- outsourcing tasks
let partner = (await sql(`SELECT id FROM partner_teams WHERE client_id=$1 AND name='Bookkeeping Pod'`, [clientId]))[0];
if (!partner) {
  partner = (await sql(
    `INSERT INTO partner_teams (client_id, name, partner_org, email, speciality)
     VALUES ($1,'Bookkeeping Pod','LedgerWorks Outsourcing','pod@ledgerworks.example','Bookkeeping & reconciliations') RETURNING id`,
    [clientId]
  ))[0];
}
async function task(title, priority, status, dueIn, partnerTeam = null) {
  const ex = await sql(`SELECT id FROM tasks WHERE client_id=$1 AND title=$2`, [clientId, title]);
  if (ex[0]) return;
  const [t] = await sql(
    `INSERT INTO tasks (client_id, title, description, priority, status, due_on, created_by, partner_team_id)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`,
    [clientId, title, "Created during onboarding.", priority, status, d(dueIn), adminId, partnerTeam]
  );
  await sql(`INSERT INTO task_events (task_id, actor_id, event, detail) VALUES ($1,$2,'created',$3)`, [t.id, adminId, partnerTeam ? "Assigned to outsourcing partner" : "Assigned to team"]);
}
await task("Reconcile Barclays account to 31 July", "high", "in_progress", 5, partner.id);
await task("Chase overdue customer payments", "medium", "open", 10);
await task("Prepare VAT working papers for Q2", "high", "review", 3, partner.id);

console.log("✅ Seed complete.");
console.log("");
console.log("Demo logins (change these before going live!):");
console.log("  Leap Admin:        admin@leap.co.uk / LeapAdmin123!");
console.log("  Account Manager:   sarah@leap.co.uk / LeapManager123!");
console.log("  Client user:       james@acmetrading.co.uk / AcmeClient123!");
await sql.end();
