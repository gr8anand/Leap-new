import { requirePractice } from "@/lib/access";
import { sql } from "@/lib/db";
import { submitVatReturnAction, submitCt600Action, submitSaAction } from "@/actions/filings";
import { PageHeader, Card, CardTitle, Badge, Table } from "@/components/ui";
import { fmtDate, gbp } from "@/lib/format";

export const dynamic = "force-dynamic";
export const metadata = { title: "Filing Centre" };

export default async function AdminFilingsPage() {
  const me = await requirePractice();
  const assignedJoin = me.role === "account_manager"
    ? "JOIN client_account_managers cam ON cam.client_id = c.id AND cam.user_id = $1"
    : "";
  const params = me.role === "account_manager" ? [me.id] : [];

  const [vatDrafts, ctDrafts, saDrafts, recent] = await Promise.all([
    sql(
      `SELECT vr.id, vr.client_id, c.name AS client, vr.period_start, vr.period_end, vr.due_by,
              (vr.box3 - vr.box4)::float8 AS net_due
         FROM vat_returns vr JOIN clients c ON c.id = vr.client_id ${assignedJoin}
        WHERE vr.status IN ('draft','approved') ORDER BY vr.due_by`,
      params
    ),
    sql(
      `SELECT f.id, f.client_id, c.name AS client, p.name AS period, f.taxable_profit::float8 AS profit, f.ct_due::float8 AS ct_due
         FROM ct600_filings f JOIN clients c ON c.id = f.client_id ${assignedJoin}
         LEFT JOIN accounting_periods p ON p.id = f.period_id
        WHERE f.status='draft' ORDER BY f.created_at DESC`,
      params
    ),
    sql(
      `SELECT s.id, s.client_id, c.name AS client, s.tax_year, s.taxpayer_name, s.total_due::float8 AS total_due
         FROM sa_filings s JOIN clients c ON c.id = s.client_id ${assignedJoin}
        WHERE s.status='draft' ORDER BY s.created_at DESC`,
      params
    ),
    sql(
      `SELECT 'VAT' AS kind, c.name AS client, period_end::text AS ref, submitted_at
         FROM vat_returns vr JOIN clients c ON c.id = vr.client_id WHERE vr.status='filed'
         UNION ALL
         SELECT 'CT600', c.name, 'FY', f.submitted_at FROM ct600_filings f JOIN clients c ON c.id=f.client_id WHERE f.status='filed'
         UNION ALL
         SELECT 'SA', c.name, s.tax_year, s.submitted_at FROM sa_filings s JOIN clients c ON c.id=s.client_id WHERE s.status='filed'
         ORDER BY submitted_at DESC LIMIT 10`,
      []
    ),
  ]);

  const totalQueued = vatDrafts.length + ctDrafts.length + saDrafts.length;

  return (
    <div>
      <PageHeader
        title="Filing Centre"
        subtitle="Submit VAT returns, end-of-year accounts (CT600) and Self Assessments to HMRC on behalf of clients."
        actions={<Badge tone={totalQueued ? "amber" : "green"}>{totalQueued} awaiting submission</Badge>}
      />

      <div className="space-y-6">
        <Card pad={false}>
          <div className="p-5"><CardTitle>VAT returns ready to file</CardTitle></div>
          {vatDrafts.length === 0 ? (
            <p className="px-5 pb-5 text-sm text-slate-400">No VAT returns awaiting submission. Build returns in a client workspace → VAT.</p>
          ) : (
            <div className="overflow-x-auto pb-2">
              <table className="min-w-full divide-y divide-slate-200">
                <thead><tr><th className="th">Client</th><th className="th">Period</th><th className="th">Due by</th><th className="th">Net VAT</th><th className="th" /></tr></thead>
                <tbody className="divide-y divide-slate-100">
                  {vatDrafts.map((r) => (
                    <tr key={r.id}>
                      <td className="td font-semibold">{r.client}</td>
                      <td className="td text-xs">{fmtDate(r.period_start)} → {fmtDate(r.period_end)}</td>
                      <td className="td"><Badge tone={new Date(r.due_by) < new Date() ? "red" : "amber"}>{fmtDate(r.due_by)}</Badge></td>
                      <td className="td font-semibold">{gbp(r.net_due)}</td>
                      <td className="td text-right">
                        <form action={submitVatReturnAction.bind(null, r.client_id, r.id)}>
                          <button className="btn-primary text-xs">Submit to HMRC</button>
                        </form>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>

        <div className="grid gap-6 lg:grid-cols-2">
          <Card pad={false}>
            <div className="p-5"><CardTitle>CT600 drafts</CardTitle></div>
            {ctDrafts.length === 0 ? <p className="px-5 pb-5 text-sm text-slate-400">Draft year-end filings from a client workspace → Filing Centre.</p> : (
              <div className="overflow-x-auto pb-2">
                <table className="min-w-full divide-y divide-slate-200">
                  <thead><tr><th className="th">Client</th><th className="th">Period</th><th className="th">CT due</th><th className="th" /></tr></thead>
                  <tbody className="divide-y divide-slate-100">
                    {ctDrafts.map((f) => (
                      <tr key={f.id}>
                        <td className="td font-semibold">{f.client}</td>
                        <td className="td text-xs">{f.period ?? "—"}</td>
                        <td className="td font-semibold">{gbp(f.ct_due)}</td>
                        <td className="td text-right">
                          <form action={submitCt600Action.bind(null, f.client_id, f.id)}>
                            <button className="btn-primary text-xs">File CT600</button>
                          </form>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>

          <Card pad={false}>
            <div className="p-5"><CardTitle>Self Assessment drafts</CardTitle></div>
            {saDrafts.length === 0 ? <p className="px-5 pb-5 text-sm text-slate-400">Create SA returns in a client workspace → Filing Centre.</p> : (
              <div className="overflow-x-auto pb-2">
                <table className="min-w-full divide-y divide-slate-200">
                  <thead><tr><th className="th">Taxpayer</th><th className="th">Year</th><th className="th">Tax due</th><th className="th" /></tr></thead>
                  <tbody className="divide-y divide-slate-100">
                    {saDrafts.map((f) => (
                      <tr key={f.id}>
                        <td className="td">
                          <p className="font-semibold">{f.taxpayer_name}</p>
                          <p className="text-xs text-slate-400">{f.client}</p>
                        </td>
                        <td className="td">{f.tax_year}</td>
                        <td className="td font-semibold">{gbp(f.total_due)}</td>
                        <td className="td text-right">
                          <form action={submitSaAction.bind(null, f.client_id, f.id)}>
                            <button className="btn-primary text-xs">File SA</button>
                          </form>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </div>

        <Card pad={false}>
          <div className="p-5"><CardTitle>Recently filed with HMRC</CardTitle></div>
          {recent.length === 0 ? <p className="px-5 pb-5 text-sm text-slate-400">Nothing filed yet.</p> : (
            <div className="overflow-x-auto pb-2">
              <table className="min-w-full divide-y divide-slate-200">
                <thead><tr><th className="th">Type</th><th className="th">Client</th><th className="th">Period</th><th className="th">Submitted</th></tr></thead>
                <tbody className="divide-y divide-slate-100">
                  {recent.map((r, i) => (
                    <tr key={i}>
                      <td className="td"><Badge tone="green">{r.kind}</Badge></td>
                      <td className="td font-medium">{r.client}</td>
                      <td className="td text-xs">{r.ref}</td>
                      <td className="td text-xs">{fmtDate(r.submitted_at)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}
