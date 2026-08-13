import { requireClientScope } from "@/lib/access";
import { sql } from "@/lib/db";
import { saveExpenseAction, deleteExpenseAction } from "@/actions/records";
import { PageHeader, Card, CardTitle, Badge, Table, EmptyState } from "@/components/ui";
import { gbp, fmtDateShort } from "@/lib/format";

export const dynamic = "force-dynamic";
export const metadata = { title: "Expenses" };

export default async function ExpensesPage() {
  const scope = await requireClientScope();
  const [expenses, accounts, vendors, totals] = await Promise.all([
    sql(
      `SELECT e.*, a.code AS account_code, a.name AS account_name, c.name AS vendor
         FROM expenses e
         JOIN accounts a ON a.id = e.account_id
         LEFT JOIN contacts c ON c.id = e.contact_id
        WHERE e.client_id=$1 ORDER BY e.spent_on DESC, e.created_at DESC`,
      [scope.clientId]
    ),
    sql(`SELECT id, code, name FROM accounts WHERE client_id=$1 AND type='expense' AND archived=false ORDER BY code`, [scope.clientId]),
    sql(`SELECT id, name FROM contacts WHERE client_id=$1 AND is_active AND kind IN ('vendor','both') ORDER BY name`, [scope.clientId]),
    sql(
      `SELECT COALESCE(SUM(gross_amount),0)::float8 AS total,
              COALESCE(SUM(vat_amount),0)::float8 AS vat
         FROM expenses WHERE client_id=$1 AND status='posted' AND spent_on >= date_trunc('quarter', now())::date`,
      [scope.clientId]
    ),
  ]);

  return (
    <div>
      <PageHeader title="Expenses" subtitle="Business spend, categorised to the ledger with reclaimable VAT." />

      <div className="mb-6 flex flex-wrap gap-2 text-sm">
        <span className="rounded-full bg-slate-100 px-3 py-1 text-slate-600">This quarter: <b>{gbp(totals[0].total)}</b></span>
        <span className="rounded-full bg-emerald-50 px-3 py-1 text-emerald-700">Input VAT reclaimable: <b>{gbp(totals[0].vat)}</b></span>
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="lg:col-span-2">
          {expenses.length === 0 ? (
            <EmptyState title="No expenses recorded" hint="Add everyday business costs — they post to the ledger and VAT return instantly." />
          ) : (
            <Table>
              <thead><tr><th className="th">Date</th><th className="th">Description</th><th className="th">Category</th><th className="th text-right">Net</th><th className="th text-right">VAT</th><th className="th text-right">Gross</th><th className="th" /></tr></thead>
              <tbody className="divide-y divide-slate-100">
                {expenses.map((e) => (
                  <tr key={e.id} className="hover:bg-slate-50">
                    <td className="td text-xs">{fmtDateShort(e.spent_on)}</td>
                    <td className="td">
                      <p className="font-medium">{e.description}</p>
                      <p className="text-xs text-slate-400">{e.vendor ?? "—"}</p>
                    </td>
                    <td className="td"><Badge>{e.account_code} {e.account_name}</Badge></td>
                    <td className="td text-right">{gbp(e.net_amount)}</td>
                    <td className="td text-right text-xs">{e.vat_reclaimable ? gbp(e.vat_amount) : <span className="text-slate-300">n/a</span>}</td>
                    <td className="td text-right font-semibold">{gbp(e.gross_amount)}</td>
                    <td className="td text-right">
                      <form action={deleteExpenseAction.bind(null, scope.clientId, e.id)}>
                        <button className="text-xs font-semibold text-rose-500 hover:underline">Delete</button>
                      </form>
                    </td>
                  </tr>
                ))}
              </tbody>
            </Table>
          )}
        </div>

        <Card>
          <CardTitle>Add expense</CardTitle>
          <form action={saveExpenseAction} className="space-y-3">
            <div><label className="label">Description *</label><input name="description" className="input" required placeholder="Laptop, software licence…" /></div>
            <div>
              <label className="label">Category *</label>
              <select name="account_id" className="input" required>
                {accounts.map((a) => <option key={a.id} value={a.id}>{a.code} · {a.name}</option>)}
              </select>
            </div>
            <div>
              <label className="label">Vendor</label>
              <select name="contact_id" className="input" defaultValue="">
                <option value="">—</option>
                {vendors.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
              </select>
            </div>
            <div><label className="label">Date *</label><input name="spent_on" type="date" className="input" required defaultValue={new Date().toISOString().slice(0, 10)} /></div>
            <div className="grid grid-cols-2 gap-2">
              <div><label className="label">Net amount *</label><input name="net_amount" type="number" step="0.01" min="0" className="input" required placeholder="0.00" /></div>
              <div>
                <label className="label">VAT rate</label>
                <select name="vat_rate" className="input">
                  <option value="20">20%</option><option value="5">5%</option><option value="0">0%</option>
                </select>
              </div>
            </div>
            <label className="flex items-center gap-2 text-sm text-slate-600">
              <input name="vat_reclaimable" type="checkbox" defaultChecked className="accent-indigo-600" /> VAT reclaimable (valid receipt)
            </label>
            <button className="btn-primary w-full">Add expense</button>
          </form>
        </Card>
      </div>
    </div>
  );
}
