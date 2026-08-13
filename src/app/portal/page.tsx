import Link from "next/link";
import { requireClientScope } from "@/lib/access";
import { sql } from "@/lib/db";
import { dashboardStats, monthlySeries } from "@/lib/reports";
import { getVatSettings, vatPeriods } from "@/lib/vat";
import { BarChart, Donut } from "@/components/charts";
import { PageHeader, Card, CardTitle, Stat, Badge, invoiceStatusBadge, LinkButton } from "@/components/ui";
import { gbp, fmtDateShort, fmtDate } from "@/lib/format";

export const dynamic = "force-dynamic";
export const metadata = { title: "Dashboard" };

export default async function PortalDashboard() {
  const scope = await requireClientScope();
  const clientId = scope.clientId;

  const [stats, series, recentInvoices, tasks, vatSettings, expensesByCat] = await Promise.all([
    dashboardStats(clientId),
    monthlySeries(clientId, 6),
    sql(
      `SELECT i.id, i.number, i.issue_date, i.total::float8 AS total, i.status, c.name AS contact
         FROM invoices i LEFT JOIN contacts c ON c.id = i.contact_id
        WHERE i.client_id=$1 AND i.kind='sale' AND i.status <> 'draft'
        ORDER BY i.issue_date DESC LIMIT 5`,
      [clientId]
    ),
    sql(
      `SELECT t.title, t.status, t.priority, t.due_on
         FROM tasks t WHERE t.client_id=$1 AND t.status <> 'done' ORDER BY t.due_on NULLS LAST LIMIT 5`,
      [clientId]
    ),
    getVatSettings(clientId),
    sql(
      `SELECT a.name, SUM(e.net_amount)::float8 AS amt
         FROM expenses e JOIN accounts a ON a.id = e.account_id
        WHERE e.client_id=$1 AND e.status='posted' AND e.spent_on >= (now() - interval '6 months')::date
        GROUP BY a.name ORDER BY amt DESC LIMIT 5`,
      [clientId]
    ),
  ]);

  const donutColors = ["#6366f1", "#22c55e", "#f59e0b", "#0ea5e9", "#e11d48"];
  const donutSegments = expensesByCat.map((e, i) => ({ name: e.name, value: e.amt, color: donutColors[i % donutColors.length] }));

  // Next VAT deadline
  let nextVat: { dueBy: string; end: string } | null = null;
  if (vatSettings) {
    const periods = vatPeriods(Number(vatSettings.stagger_month), vatSettings.registered_on ? String(vatSettings.registered_on).slice(0, 10) : null, new Date());
    const open = periods.find((p) => new Date(p.dueBy) >= new Date() && !false);
    if (open) nextVat = { dueBy: open.dueBy, end: open.end };
  }

  return (
    <div>
      <PageHeader
        title="Dashboard"
        subtitle="Your business at a glance — live from the ledger."
        actions={
          <>
            <LinkButton href="/portal/sales/new">+ Sales invoice</LinkButton>
            <LinkButton href="/portal/expenses" variant="secondary">+ Expense</LinkButton>
          </>
        }
      />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Stat label="Cash (bank)" value={gbp(stats.cashOnHand)} sub="ledger balance" />
        <Stat label="Awaiting payment" value={gbp(stats.outstandingSales)} sub="from customers" tone="accent" />
        <Stat label="You owe suppliers" value={gbp(stats.outstandingPurchases)} sub="unpaid purchase invoices" />
        <Stat label="Profit to date" value={gbp(stats.ytdProfit)} sub={`Income ${gbp(stats.ytdIncome)} · Costs ${gbp(stats.ytdExpenses)}`} tone={stats.ytdProfit >= 0 ? "good" : "bad"} />
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardTitle>Income vs expenses — last 6 months</CardTitle>
          <BarChart data={series.map((s) => ({ label: s.label, a: s.income, b: s.expenses }))} />
        </Card>

        <Card>
          <CardTitle>Where money goes</CardTitle>
          {donutSegments.length === 0 ? (
            <p className="text-sm text-slate-400">No expenses in the last 6 months.</p>
          ) : (
            <Donut segments={donutSegments} label="Expenses" sub="6 months" />
          )}
          {nextVat && (
            <div className="mt-5 rounded-xl bg-indigo-50 px-4 py-3">
              <p className="text-xs font-semibold uppercase tracking-wide text-indigo-500">Next VAT deadline</p>
              <p className="mt-1 text-sm font-bold text-indigo-900">{fmtDate(nextVat.dueBy)}</p>
              <p className="text-xs text-indigo-600">Quarter ending {fmtDate(nextVat.end)} · <Link href="/portal/vat" className="underline">prepare return</Link></p>
            </div>
          )}
        </Card>
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <Card pad={false}>
          <div className="p-5"><CardTitle action={<Link href="/portal/sales" className="text-xs font-semibold text-indigo-600 hover:underline">All sales</Link>}>Recent sales invoices</CardTitle></div>
          {recentInvoices.length === 0 ? (
            <p className="px-5 pb-5 text-sm text-slate-400">No posted invoices yet — create your first sales invoice.</p>
          ) : (
            <div className="overflow-x-auto pb-2">
              <table className="min-w-full divide-y divide-slate-200">
                <thead><tr><th className="th">Invoice</th><th className="th">Customer</th><th className="th">Total</th><th className="th">Status</th></tr></thead>
                <tbody className="divide-y divide-slate-100">
                  {recentInvoices.map((inv) => {
                    const b = invoiceStatusBadge(inv.status);
                    return (
                      <tr key={inv.id}>
                        <td className="td"><Link href={`/portal/sales/${inv.id}`} className="font-semibold text-indigo-600 hover:underline">{inv.number}</Link><p className="text-xs text-slate-400">{fmtDateShort(inv.issue_date)}</p></td>
                        <td className="td">{inv.contact ?? "—"}</td>
                        <td className="td font-semibold">{gbp(inv.total)}</td>
                        <td className="td"><Badge tone={b.tone}>{b.label}</Badge></td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </Card>

        <Card pad={false}>
          <div className="p-5"><CardTitle action={<Link href="/portal/tasks" className="text-xs font-semibold text-indigo-600 hover:underline">Task board</Link>}>Open tasks</CardTitle></div>
          {tasks.length === 0 ? (
            <p className="px-5 pb-5 text-sm text-slate-400">No open tasks. Use the Tasks module to assign work to your team or outsourcing partners.</p>
          ) : (
            <ul className="space-y-2 px-5 pb-5">
              {tasks.map((t, i) => (
                <li key={i} className="flex items-center justify-between rounded-xl bg-slate-50 px-3 py-2.5">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-slate-800">{t.title}</p>
                    <p className="text-xs text-slate-400">{t.due_on ? `due ${fmtDateShort(t.due_on)}` : "no due date"}</p>
                  </div>
                  <Badge tone={t.priority === "urgent" ? "red" : t.priority === "high" ? "amber" : "slate"}>{t.priority}</Badge>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </div>
  );
}
