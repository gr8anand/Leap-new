import Link from "next/link";
import { requireClientScope } from "@/lib/access";
import { sql } from "@/lib/db";
import { currentTaxYear } from "@/lib/filings";
import { hmrcMode } from "@/lib/hmrc";
import {
  createPeriodAction, setPeriodStatusAction,
  createCt600DraftAction, submitCt600Action,
  createSaDraftAction, submitSaAction,
} from "@/actions/filings";
import { PageHeader, Card, CardTitle, Badge, Field } from "@/components/ui";
import { gbp, fmtDate, cn } from "@/lib/format";

export const dynamic = "force-dynamic";
export const metadata = { title: "Filing Centre" };

export default async function FilingsPage({ searchParams }: { searchParams: { tab?: string } }) {
  const scope = await requireClientScope();
  const clientId = scope.clientId;

  const [periods, ctFilings, saFilings, client] = await Promise.all([
    sql(`SELECT * FROM accounting_periods WHERE client_id=$1 ORDER BY ends_on DESC`, [clientId]),
    sql(
      `SELECT f.*, p.name AS period_name, p.starts_on, p.ends_on, u.full_name AS submitted_by_name
         FROM ct600_filings f
         LEFT JOIN accounting_periods p ON p.id = f.period_id
         LEFT JOIN users u ON u.id = f.submitted_by
        WHERE f.client_id=$1 ORDER BY f.created_at DESC`,
      [clientId]
    ),
    sql(`SELECT s.*, u.full_name AS submitted_by_name FROM sa_filings s LEFT JOIN users u ON u.id=s.submitted_by WHERE s.client_id=$1 ORDER BY s.created_at DESC`, [clientId]),
    sql(`SELECT name, utr FROM clients WHERE id=$1`, [clientId]),
  ]);

  const tab = ["periods", "ct600", "sa"].includes(searchParams.tab ?? "") ? String(searchParams.tab) : "ct600";

  return (
    <div>
      <PageHeader
        title="Filing Centre"
        subtitle="Year-end accounts, Corporation Tax and Self Assessment — filed to HMRC by your Leap team."
        actions={<Badge tone={hmrcMode() === "sandbox" ? "amber" : "green"}>HMRC gateway: {hmrcMode()}</Badge>}
      />

      <div className="mb-6 flex flex-wrap gap-1 rounded-xl bg-slate-100 p-1" style={{ width: "fit-content" }}>
        {[
          { id: "ct600", label: "Corporation Tax (CT600)" },
          { id: "sa", label: "Self Assessment" },
          { id: "periods", label: "Accounting periods" },
        ].map((t) => (
          <Link key={t.id} href={`/portal/filings?tab=${t.id}`}
            className={cn("rounded-lg px-3.5 py-1.5 text-sm font-medium", tab === t.id ? "bg-white text-slate-900 shadow-sm" : "text-slate-500 hover:text-slate-800")}>
            {t.label}
          </Link>
        ))}
      </div>

      {tab === "periods" && (
        <div className="grid gap-6 lg:grid-cols-3">
          <div className="lg:col-span-2">
            <Card pad={false}>
              <div className="p-5"><CardTitle>Accounting periods</CardTitle></div>
              {periods.length === 0 ? (
                <p className="px-5 pb-5 text-sm text-slate-400">No periods yet. Create one covering the financial year, then prepare the CT600 against it.</p>
              ) : (
                <div className="overflow-x-auto pb-2">
                  <table className="min-w-full divide-y divide-slate-200">
                    <thead><tr><th className="th">Period</th><th className="th">From</th><th className="th">To</th><th className="th">Status</th>{scope.practice && <th className="th" />}</tr></thead>
                    <tbody className="divide-y divide-slate-100">
                      {periods.map((p) => (
                        <tr key={p.id}>
                          <td className="td font-semibold">{p.name}</td>
                          <td className="td text-xs">{fmtDate(p.starts_on)}</td>
                          <td className="td text-xs">{fmtDate(p.ends_on)}</td>
                          <td className="td"><Badge tone={p.status === "open" ? "blue" : p.status === "closed" ? "slate" : "indigo"}>{p.status}</Badge></td>
                          {scope.practice && (
                            <td className="td">
                              <div className="flex gap-1">
                                {["open", "closed", "locked"].map((s) => s !== p.status && (
                                  <form key={s} action={setPeriodStatusAction.bind(null, clientId, p.id, s as any)}>
                                    <button className="rounded-lg bg-slate-100 px-2 py-1 text-[11px] font-semibold text-slate-600 hover:bg-slate-200">{s}</button>
                                  </form>
                                ))}
                              </div>
                            </td>
                          )}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Card>
          </div>
          <Card>
            <CardTitle>New period</CardTitle>
            <form action={createPeriodAction} className="space-y-3">
              <Field label="Name"><input name="name" className="input" placeholder="Year ended 2026" /></Field>
              <Field label="Starts on"><input name="starts_on" type="date" className="input" required /></Field>
              <Field label="Ends on"><input name="ends_on" type="date" className="input" required /></Field>
              <button className="btn-primary w-full">Create period</button>
            </form>
          </Card>
        </div>
      )}

      {tab === "ct600" && (
        <div className="grid gap-6 lg:grid-cols-3">
          <div className="space-y-4 lg:col-span-2">
            {ctFilings.length === 0 ? (
              <Card><p className="text-sm text-slate-400">No year-end filings yet. Leap prepares a CT600 from the profit &amp; loss of an accounting period.</p></Card>
            ) : ctFilings.map((f) => (
              <Card key={f.id}>
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <p className="font-semibold text-slate-900">{f.period_name ?? "Year-end filing"} {f.company_utr ? <span className="text-xs text-slate-400">· UTR {f.company_utr}</span> : null}</p>
                    <p className="text-xs text-slate-400">{f.starts_on ? `${fmtDate(f.starts_on)} → ${fmtDate(f.ends_on)}` : ""}</p>
                  </div>
                  {f.status === "filed"
                    ? <Badge tone="green">Filed with HMRC · {fmtDate(f.submitted_at)}</Badge>
                    : <Badge tone="amber">Draft</Badge>}
                </div>
                <dl className="mt-4 grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
                  <div><dt className="text-xs text-slate-400">Turnover</dt><dd className="font-semibold">{gbp(f.turnover)}</dd></div>
                  <div><dt className="text-xs text-slate-400">Total costs</dt><dd className="font-semibold">{gbp(f.total_costs)}</dd></div>
                  <div><dt className="text-xs text-slate-400">Taxable profit</dt><dd className="font-semibold">{gbp(f.taxable_profit)}</dd></div>
                  <div><dt className="text-xs text-slate-400">Corporation Tax</dt><dd className="font-bold text-indigo-700">{gbp(f.ct_due)}</dd></div>
                </dl>
                <p className="mt-2 text-xs text-slate-400">{f.ct_rate_note}</p>
                {f.status === "filed" && f.hmrc_receipt && (
                  <p className="mt-2 rounded-lg bg-emerald-50 px-3 py-2 text-xs text-emerald-700">
                    Receipt {String((f.hmrc_receipt as any).receiptId)} · processed {fmtDate((f.hmrc_receipt as any).processingDate)}
                  </p>
                )}
                {f.status === "draft" && scope.practice && (
                  <form action={submitCt600Action.bind(null, clientId, f.id)} className="mt-4">
                    <button className="btn-primary">File CT600 with HMRC</button>
                  </form>
                )}
              </Card>
            ))}
          </div>

          <Card>
            <CardTitle>Prepare year-end filing</CardTitle>
            <p className="mb-3 text-xs text-slate-500">Computes the period profit &amp; loss and applies Corporation Tax rates (19% small profits / 25% main with marginal relief).</p>
            {periods.length === 0 ? (
              <p className="text-sm text-slate-400">Create an accounting period first.</p>
            ) : scope.practice ? (
              <div className="space-y-3">
                {periods.filter((p) => !ctFilings.some((f) => f.period_id === p.id)).map((p) => (
                  <form key={p.id} action={createCt600DraftAction.bind(null, clientId, p.id)}>
                    <button className="btn-secondary w-full justify-between">
                      <span>{p.name}</span><span className="text-xs text-slate-400">{fmtDate(p.starts_on)} → {fmtDate(p.ends_on)}</span>
                    </button>
                  </form>
                ))}
                {periods.every((p) => ctFilings.some((f) => f.period_id === p.id)) && (
                  <p className="text-sm text-slate-400">All periods already have a CT600 draft.</p>
                )}
              </div>
            ) : (
              <p className="text-sm text-slate-400">Your Leap account manager prepares and files the year-end accounts.</p>
            )}
          </Card>
        </div>
      )}

      {tab === "sa" && (
        <div className="grid gap-6 lg:grid-cols-3">
          <div className="space-y-4 lg:col-span-2">
            {saFilings.length === 0 ? (
              <Card><p className="text-sm text-slate-400">No Self Assessments yet. Directors and sole traders can file SA100 returns here.</p></Card>
            ) : saFilings.map((f) => (
              <Card key={f.id}>
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <p className="font-semibold text-slate-900">{f.taxpayer_name} <span className="text-xs text-slate-400">· {f.tax_year}</span></p>
                    <p className="text-xs text-slate-400">UTR {f.utr ?? "—"}</p>
                  </div>
                  {f.status === "filed"
                    ? <Badge tone="green">Filed · {fmtDate(f.submitted_at)}</Badge>
                    : <Badge tone="amber">Draft</Badge>}
                </div>
                <dl className="mt-4 grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
                  <div><dt className="text-xs text-slate-400">Total income</dt><dd className="font-semibold">{gbp(Number(f.employment_income) + Number(f.dividends) + Number(f.interest) + Number(f.self_employed_profit) + Number(f.other_income))}</dd></div>
                  <div><dt className="text-xs text-slate-400">Income tax</dt><dd className="font-semibold">{gbp(f.income_tax)}</dd></div>
                  <div><dt className="text-xs text-slate-400">Class 4 NIC</dt><dd className="font-semibold">{gbp(f.class4_nic)}</dd></div>
                  <div><dt className="text-xs text-slate-400">Total due</dt><dd className="font-bold text-indigo-700">{gbp(f.total_due)}</dd></div>
                </dl>
                {f.status === "filed" && f.hmrc_receipt && (
                  <p className="mt-2 rounded-lg bg-emerald-50 px-3 py-2 text-xs text-emerald-700">
                    Receipt {String((f.hmrc_receipt as any).receiptId)}
                  </p>
                )}
                {f.status === "draft" && scope.practice && (
                  <form action={submitSaAction.bind(null, clientId, f.id)} className="mt-4">
                    <button className="btn-primary">File with HMRC</button>
                  </form>
                )}
              </Card>
            ))}
          </div>

          <Card>
            <CardTitle>New Self Assessment</CardTitle>
            <form action={createSaDraftAction} className="space-y-3">
              <Field label="Taxpayer name *"><input name="taxpayer_name" className="input" required placeholder="Jane Director" /></Field>
              <div className="grid grid-cols-2 gap-2">
                <Field label="UTR"><input name="utr" className="input" placeholder="10 digits" /></Field>
                <Field label="Tax year"><input name="tax_year" className="input" defaultValue={currentTaxYear()} /></Field>
              </div>
              <Field label="Employment income"><input name="employment_income" type="number" step="0.01" className="input" defaultValue="0" /></Field>
              <Field label="Self-employed profit"><input name="self_employed_profit" type="number" step="0.01" className="input" defaultValue="0" /></Field>
              <div className="grid grid-cols-3 gap-2">
                <Field label="Dividends"><input name="dividends" type="number" step="0.01" className="input" defaultValue="0" /></Field>
                <Field label="Interest"><input name="interest" type="number" step="0.01" className="input" defaultValue="0" /></Field>
                <Field label="Other"><input name="other_income" type="number" step="0.01" className="input" defaultValue="0" /></Field>
              </div>
              <button className="btn-primary w-full">Compute return</button>
              <p className="text-xs text-slate-400">Uses 2025-26 rates: PA £12,570, dividend allowance £500, Class 4 NIC 6%/2%.</p>
            </form>
          </Card>
        </div>
      )}
    </div>
  );
}
