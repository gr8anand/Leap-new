import Link from "next/link";
import { notFound } from "next/navigation";
import { sql } from "@/lib/db";
import { postInvoiceAction, voidInvoiceAction, deleteDraftInvoiceAction, recordPaymentAction, saveInvoiceAction } from "@/actions/records";
import InvoiceForm from "@/components/invoice-form";
import { PageHeader, Card, CardTitle, Badge, Table, invoiceStatusBadge } from "@/components/ui";
import { gbp, fmtDate } from "@/lib/format";

export async function InvoiceDetail({ clientId, invoiceId, kind }: { clientId: string; invoiceId: string; kind: "sale" | "purchase" }) {
  const [inv] = await sql(
    `SELECT i.*, c.name AS contact FROM invoices i LEFT JOIN contacts c ON c.id=i.contact_id WHERE i.id=$1 AND i.client_id=$2 AND i.kind=$3`,
    [invoiceId, clientId, kind]
  );
  if (!inv) notFound();

  const [lines, payments, accounts, contacts] = await Promise.all([
    sql(`SELECT il.*, a.code AS account_code, a.name AS account_name FROM invoice_lines il JOIN accounts a ON a.id=il.account_id WHERE il.invoice_id=$1 ORDER BY il.sort_order`, [invoiceId]),
    sql(`SELECT p.*, u.full_name AS by_name FROM payments p LEFT JOIN users u ON u.id=p.created_by WHERE p.invoice_id=$1 ORDER BY p.paid_on DESC`, [invoiceId]),
    sql(
      `SELECT id, code, name FROM accounts WHERE client_id=$1 AND archived=false AND type = $2 ORDER BY code`,
      [clientId, kind === "sale" ? "income" : "expense"]
    ),
    sql(
      `SELECT id, name FROM contacts WHERE client_id=$1 AND is_active AND (kind = $2 OR kind = 'both') ORDER BY name`,
      [clientId, kind === "sale" ? "customer" : "vendor"]
    ),
  ]);

  const total = Number(inv.total);
  const paid = payments.reduce((s, p) => s + Number(p.amount), 0);
  const b = invoiceStatusBadge(inv.status);
  const basePath = `/portal/${kind === "sale" ? "sales" : "purchases"}`;

  return (
    <div>
      <PageHeader
        title={inv.number}
        subtitle={`${inv.contact ?? "No contact"} · issued ${fmtDate(inv.issue_date)} · due ${fmtDate(inv.due_date)}`}
        actions={<Badge tone={b.tone}>{b.label}</Badge>}
      />

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          {inv.status === "draft" ? (
            <Card>
              <CardTitle>Edit draft</CardTitle>
              <form action={saveInvoiceAction} className="space-y-4">
                <input type="hidden" name="id" value={inv.id} />
                <input type="hidden" name="kind" value={kind} />
                <InvoiceForm
                  kind={kind}
                  accounts={accounts as any}
                  contacts={contacts as any}
                  initial={{ contactId: inv.contact_id ?? "", issueDate: iso(inv.issue_date), dueDate: iso(inv.due_date), notes: inv.notes ?? "" }}
                  initialLines={lines.map((l) => ({
                    description: l.description,
                    accountId: l.account_id,
                    qty: String(l.qty),
                    unitPrice: String(l.unit_price),
                    vatRate: String(l.vat_rate),
                  }))}
                />
                <div className="flex justify-end gap-2">
                  <Link href={basePath} className="btn-secondary">Cancel</Link>
                  <button className="btn-primary">Save draft</button>
                </div>
              </form>
            </Card>
          ) : (
            <>
              <Card pad={false}>
                <div className="p-5"><CardTitle>Line items</CardTitle></div>
                <table className="min-w-full divide-y divide-slate-200">
                  <thead><tr><th className="th">Description</th><th className="th">Account</th><th className="th text-right">Qty</th><th className="th text-right">Net</th><th className="th text-right">VAT</th><th className="th text-right">Gross</th></tr></thead>
                  <tbody className="divide-y divide-slate-100">
                    {lines.map((l) => (
                      <tr key={l.id}>
                        <td className="td">{l.description}</td>
                        <td className="td text-xs text-slate-500">{l.account_code} · {l.account_name}</td>
                        <td className="td text-right">{Number(l.qty)}</td>
                        <td className="td text-right">{gbp(l.net_amount)}</td>
                        <td className="td text-right text-xs">{gbp(l.vat_amount)} ({Number(l.vat_rate)}%)</td>
                        <td className="td text-right font-semibold">{gbp(l.gross_amount)}</td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr className="bg-slate-50">
                      <td className="td" colSpan={3} />
                      <td className="td text-right font-semibold">{gbp(inv.subtotal)}</td>
                      <td className="td text-right font-semibold">{gbp(inv.vat_amount)}</td>
                      <td className="td text-right font-bold">{gbp(total)}</td>
                    </tr>
                  </tfoot>
                </table>
              </Card>

              <Card pad={false}>
                <div className="p-5"><CardTitle>Payments</CardTitle></div>
                {payments.length === 0 ? (
                  <p className="px-5 pb-5 text-sm text-slate-400">No payments recorded yet.</p>
                ) : (
                  <div className="overflow-x-auto pb-2">
                    <table className="min-w-full divide-y divide-slate-200">
                      <thead><tr><th className="th">Date</th><th className="th">Method</th><th className="th">Reference</th><th className="th text-right">Amount</th></tr></thead>
                      <tbody className="divide-y divide-slate-100">
                        {payments.map((p) => (
                          <tr key={p.id}>
                            <td className="td">{fmtDate(p.paid_on)}</td>
                            <td className="td text-xs">{p.method}</td>
                            <td className="td text-xs">{p.reference ?? "—"}</td>
                            <td className="td text-right font-semibold">{gbp(p.amount)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </Card>
            </>
          )}
        </div>

        <div className="space-y-6">
          <Card>
            <CardTitle>Summary</CardTitle>
            <dl className="space-y-2 text-sm">
              <div className="flex justify-between"><dt className="text-slate-500">Total</dt><dd className="font-bold">{gbp(total)}</dd></div>
              <div className="flex justify-between"><dt className="text-slate-500">{kind === "sale" ? "Received" : "Paid"}</dt><dd className="font-semibold text-emerald-600">{gbp(paid)}</dd></div>
              <div className="flex justify-between"><dt className="text-slate-500">Balance</dt><dd className="font-semibold">{gbp(total - paid)}</dd></div>
            </dl>
          </Card>

          {inv.status === "draft" && (
            <Card>
              <CardTitle>Publish</CardTitle>
              <form action={postInvoiceAction.bind(null, clientId, inv.id)}>
                <button className="btn-primary w-full">Post to ledger</button>
              </form>
              <p className="mt-2 text-xs text-slate-400">
                Save the draft first, then post. Posting creates double-entry journals and feeds VAT.
              </p>
              <form action={deleteDraftInvoiceAction.bind(null, clientId, inv.id)} className="mt-3">
                <button className="btn-danger w-full">Delete draft</button>
              </form>
            </Card>
          )}

          {inv.status !== "draft" && inv.status !== "void" && total - paid > 0.005 && (
            <Card>
              <CardTitle>Record payment</CardTitle>
              <form action={recordPaymentAction} className="space-y-3">
                <input type="hidden" name="invoice_id" value={inv.id} />
                <div>
                  <label className="label">Amount</label>
                  <input name="amount" type="number" step="0.01" min="0.01" className="input" defaultValue={(total - paid).toFixed(2)} required />
                </div>
                <div>
                  <label className="label">Date</label>
                  <input name="paid_on" type="date" className="input" defaultValue={new Date().toISOString().slice(0, 10)} required />
                </div>
                <div>
                  <label className="label">Method</label>
                  <select name="method" className="input">
                    <option value="bank_transfer">Bank transfer</option>
                    <option value="card">Card</option>
                    <option value="cheque">Cheque</option>
                    <option value="cash">Cash</option>
                  </select>
                </div>
                <div>
                  <label className="label">Reference</label>
                  <input name="reference" className="input" placeholder="e.g. remittance ref" />
                </div>
                <button className="btn-primary w-full">{kind === "sale" ? "Receive payment" : "Pay bill"}</button>
              </form>
            </Card>
          )}

          {inv.status !== "draft" && inv.status !== "void" && (
            <Card>
              <CardTitle>Actions</CardTitle>
              <form action={voidInvoiceAction.bind(null, clientId, inv.id)}>
                <button className="btn-danger w-full">Void invoice</button>
              </form>
              <p className="mt-2 text-xs text-slate-400">Voiding reverses the ledger entries and any payments. Use with care.</p>
            </Card>
          )}
        </div>
      </div>
    </div>
  );
}

function iso(d: any): string {
  return new Date(d).toISOString().slice(0, 10);
}
