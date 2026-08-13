"use server";

import { revalidatePath } from "next/cache";
import { requireClientScope, requirePractice, logAudit } from "@/lib/access";
import { sql } from "@/lib/db";
import { computeVatBoxes, getVatSettings, vatPeriods } from "@/lib/vat";
import { computeCorporationTax, computeSelfAssessment } from "@/lib/filings";
import { submitVatReturn, submitCt600, submitSelfAssessment } from "@/lib/hmrc";
import { profitAndLoss } from "@/lib/reports";
import { isoOf } from "@/lib/posting";

const str = (v: FormDataEntryValue | null) => String(v ?? "").trim();
const strOrNull = (v: FormDataEntryValue | null) => (str(v) === "" ? null : str(v));
const numOr = (v: FormDataEntryValue | null, d = 0) => {
  const n = parseFloat(str(v));
  return Number.isFinite(n) ? n : d;
};

// ---------------------------------------------------------------------------
// VAT returns
// ---------------------------------------------------------------------------
export async function createVatReturnDraftAction(clientId: string, start: string, end: string) {
  const actor = await requirePractice();
  // Guard: account managers may only file clients assigned to them
  await requireClientScope(clientId);
  const existing = await sql(`SELECT id FROM vat_returns WHERE client_id=$1 AND period_start=$2 AND period_end=$3`, [clientId, start, end]);
  if (existing[0]) return;
  const boxes = await computeVatBoxes(clientId, start, end);
  const settings = await getVatSettings(clientId);
  const due = new Date(end);
  due.setUTCMonth(due.getUTCMonth() + 1);
  due.setUTCDate(7);
  const rows = await sql(
    `INSERT INTO vat_returns (client_id, period_start, period_end, box1,box2,box3,box4,box5,box6,box7,box8,box9, due_by, created_by)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) RETURNING id`,
    [clientId, start, end, boxes.box1, boxes.box2, boxes.box3, boxes.box4, boxes.box5, boxes.box6, boxes.box7, boxes.box8, boxes.box9, due.toISOString().slice(0, 10), actor.id]
  );
  await logAudit({ clientId, userId: actor.id, action: "vat_return.drafted", entity: "vat_returns", entityId: rows[0].id });
  revalidatePath("/portal/vat");
  revalidatePath("/admin/filings");
}

export async function submitVatReturnAction(clientId: string, returnId: string) {
  const actor = await requirePractice();
  await requireClientScope(clientId); // enforces assignment for account managers
  const client = (await sql(`SELECT vat_number, name FROM clients WHERE id=$1`, [clientId]))[0];
  const vr = (await sql(`SELECT * FROM vat_returns WHERE id=$1 AND client_id=$2`, [returnId, clientId]))[0];
  if (!vr) throw new Error("VAT return not found");
  if (vr.status === "filed") throw new Error("Already filed");

  const receipt = await submitVatReturn({
    clientVatNumber: client.vat_number ?? "n/a",
    boxes: { box1: Number(vr.box1), box2: Number(vr.box2), box3: Number(vr.box3), box4: Number(vr.box4), box5: Number(vr.box5), box6: Number(vr.box6), box7: Number(vr.box7), box8: Number(vr.box8), box9: Number(vr.box9) },
    periodEnd: isoOf(vr.period_end),
  });
  await sql(`UPDATE vat_returns SET status='filed', submitted_by=$2, submitted_at=now(), hmrc_receipt=$3 WHERE id=$1`, [
    returnId,
    actor.id,
    JSON.stringify(receipt),
  ]);
  await logAudit({ clientId, userId: actor.id, action: "vat_return.filed", entity: "vat_returns", entityId: returnId, meta: { receiptId: receipt.receiptId } });
  revalidatePath("/portal/vat");
  revalidatePath("/admin/filings");
}

// ---------------------------------------------------------------------------
// Accounting periods
// ---------------------------------------------------------------------------
export async function createPeriodAction(formData: FormData) {
  const scope = await requireClientScope(strOrNull(formData.get("scope_client_id")));
  const startsOn = str(formData.get("starts_on"));
  const endsOn = str(formData.get("ends_on"));
  if (!startsOn || !endsOn) throw new Error("Period dates required");
  const year = new Date(endsOn).getUTCFullYear();
  await sql(
    `INSERT INTO accounting_periods (client_id, name, starts_on, ends_on) VALUES ($1,$2,$3,$4)`,
    [scope.clientId, str(formData.get("name")) || `Year ended ${year}`, startsOn, endsOn]
  );
  revalidatePath("/portal/filings");
}

export async function setPeriodStatusAction(clientId: string, periodId: string, status: "open" | "closed" | "locked") {
  const actor = await requirePractice();
  await requireClientScope(clientId);
  await sql(`UPDATE accounting_periods SET status=$2 WHERE id=$1 AND client_id=$3`, [periodId, status, clientId]);
  revalidatePath("/portal/filings");
}

// ---------------------------------------------------------------------------
// CT600 — end of year accounts / Corporation Tax
// ---------------------------------------------------------------------------
export async function createCt600DraftAction(clientId: string, periodId: string) {
  const actor = await requirePractice();
  await requireClientScope(clientId);
  const period = (await sql(`SELECT * FROM accounting_periods WHERE id=$1 AND client_id=$2`, [periodId, clientId]))[0];
  if (!period) throw new Error("Accounting period not found");
  const client = (await sql(`SELECT utr FROM clients WHERE id=$1`, [clientId]))[0];

  const pl = await profitAndLoss(clientId, isoOf(period.starts_on), isoOf(period.ends_on));
  const turnover = pl.income.total;
  const totalCosts = Math.round((pl.cogs.total + pl.expenses.total) * 100) / 100;
  const profit = pl.netProfit;
  const ct = computeCorporationTax(profit);

  const rows = await sql(
    `INSERT INTO ct600_filings (client_id, period_id, company_utr, turnover, total_costs, taxable_profit, ct_rate_note, ct_due, created_by)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id`,
    [clientId, periodId, client.utr, turnover, totalCosts, profit, ct.note, ct.ctDue, actor.id]
  );
  await logAudit({ clientId, userId: actor.id, action: "ct600.drafted", entity: "ct600_filings", entityId: rows[0].id });
  revalidatePath("/portal/filings");
  revalidatePath("/admin/filings");
}

export async function submitCt600Action(clientId: string, filingId: string) {
  const actor = await requirePractice();
  await requireClientScope(clientId);
  const f = (await sql(`SELECT * FROM ct600_filings WHERE id=$1 AND client_id=$2`, [filingId, clientId]))[0];
  if (!f) throw new Error("Filing not found");
  if (f.status === "filed") throw new Error("Already filed");
  const client = (await sql(`SELECT utr FROM clients WHERE id=$1`, [clientId]))[0];
  const periodEnd = f.period_id
    ? ((await sql(`SELECT ends_on FROM accounting_periods WHERE id=$1`, [f.period_id]))[0]?.ends_on ?? new Date().toISOString())
    : new Date().toISOString();
  const receipt = await submitCt600({ utr: client.utr ?? f.company_utr ?? "n/a", periodEnd: isoOf(periodEnd), ctDue: Number(f.ct_due) });
  await sql(`UPDATE ct600_filings SET status='filed', submitted_by=$2, submitted_at=now(), hmrc_receipt=$3 WHERE id=$1`, [
    filingId,
    actor.id,
    JSON.stringify(receipt),
  ]);
  await logAudit({ clientId, userId: actor.id, action: "ct600.filed", entity: "ct600_filings", entityId: filingId, meta: { receiptId: receipt.receiptId } });
  revalidatePath("/portal/filings");
  revalidatePath("/admin/filings");
}

// ---------------------------------------------------------------------------
// Self Assessment
// ---------------------------------------------------------------------------
export async function createSaDraftAction(formData: FormData) {
  const scope = await requireClientScope(strOrNull(formData.get("scope_client_id")));
  const calc = computeSelfAssessment({
    employment: numOr(formData.get("employment_income")),
    dividends: numOr(formData.get("dividends")),
    interest: numOr(formData.get("interest")),
    selfEmployedProfit: numOr(formData.get("self_employed_profit")),
    otherIncome: numOr(formData.get("other_income")),
  });
  const rows = await sql(
    `INSERT INTO sa_filings (client_id, tax_year, taxpayer_name, utr, employment_income, dividends, interest, self_employed_profit, other_income,
                             personal_allowance, income_tax, class4_nic, total_due, created_by)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) RETURNING id`,
    [
      scope.clientId,
      str(formData.get("tax_year")),
      str(formData.get("taxpayer_name")),
      strOrNull(formData.get("utr")),
      numOr(formData.get("employment_income")),
      numOr(formData.get("dividends")),
      numOr(formData.get("interest")),
      numOr(formData.get("self_employed_profit")),
      numOr(formData.get("other_income")),
      calc.allowance,
      Math.round((calc.incomeTax + calc.dividendTax) * 100) / 100,
      calc.class4Nic,
      calc.totalDue,
      scope.user.id,
    ]
  );
  await logAudit({ clientId: scope.clientId, userId: scope.user.id, action: "sa.drafted", entity: "sa_filings", entityId: rows[0].id });
  revalidatePath("/portal/filings");
  revalidatePath("/admin/filings");
}

export async function submitSaAction(clientId: string, filingId: string) {
  const actor = await requirePractice();
  await requireClientScope(clientId);
  const f = (await sql(`SELECT * FROM sa_filings WHERE id=$1 AND client_id=$2`, [filingId, clientId]))[0];
  if (!f) throw new Error("Filing not found");
  if (f.status === "filed") throw new Error("Already filed");
  const receipt = await submitSelfAssessment({ utr: f.utr ?? "n/a", taxYear: f.tax_year, totalDue: Number(f.total_due) });
  await sql(`UPDATE sa_filings SET status='filed', submitted_by=$2, submitted_at=now(), hmrc_receipt=$3 WHERE id=$1`, [
    filingId,
    actor.id,
    JSON.stringify(receipt),
  ]);
  await logAudit({ clientId, userId: actor.id, action: "sa.filed", entity: "sa_filings", entityId: filingId, meta: { receiptId: receipt.receiptId } });
  revalidatePath("/portal/filings");
  revalidatePath("/admin/filings");
}
