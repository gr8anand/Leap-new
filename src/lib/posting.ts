import { sql, round2, type Row } from "./db";
import { systemAccountId } from "./chart";

export interface InvoiceLineInput {
  description: string;
  accountId: string;
  qty: number;
  unitPrice: number;
  vatRate: number; // percent
}

export function computeLine(l: InvoiceLineInput) {
  const net = round2(l.qty * l.unitPrice);
  const vat = round2((net * l.vatRate) / 100);
  return { net, vat, gross: round2(net + vat) };
}

interface EntryLine {
  accountId: string;
  debit: number;
  credit: number;
}

async function writeEntry(txSql: any, clientId: string, date: string, ref: string, source: string, sourceId: string, memo: string, lines: EntryLine[]) {
  const entries = await txSql(
    `INSERT INTO journal_entries (client_id, entry_date, ref, source, source_id, memo)
     VALUES ($1,$2,$3,$4,$5,$6) RETURNING id`,
    [clientId, date, ref, source, sourceId, memo]
  );
  const entryId = entries[0].id;
  for (const l of lines) {
    await txSql(
      `INSERT INTO journal_lines (entry_id, account_id, debit, credit) VALUES ($1,$2,$3,$4)`,
      [entryId, l.accountId, round2(l.debit), round2(l.credit)]
    );
  }
  return entryId;
}

async function removeEntriesForSource(txSql: any, source: string, sourceId: string) {
  const rows = await txSql(`SELECT id FROM journal_entries WHERE source = $1 AND source_id = $2`, [source, sourceId]);
  for (const r of rows) {
    await txSql(`DELETE FROM journal_entries WHERE id = $1`, [r.id]); // lines cascade
  }
}

/** Post a sales invoice: DR Debtors gross; CR income accounts net; CR VAT control. */
export async function postSaleInvoice(clientId: string, invoiceId: string, txSql: any = sql) {
  const inv = (await txSql(`SELECT * FROM invoices WHERE id = $1`, [invoiceId]))[0] as Row;
  const lines = await txSql(`SELECT * FROM invoice_lines WHERE invoice_id = $1 ORDER BY sort_order`, [invoiceId]);
  const debtors = await systemAccountId(clientId, "1000");
  const vatCtl = await systemAccountId(clientId, "2010");
  await removeEntriesForSource(txSql, "sale_invoice", invoiceId);
  const entryLines: EntryLine[] = [{ accountId: debtors, debit: Number(inv.total), credit: 0 }];
  for (const l of lines) entryLines.push({ accountId: l.account_id, debit: 0, credit: Number(l.net_amount) });
  if (Number(inv.vat_amount) > 0) entryLines.push({ accountId: vatCtl, debit: 0, credit: Number(inv.vat_amount) });
  await writeEntry(txSql, clientId, isoOf(inv.issue_date), inv.number, "sale_invoice", invoiceId, `Sales invoice ${inv.number}`, entryLines);
}

/** Post a purchase invoice: DR expense accounts net; DR VAT control; CR Creditors gross. */
export async function postPurchaseInvoice(clientId: string, invoiceId: string, txSql: any = sql) {
  const inv = (await txSql(`SELECT * FROM invoices WHERE id = $1`, [invoiceId]))[0] as Row;
  const lines = await txSql(`SELECT * FROM invoice_lines WHERE invoice_id = $1 ORDER BY sort_order`, [invoiceId]);
  const creditors = await systemAccountId(clientId, "2000");
  const vatCtl = await systemAccountId(clientId, "2010");
  await removeEntriesForSource(txSql, "purchase_invoice", invoiceId);
  const entryLines: EntryLine[] = [];
  for (const l of lines) entryLines.push({ accountId: l.account_id, debit: Number(l.net_amount), credit: 0 });
  if (Number(inv.vat_amount) > 0) entryLines.push({ accountId: vatCtl, debit: Number(inv.vat_amount), credit: 0 });
  entryLines.push({ accountId: creditors, debit: 0, credit: Number(inv.total) });
  await writeEntry(txSql, clientId, isoOf(inv.issue_date), inv.number, "purchase_invoice", invoiceId, `Purchase invoice ${inv.number}`, entryLines);
}

/** Record a payment against an invoice: sale -> DR Bank / CR Debtors, purchase -> DR Creditors / CR Bank.
 *  Note: payments.bank_account_id is a reference to the bank_accounts table; the
 *  journal always posts to the "1010 Bank" ledger account. */
export async function postPayment(clientId: string, paymentId: string, kind: "sale" | "purchase", txSql: any = sql) {
  const pay = (await txSql(`SELECT * FROM payments WHERE id = $1`, [paymentId]))[0] as Row;
  const bank = await systemAccountId(clientId, "1010");
  const debtors = await systemAccountId(clientId, "1000");
  const creditors = await systemAccountId(clientId, "2000");
  await removeEntriesForSource(txSql, "payment", paymentId);
  const lines: EntryLine[] =
    kind === "sale"
      ? [
          { accountId: bank, debit: Number(pay.amount), credit: 0 },
          { accountId: debtors, debit: 0, credit: Number(pay.amount) },
        ]
      : [
          { accountId: creditors, debit: Number(pay.amount), credit: 0 },
          { accountId: bank, debit: 0, credit: Number(pay.amount) },
        ];
  await writeEntry(txSql, clientId, isoOf(pay.paid_on), `PAY-${String(pay.reference || paymentId).slice(0, 8)}`, "payment", paymentId, `Payment`, lines);
}

/** Post an expense: DR account net; DR VAT (if reclaimable); CR bank gross. */
export async function postExpense(clientId: string, expenseId: string, txSql: any = sql) {
  const exp = (await txSql(`SELECT * FROM expenses WHERE id = $1`, [expenseId]))[0] as Row;
  const bank = await systemAccountId(clientId, "1010");
  const vatCtl = await systemAccountId(clientId, "2010");
  await removeEntriesForSource(txSql, "expense", expenseId);
  const lines: EntryLine[] = [{ accountId: exp.account_id, debit: Number(exp.net_amount), credit: 0 }];
  if (exp.vat_reclaimable && Number(exp.vat_amount) > 0)
    lines.push({ accountId: vatCtl, debit: Number(exp.vat_amount), credit: 0 });
  lines.push({ accountId: bank, debit: 0, credit: Number(exp.gross_amount) });
  await writeEntry(txSql, clientId, isoOf(exp.spent_on), `EXP-${String(expenseId).slice(0, 8)}`, "expense", expenseId, exp.description, lines);
}

/** Reverse (void) a posted document by deleting its journal entries. */
export async function removeSourceEntries(source: string, sourceId: string, txSql: any = sql) {
  await removeEntriesForSource(txSql, source, sourceId);
}

export function isoOf(d: any): string {
  const dt = new Date(d);
  return isNaN(dt.getTime()) ? new Date().toISOString().slice(0, 10) : dt.toISOString().slice(0, 10);
}

/** Recompute invoice status from its payments. */
export async function refreshInvoiceStatus(txSql: any, invoiceId: string) {
  const inv = (await txSql(`SELECT * FROM invoices WHERE id = $1`, [invoiceId]))[0] as Row;
  if (!inv || inv.status === "draft" || inv.status === "void") return;
  const rows = await txSql(`SELECT COALESCE(SUM(amount),0)::float8 AS paid FROM payments WHERE invoice_id = $1`, [invoiceId]);
  const paid = round2(rows[0].paid);
  const total = round2(Number(inv.total));
  const status = paid >= total && total > 0 ? "paid" : paid > 0 ? "partial" : "posted";
  await txSql(`UPDATE invoices SET status = $2 WHERE id = $1`, [invoiceId, status]);
}
