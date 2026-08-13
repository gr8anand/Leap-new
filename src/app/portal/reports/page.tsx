import Link from "next/link";
import { requireClientScope } from "@/lib/access";
import { profitAndLoss, balanceSheet, trialBalance, receivablesAgeing, payablesAgeing } from "@/lib/reports";
import { PageHeader, Card, CardTitle, Badge } from "@/components/ui";
import { gbp, fmtDateShort, cn } from "@/lib/format";

export const dynamic = "force-dynamic";
export const metadata = { title: "Reports" };

function lastDayOfMonth(year: number, month: number) {
  return new Date(Date.UTC(year, month + 1, 0)).toISOString().slice(0, 10);
}

export default async function ReportsPage({ searchParams }: { searchParams: { view?: string } }) {
  const scope = await requireClientScope();
  const clientId = scope.clientId;

  // Default reporting window: current financial year to date
  const now = new Date();
  const y = now.getUTCFullYear();
  const defaultFrom = `${y - 1}-04-01`;
  const from = /^\d{4}-\d{2}-\d{2}$/.test(searchParams.view ?? "") ? String(searchParams.view) : defaultFrom;
  const to = now.toISOString().slice(0, 10);

  const [pl, bs, tb, ar, ap] = await Promise.all([
    profitAndLoss(clientId, from, to),
    balanceSheet(clientId, to),
    trialBalance(clientId, from, to),
    receivablesAgeing(clientId),
    payablesAgeing(clientId),
  ]);

  const views = [
    { id: "pl", label: "Profit & Loss" },
    { id: "bs", label: "Balance Sheet" },
    { id: "tb", label: "Trial Balance" },
    { id: "ageing", label: "Debtors & Creditors" },
  ];
  const view = views.some((v) => v.id === searchParams.view) ? String(searchParams.view) : "pl";

  return (
    <div>
      <PageHeader title="Reports" subtitle={`From the double-entry ledger · ${fmtDateShort(from)} → ${fmtDateShort(to)}`} />

      <div className="mb-6 flex flex-wrap gap-1 rounded-xl bg-slate-100 p-1" style={{ width: "fit-content" }}>
        {views.map((v) => (
          <Link key={v.id} href={`/portal/reports?view=${v.id}`}
            className={cn("rounded-lg px-3.5 py-1.5 text-sm font-medium", view === v.id ? "bg-white text-slate-900 shadow-sm" : "text-slate-500 hover:text-slate-800")}>
            {v.label}
          </Link>
        ))}
      </div>

      {view === "pl" && (
        <div className="grid gap-6 lg:grid-cols-2">
          <Card>
            <CardTitle>Profit & Loss statement</CardTitle>
            <ReportSection title="Income" rows={pl.income.accounts} total={pl.income.total} />
            <ReportSection title="Cost of sales" rows={pl.cogs.accounts} total={pl.cogs.total} muted />
            <div className="my-2 flex justify-between border-t border-slate-200 pt-2 text-sm font-bold">
              <span>Gross profit</span><span>{gbp(pl.grossProfit)}</span>
            </div>
            <ReportSection title="Operating expenses" rows={pl.expenses.accounts} total={pl.expenses.total} muted />
            <div className="mt-3 flex justify-between rounded-xl bg-slate-900 px-4 py-3 text-sm font-bold text-white">
              <span>Net profit</span><span>{gbp(pl.netProfit)}</span>
            </div>
          </Card>
          <Card>
            <CardTitle>Commentary</CardTitle>
            <ul className="space-y-2 text-sm text-slate-600">
              <li>• Turnover of <b>{gbp(pl.income.total)}</b> with costs of <b>{gbp(pl.cogs.total + pl.expenses.total)}</b> gives a net margin of <b>{pl.income.total > 0 ? Math.round((pl.netProfit / pl.income.total) * 100) : 0}%</b>.</li>
              <li>• Figures are taken from posted journals only — drafts are excluded.</li>
              <li>• This feeds the year-end CT600 computation in the Filing Centre.</li>
            </ul>
          </Card>
        </div>
      )}

      {view === "bs" && (
        <div className="grid gap-6 lg:grid-cols-3">
          <Card>
            <CardTitle>Assets</CardTitle>
            <ReportSection rows={bs.assets.accounts} total={bs.assets.total} />
          </Card>
          <Card>
            <CardTitle>Liabilities</CardTitle>
            <ReportSection rows={bs.liabilities.accounts} total={bs.liabilities.total} />
          </Card>
          <Card>
            <CardTitle>Equity</CardTitle>
            <ReportSection rows={bs.equity.accounts} total={bs.equity.total} />
            <div className="mt-3 flex justify-between rounded-xl bg-slate-900 px-4 py-3 text-sm font-bold text-white">
              <span>Net assets</span><span>{gbp(bs.netAssets)}</span>
            </div>
          </Card>
        </div>
      )}

      {view === "tb" && (
        <Card pad={false}>
          <div className="p-5"><CardTitle>Trial balance</CardTitle></div>
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200">
              <thead><tr><th className="th">Code</th><th className="th">Account</th><th className="th">Type</th><th className="th text-right">Debit</th><th className="th text-right">Credit</th><th className="th text-right">Balance</th></tr></thead>
              <tbody className="divide-y divide-slate-100">
                {tb.map((r) => (
                  <tr key={r.code}>
                    <td className="td font-mono text-xs">{r.code}</td>
                    <td className="td">{r.name}</td>
                    <td className="td"><Badge tone={r.type === "income" ? "green" : r.type === "expense" ? "amber" : r.type === "asset" ? "blue" : r.type === "liability" ? "red" : "violet"}>{r.type}</Badge></td>
                    <td className="td text-right">{r.debit ? gbp(r.debit) : ""}</td>
                    <td className="td text-right">{r.credit ? gbp(r.credit) : ""}</td>
                    <td className="td text-right font-semibold">{gbp(r.balance)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {view === "ageing" && (
        <div className="grid gap-6 lg:grid-cols-2">
          <AgeingCard title="Debtors — money owed to you" data={ar} />
          <AgeingCard title="Creditors — money you owe" data={ap} />
        </div>
      )}
    </div>
  );
}

function ReportSection({ title, rows, total, muted }: { title?: string; rows: Array<{ code: string; name: string; amount: number }>; total?: number; muted?: boolean }) {
  return (
    <div className="mb-4">
      {title && <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-400">{title}</p>}
      {rows.length === 0 ? <p className="text-sm text-slate-300">—</p> : (
        <ul className="space-y-1">
          {rows.map((r, i) => (
            <li key={i} className="flex justify-between text-sm">
              <span className={muted ? "text-slate-500" : "text-slate-700"}>{r.name}</span>
              <span className="tabular-nums">{gbp(r.amount)}</span>
            </li>
          ))}
        </ul>
      )}
      {total !== undefined && (
        <div className="mt-1.5 flex justify-between border-t border-slate-100 pt-1.5 text-sm font-semibold">
          <span>Total</span><span>{gbp(total)}</span>
        </div>
      )}
    </div>
  );
}

function AgeingCard({ title, data }: { title: string; data: { rows: any[]; totals: Record<string, number> } }) {
  return (
    <Card pad={false}>
      <div className="p-5"><CardTitle>{title}</CardTitle></div>
      <div className="mb-4 grid grid-cols-4 gap-2 px-5 text-center text-xs">
        {(["current", "1-30", "31-60", "60+"] as const).map((b) => (
          <div key={b} className="rounded-xl bg-slate-50 px-2 py-2">
            <p className="text-slate-400">{b === "current" ? "Not due" : `${b} days`}</p>
            <p className="mt-0.5 font-bold text-slate-800">{gbp(data.totals[b])}</p>
          </div>
        ))}
      </div>
      {data.rows.length === 0 ? (
        <p className="px-5 pb-5 text-sm text-slate-400">Nothing outstanding. 🎉</p>
      ) : (
        <div className="overflow-x-auto pb-2">
          <table className="min-w-full divide-y divide-slate-200">
            <thead><tr><th className="th">Party</th><th className="th">Invoice</th><th className="th">Due</th><th className="th text-right">Outstanding</th></tr></thead>
            <tbody className="divide-y divide-slate-100">
              {data.rows.map((r, i) => (
                <tr key={i}>
                  <td className="td font-medium">{r.contact}</td>
                  <td className="td text-xs">{r.number}</td>
                  <td className="td text-xs">{fmtDateShort(r.due_date)}</td>
                  <td className="td text-right font-semibold">{gbp(r.outstanding)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}
