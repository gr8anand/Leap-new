"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireClientScope, logAudit } from "@/lib/access";
import { sql, tx, round2 } from "@/lib/db";
import {
  computeLine,
  postSaleInvoice,
  postPurchaseInvoice,
  postPayment,
  postExpense,
  removeSourceEntries,
  refreshInvoiceStatus,
  type InvoiceLineInput,
} from "@/lib/posting";

const str = (v: FormDataEntryValue | null) => String(v ?? "").trim();
const strOrNull = (v: FormDataEntryValue | null) => (str(v) === "" ? null : str(v));
const numOr = (v: FormDataEntryValue | null, d = 0) => {
  const n = parseFloat(str(v));
  return Number.isFinite(n) ? n : d;
};

// ---------------------------------------------------------------------------
// Contacts (customers / vendors)
// ---------------------------------------------------------------------------
export async function saveContactAction(formData: FormData) {
  const scope = await requireClientScope(strOrNull(formData.get("scope_client_id")));
  const id = strOrNull(formData.get("id"));
  const values = [
    scope.clientId,
    str(formData.get("kind")) || "customer",
    str(formData.get("name")),
    strOrNull(formData.get("email")),
    strOrNull(formData.get("phone")),
    strOrNull(formData.get("company_number")),
    strOrNull(formData.get("address_line_1")),
    strOrNull(formData.get("city")),
    strOrNull(formData.get("postcode")),
    strOrNull(formData.get("vat_number")),
    strOrNull(formData.get("notes")),
  ];
  if (!values[2]) throw new Error("Contact name is required");
  if (id) {
    await sql(
      `UPDATE contacts SET kind=$2,name=$3,email=$4,phone=$5,company_number=$6,address_line_1=$7,city=$8,postcode=$9,vat_number=$10,notes=$11
        WHERE id=$1 AND client_id=$12`,
      [...values.slice(1), id, scope.clientId]
    );
  } else {
    await sql(
      `INSERT INTO contacts (client_id,kind,name,email,phone,company_number,address_line_1,city,postcode,vat_number,notes)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
      values
    );
  }
  await logAudit({ clientId: scope.clientId, userId: scope.user.id, action: id ? "contact.updated" : "contact.created", entity: "contacts", entityId: id });
  revalidatePath("/portal/contacts");
  revalidatePath("/portal/sales");
  revalidatePath("/portal/purchases");
}

export async function deleteContactAction(clientId: string, id: string) {
  const scope = await requireClientScope(clientId);
  await sql(`DELETE FROM contacts WHERE id=$1 AND client_id=$2`, [id, scope.clientId]);
  revalidatePath("/portal/contacts");
}

// ---------------------------------------------------------------------------
// Invoices (sales & purchases)
// ---------------------------------------------------------------------------
function parseLines(formData: FormData): InvoiceLineInput[] {
  const descriptions = formData.getAll("line_description[]").map(String);
  const accounts = formData.getAll("line_account[]").map(String);
  const qtys = formData.getAll("line_qty[]").map(String);
  const prices = formData.getAll("line_price[]").map(String);
  const vats = formData.getAll("line_vat[]").map(String);
  const lines: InvoiceLineInput[] = [];
  for (let i = 0; i < descriptions.length; i++) {
    if (!descriptions[i].trim()) continue;
    lines.push({
      description: descriptions[i],
      accountId: accounts[i],
      qty: parseFloat(qtys[i]) || 1,
      unitPrice: parseFloat(prices[i]) || 0,
      vatRate: parseFloat(vats[i] ?? "20") || 0,
    });
  }
  return lines;
}

export async function saveInvoiceAction(formData: FormData) {
  const scope = await requireClientScope(strOrNull(formData.get("scope_client_id")));
  const clientId = scope.clientId;
  const kind = (str(formData.get("kind")) === "purchase" ? "purchase" : "sale") as "sale" | "purchase";
  const id = strOrNull(formData.get("id"));
  const contactId = strOrNull(formData.get("contact_id"));
  const issueDate = str(formData.get("issue_date")) || new Date().toISOString().slice(0, 10);
  const dueDate = str(formData.get("due_date")) || issueDate;
  const notes = strOrNull(formData.get("notes"));
  const lines = parseLines(formData);
  if (lines.length === 0) throw new Error("Add at least one line item");

  let subtotal = 0;
  let vatAmount = 0;
  const computed = lines.map((l) => {
    const c = computeLine(l);
    subtotal += c.net;
    vatAmount += c.vat;
    return c;
  });
  subtotal = round2(subtotal);
  vatAmount = round2(vatAmount);
  const total = round2(subtotal + vatAmount);

  const invoiceId = await tx(async (t) => {
    let invoiceId = id;
    if (invoiceId) {
      const existing = await t(`SELECT status FROM invoices WHERE id=$1 AND client_id=$2`, [invoiceId, clientId]);
      if (!existing[0]) throw new Error("Invoice not found");
      if (existing[0].status !== "draft") throw new Error("Only drafts can be edited");
      await t(
        `UPDATE invoices SET contact_id=$2, issue_date=$3, due_date=$4, notes=$5, subtotal=$6, vat_amount=$7, total=$8 WHERE id=$1`,
        [invoiceId, contactId, issueDate, dueDate, notes, subtotal, vatAmount, total]
      );
      await t(`DELETE FROM invoice_lines WHERE invoice_id=$1`, [invoiceId]);
    } else {
      const number = await nextInvoiceNumber(t, clientId, kind);
      const rows = await t(
        `INSERT INTO invoices (client_id, kind, number, contact_id, issue_date, due_date, notes, subtotal, vat_amount, total, created_by)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING id`,
        [clientId, kind, number, contactId, issueDate, dueDate, notes, subtotal, vatAmount, total, scope.user.id]
      );
      invoiceId = rows[0].id;
    }
    for (let i = 0; i < lines.length; i++) {
      const l = lines[i];
      const c = computed[i];
      await t(
        `INSERT INTO invoice_lines (invoice_id, description, account_id, qty, unit_price, vat_rate, net_amount, vat_amount, gross_amount, sort_order)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
        [invoiceId, l.description, l.accountId, l.qty, l.unitPrice, l.vatRate, c.net, c.vat, c.gross, i]
      );
    }
    return invoiceId!;
  });

  await logAudit({ clientId, userId: scope.user.id, action: id ? "invoice.updated" : "invoice.created", entity: "invoices", entityId: invoiceId });
  revalidatePath("/portal/sales");
  revalidatePath("/portal/purchases");
  if (!id) redirect(`/portal/${kind === "sale" ? "sales" : "purchases"}/${invoiceId}`);
}

async function nextInvoiceNumber(t: any, clientId: string, kind: string): Promise<string> {
  const year = new Date().getUTCFullYear();
  const prefix = kind === "sale" ? "INV" : "BILL";
  const rows = await t(
    `SELECT count(*)::int AS n FROM invoices WHERE client_id=$1 AND kind=$2 AND number LIKE $3`,
    [clientId, kind, `${prefix}-${year}-%`]
  );
  return `${prefix}-${year}-${String(rows[0].n + 1).padStart(4, "0")}`;
}

export async function postInvoiceAction(clientId: string, invoiceId: string) {
  const scope = await requireClientScope(clientId);
  await tx(async (t) => {
    const inv = await t(`SELECT kind, status FROM invoices WHERE id=$1 AND client_id=$2`, [invoiceId, scope.clientId]);
    if (!inv[0] || inv[0].status !== "draft") throw new Error("Invoice is not in draft");
    await t(`UPDATE invoices SET status='posted', posted_at=now() WHERE id=$1`, [invoiceId]);
    if (inv[0].kind === "sale") await postSaleInvoice(scope.clientId, invoiceId, t);
    else await postPurchaseInvoice(scope.clientId, invoiceId, t);
  });
  await logAudit({ clientId: scope.clientId, userId: scope.user.id, action: "invoice.posted", entity: "invoices", entityId: invoiceId });
  revalidatePath("/portal/sales");
  revalidatePath("/portal/purchases");
  revalidatePath("/portal");
}

export async function voidInvoiceAction(clientId: string, invoiceId: string) {
  const scope = await requireClientScope(clientId);
  await tx(async (t) => {
    const inv = await t(`SELECT kind, status FROM invoices WHERE id=$1 AND client_id=$2`, [invoiceId, scope.clientId]);
    if (!inv[0]) throw new Error("Invoice not found");
    const source = inv[0].kind === "sale" ? "sale_invoice" : "purchase_invoice";
    await removeSourceEntries(source, invoiceId, t);
    await t(`DELETE FROM payments WHERE invoice_id=$1`, [invoiceId]);
    await t(`UPDATE invoices SET status='void' WHERE id=$1`, [invoiceId]);
  });
  await logAudit({ clientId: scope.clientId, userId: scope.user.id, action: "invoice.voided", entity: "invoices", entityId: invoiceId });
  revalidatePath("/portal/sales");
  revalidatePath("/portal/purchases");
}

export async function deleteDraftInvoiceAction(clientId: string, invoiceId: string) {
  const scope = await requireClientScope(clientId);
  await sql(`DELETE FROM invoices WHERE id=$1 AND client_id=$2 AND status='draft'`, [invoiceId, scope.clientId]);
  revalidatePath("/portal/sales");
  revalidatePath("/portal/purchases");
}

export async function recordPaymentAction(formData: FormData) {
  const scope = await requireClientScope(strOrNull(formData.get("scope_client_id")));
  const invoiceId = str(formData.get("invoice_id"));
  const amount = round2(numOr(formData.get("amount")));
  if (amount <= 0) throw new Error("Amount must be positive");
  const kindRow = await sql(`SELECT kind FROM invoices WHERE id=$1 AND client_id=$2`, [invoiceId, scope.clientId]);
  if (!kindRow[0]) throw new Error("Invoice not found");
  const kind = kindRow[0].kind as "sale" | "purchase";

  const paymentId = await tx(async (t) => {
    const rows = await t(
      `INSERT INTO payments (client_id, invoice_id, amount, paid_on, method, reference, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id`,
      [
        scope.clientId,
        invoiceId,
        amount,
        str(formData.get("paid_on")) || new Date().toISOString().slice(0, 10),
        str(formData.get("method")) || "bank_transfer",
        strOrNull(formData.get("reference")),
        scope.user.id,
      ]
    );
    await postPayment(scope.clientId, rows[0].id, kind, t);
    await refreshInvoiceStatus(t, invoiceId);
    return rows[0].id;
  });
  await logAudit({ clientId: scope.clientId, userId: scope.user.id, action: "payment.recorded", entity: "payments", entityId: paymentId });
  revalidatePath("/portal/sales");
  revalidatePath("/portal/purchases");
}

// ---------------------------------------------------------------------------
// Expenses
// ---------------------------------------------------------------------------
export async function saveExpenseAction(formData: FormData) {
  const scope = await requireClientScope(strOrNull(formData.get("scope_client_id")));
  const id = strOrNull(formData.get("id"));
  const net = round2(numOr(formData.get("net_amount")));
  const vatRate = numOr(formData.get("vat_rate"));
  const vat = round2((net * vatRate) / 100);
  const gross = round2(net + vat);
  const values = [
    scope.clientId,
    strOrNull(formData.get("contact_id")),
    str(formData.get("account_id")),
    str(formData.get("description")) || "Expense",
    str(formData.get("spent_on")) || new Date().toISOString().slice(0, 10),
    net,
    vat,
    gross,
    formData.get("vat_reclaimable") === "on",
    strOrNull(formData.get("notes")),
  ];
  let expenseId = id;
  if (id) {
    await sql(
      `UPDATE expenses SET contact_id=$2, account_id=$3, description=$4, spent_on=$5, net_amount=$6, vat_amount=$7, gross_amount=$8, vat_reclaimable=$9, notes=$10
        WHERE id=$1 AND client_id=$11`,
      [...values.slice(1), id, scope.clientId]
    );
    await tx(async (t) => {
      await removeSourceEntries("expense", id!, t);
      const exp = await t(`SELECT status FROM expenses WHERE id=$1`, [id]);
      if (exp[0]?.status === "posted") await postExpense(scope.clientId, id!, t);
    });
  } else {
    const rows = await sql(
      `INSERT INTO expenses (client_id, contact_id, account_id, description, spent_on, net_amount, vat_amount, gross_amount, vat_reclaimable, notes, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING id`,
      [...values, scope.user.id]
    );
    expenseId = rows[0].id;
    await tx(async (t) => postExpense(scope.clientId, expenseId!, t));
  }
  await logAudit({ clientId: scope.clientId, userId: scope.user.id, action: id ? "expense.updated" : "expense.created", entity: "expenses", entityId: expenseId });
  revalidatePath("/portal/expenses");
  revalidatePath("/portal");
}

export async function deleteExpenseAction(clientId: string, id: string) {
  const scope = await requireClientScope(clientId);
  await tx(async (t) => {
    await removeSourceEntries("expense", id, t);
    await t(`DELETE FROM expenses WHERE id=$1 AND client_id=$2`, [id, scope.clientId]);
  });
  revalidatePath("/portal/expenses");
}
