import { requireClientScope } from "@/lib/access";
import { sql } from "@/lib/db";
import { getVatSettings, vatPeriods, computeVatBoxes } from "@/lib/vat";
import { hmrcMode } from "@/lib/hmrc";
import { createVatReturnDraftAction, submitVatReturnAction } from "@/actions/filings";
import { PageHeader, Card, CardTitle, Badge, Table, EmptyState } from "@/components/ui";
import { gbp, fmtDate } from "@/lib/format";

export const dynamic = "force-dynamic";
export const metadata = { title: "VAT" };

const MONTHS = ["January","February","March","April","May","June","July","August","September","October","November","December"];

export default async function VatPage() {
  const scope = await requireClientScope();
  const clientId = scope.clientId;
  const settings = await getVatSettings(clientId);
  const returns = await sql(
    `SELECT vr.*, u.full_name AS submitted_by_name
       FROM vat_returns vr LEFT JOIN users u ON u.id = vr.submitted_by
      WHERE vr.client_id=$1 ORDER BY vr.period_end DESC`,
    [clientId]
  );

  const filedPeriodEnds = new Set(returns.map((r) => String(r.period_end).slice(0, 10)));
  const periods = settings
    ? vatPeriods(Number(settings.stagger_month), settings.registered_on ? String(settings.registered_on).slice(0, 10) : null, new Date()).reverse()
    : [];
  const openPeriods = periods.filter((p) => !filedPeriodEnds.has(p.end)).slice(0, 6);

  return (
    <div>
      <PageHeader
        title="VAT"
        subtitle="Making Tax Digital style returns, built from your posted invoices and expenses."
        actions={<Badge tone={hmrcMode() === "sandbox" ? "amber" : "green"}>HMRC gateway: {hmrcMode()}</Badge>}
      />

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <Card pad={false}>
            <div className="p-5"><CardTitle>VAT returns</CardTitle></div>
            {returns.length === 0 ? (
              <EmptyState title="No VAT returns yet" hint="Leap prepares each quarterly return from your ledger and files it to HMRC." />
            ) : (
              <div className="overflow-x-auto pb-2">
                <table className="min-w-full divide-y divide-slate-200">
                  <thead><tr><th className="th">Period</th><th className="th text-right">VAT due</th><th className="th text-right">Reclaimed</th><th className="th text-right">Net</th><th className="th">Status</th><th className="th" /></tr></thead>
                  <tbody className="divide-y divide-slate-100">
                    {returns.map((r) => {
                      const net = Number(r.box3) - Number(r.box4);
                      return (
                        <tr key={r.id}>
                          <td className="td text-xs">{fmtDate(r.period_start)} → {fmtDate(r.period_end)}</td>
                          <td className="td text-right">{gbp(r.box3)}</td>
                          <td className="td text-right">{gbp(r.box4)}</td>
                          <td className="td text-right font-semibold">{gbp(net)}</td>
                          <td className="td">
                            {r.status === "filed"
                              ? <Badge tone="green">Filed · {fmtDate(r.submitted_at)}</Badge>
                              : <Badge tone="amber">Draft — awaiting Leap</Badge>}
                          </td>
                          <td className="td text-right">
                            {r.status !== "filed" && scope.practice && (
                              <form action={submitVatReturnAction.bind(null, clientId, r.id)}>
                                <button className="btn-primary text-xs">Submit to HMRC</button>
                              </form>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </Card>

          {scope.practice && openPeriods.length > 0 && (
            <Card pad={false}>
              <div className="p-5"><CardTitle>Prepare a return</CardTitle></div>
              <div className="overflow-x-auto pb-2">
                <table className="min-w-full divide-y divide-slate-200">
                  <thead><tr><th className="th">Period end</th><th className="th">Filing deadline</th><th className="th" /></tr></thead>
                  <tbody className="divide-y divide-slate-100">
                    {openPeriods.map((p) => (
                      <tr key={p.end}>
                        <td className="td">{fmtDate(p.end)}</td>
                        <td className="td"><Badge tone={new Date(p.dueBy) < new Date() ? "red" : "amber"}>due {fmtDate(p.dueBy)}</Badge></td>
                        <td className="td text-right">
                          <form action={createVatReturnDraftAction.bind(null, clientId, p.start, p.end)}>
                            <button className="btn-secondary text-xs">Compute 9 boxes</button>
                          </form>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
          )}
        </div>

        <div className="space-y-6">
          <Card>
            <CardTitle>VAT profile</CardTitle>
            {settings ? (
              <dl className="space-y-2 text-sm">
                <div className="flex justify-between"><dt className="text-slate-500">VAT number</dt><dd className="font-semibold">{settings.vat_number ?? "—"}</dd></div>
                <div className="flex justify-between"><dt className="text-slate-500">Registered</dt><dd>{settings.registered_on ? fmtDate(settings.registered_on) : "—"}</dd></div>
                <div className="flex justify-between"><dt className="text-slate-500">Scheme</dt><dd className="capitalize">{String(settings.scheme).replace("_", " ")}</dd></div>
                <div className="flex justify-between"><dt className="text-slate-500">Frequency</dt><dd className="capitalize">{settings.filing_frequency}</dd></div>
                <div className="flex justify-between"><dt className="text-slate-500">Stagger</dt><dd>{MONTHS[Number(settings.stagger_month) - 1]}</dd></div>
              </dl>
            ) : (
              <p className="text-sm text-slate-400">Not VAT registered. Your Leap account manager can register the business and switch this on.</p>
            )}
          </Card>

          <Card>
            <CardTitle>How the 9 boxes work</CardTitle>
            <ul className="space-y-2 text-xs text-slate-500">
              <li><b className="text-slate-700">Box 1</b> Output VAT on sales</li>
              <li><b className="text-slate-700">Box 4</b> Input VAT on purchases &amp; expenses</li>
              <li><b className="text-slate-700">Box 5</b> Net VAT to pay (or reclaim)</li>
              <li><b className="text-slate-700">Box 6 / 7</b> Total sales / purchases excl. VAT</li>
            </ul>
            <p className="mt-3 rounded-lg bg-slate-50 p-2.5 text-xs text-slate-500">
              Returns are computed on invoice-date accounting from posted sales, purchase invoices and expenses.
            </p>
          </Card>
        </div>
      </div>
    </div>
  );
}
