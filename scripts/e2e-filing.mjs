#!/usr/bin/env node
// End-to-end verification of the filing pipeline (VAT -> CT600 -> SA) against
// a live database, using the same engine + HMRC gateway the server actions call.
import assert from "node:assert";

if (!process.env.DATABASE_URL) process.env.DATABASE_URL = "postgres://postgres:postgres@localhost:55432/leap";

const { sql } = await import("../src/lib/db.ts");
const { computeVatBoxes } = await import("../src/lib/vat.ts");
const { submitVatReturn, submitCt600, submitSelfAssessment, hmrcMode } = await import("../src/lib/hmrc.ts");
const { computeCorporationTax, computeSelfAssessment } = await import("../src/lib/filings.ts");
const { profitAndLoss } = await import("../src/lib/reports.ts");

const client = (await sql(`SELECT * FROM clients WHERE name='Acme Trading Ltd'`))[0];
if (!client) { console.error("Run db:seed first."); process.exit(1); }
const clientId = client.id;
console.log("HMRC mode:", hmrcMode());

// --- VAT return: compute, draft, submit (mirrors submitVatReturnAction) ---
const start = "2026-04-01", end = "2026-06-30";
const boxes = await computeVatBoxes(clientId, start, end);
const due = new Date(end); due.setUTCMonth(due.getUTCMonth() + 1); due.setUTCDate(7);
const existing = await sql(`SELECT id FROM vat_returns WHERE client_id=$1 AND period_start=$2 AND period_end=$3`, [clientId, start, end]);
let vrId = existing[0]?.id;
if (!vrId) {
  vrId = (await sql(
    `INSERT INTO vat_returns (client_id,period_start,period_end,box1,box2,box3,box4,box5,box6,box7,box8,box9,due_by,status)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,'draft') RETURNING id`,
    [clientId, start, end, boxes.box1, boxes.box2, boxes.box3, boxes.box4, boxes.box5, boxes.box6, boxes.box7, boxes.box8, boxes.box9, due.toISOString().slice(0, 10)]
  ))[0].id;
}
const receipt = await submitVatReturn({ clientVatNumber: client.vat_number ?? "n/a", boxes, periodEnd: end });
await sql(`UPDATE vat_returns SET status='filed', submitted_at=now(), hmrc_receipt=$2 WHERE id=$1`, [vrId, JSON.stringify(receipt)]);
const filed = (await sql(`SELECT status, hmrc_receipt FROM vat_returns WHERE id=$1`, [vrId]))[0];
assert.equal(filed.status, "filed");
assert.ok(filed.hmrc_receipt.receiptId, "has HMRC receipt id");
console.log("✓ VAT return filed. receiptId:", filed.hmrc_receipt.receiptId, "· net due:", boxes.box3 - boxes.box4);

// --- CT600: profit from the open period, compute CT, submit ---
const period = (await sql(`SELECT * FROM accounting_periods WHERE client_id=$1 ORDER BY ends_on DESC LIMIT 1`, [clientId]))[0];
const iso = (d) => new Date(d).toISOString().slice(0, 10);
const pl = await profitAndLoss(clientId, iso(period.starts_on), iso(period.ends_on));
const ct = computeCorporationTax(pl.netProfit);
const ctReceipt = await submitCt600({ utr: client.utr ?? "n/a", periodEnd: iso(period.ends_on), ctDue: ct.ctDue });
assert.ok(ctReceipt.receiptId);
console.log("✓ CT600 computed. turnover:", pl.income.total, "· profit:", pl.netProfit, "· CT:", ct.ctDue, "· receipt:", ctReceipt.receiptId);

// --- Self Assessment ---
const saCalc = computeSelfAssessment({ employment: 30000, dividends: 5000, interest: 200, selfEmployedProfit: 0, otherIncome: 0 });
const saReceipt = await submitSelfAssessment({ utr: "9999999999", taxYear: "2025-26", totalDue: saCalc.totalDue });
assert.ok(saReceipt.receiptId);
console.log("✓ SA computed. tax:", saCalc.incomeTax + saCalc.dividendTax, "· receipt:", saReceipt.receiptId);

console.log("\n✅ FULL FILING PIPELINE (VAT + CT600 + SA) VERIFIED");
process.exit(0);
