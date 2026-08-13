import { notFound, redirect } from "next/navigation";
import { requireClientScope } from "@/lib/access";
import { sql } from "@/lib/db";
import { addOfficerAction, addCompanyPeriodAction, setCompanyPeriodStatusAction, addActivityAction, saveCrmCompanyAction } from "@/actions/crm";
import { PageHeader, Card, CardTitle, Badge, Field } from "@/components/ui";
import { fmtDate, gbp } from "@/lib/format";

export const dynamic = "force-dynamic";
export const metadata = { title: "CRM Company" };

const MONTHS = ["January","February","March","April","May","June","July","August","September","October","November","December"];

export default async function CrmCompanyDetail({ params }: { params: { id: string } }) {
  const scope = await requireClientScope();
  const [company] = await sql(`SELECT * FROM crm_companies WHERE id=$1 AND client_id=$2`, [params.id, scope.clientId]);
  if (!company) notFound();

  const [officers, periods, people, deals, activities] = await Promise.all([
    sql(`SELECT * FROM crm_officers WHERE company_id=$1 ORDER BY appointed_on NULLS LAST`, [params.id]),
    sql(`SELECT * FROM crm_company_periods WHERE company_id=$1 ORDER BY ends_on DESC`, [params.id]),
    sql(`SELECT * FROM crm_contacts WHERE company_id=$1 ORDER BY first_name`, [params.id]),
    sql(`SELECT * FROM crm_deals WHERE company_id=$1 ORDER BY created_at DESC`, [params.id]),
    sql(`SELECT a.*, u.full_name AS by_name FROM crm_activities a LEFT JOIN users u ON u.id=a.created_by WHERE a.company_id=$1 ORDER BY a.created_at DESC LIMIT 10`, [params.id]),
  ]);

  return (
    <div>
      <PageHeader
        title={company.name}
        subtitle={[company.company_number && `Company No. ${company.company_number}`, company.industry, company.website].filter(Boolean).join(" · ")}
        actions={<Badge tone={company.stage === "active" ? "green" : "blue"}>{company.stage}</Badge>}
      />

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          {/* Officers */}
          <Card pad={false}>
            <div className="p-5"><CardTitle>Directors & secretary ({officers.length})</CardTitle></div>
            {officers.length === 0 ? <p className="px-5 pb-3 text-sm text-slate-400">No officers recorded.</p> : (
              <div className="overflow-x-auto">
                <table className="min-w-full divide-y divide-slate-200">
                  <thead><tr><th className="th">Name</th><th className="th">Role</th><th className="th">Appointed</th><th className="th">Status</th></tr></thead>
                  <tbody className="divide-y divide-slate-100">
                    {officers.map((o) => (
                      <tr key={o.id}>
                        <td className="td">
                          <p className="font-medium">{o.full_name}</p>
                          <p className="text-xs text-slate-400">{[o.nationality, o.occupation].filter(Boolean).join(" · ") || "—"}</p>
                        </td>
                        <td className="td"><Badge tone={o.role === "director" ? "indigo" : "violet"}>{o.role}</Badge></td>
                        <td className="td text-xs">{o.appointed_on ? fmtDate(o.appointed_on) : "—"}</td>
                        <td className="td">{o.resigned_on ? <Badge tone="red">resigned {fmtDate(o.resigned_on)}</Badge> : <Badge tone="green">active</Badge>}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <form action={addOfficerAction} className="grid gap-2 border-t border-slate-100 p-5 sm:grid-cols-6">
              <input type="hidden" name="company_id" value={params.id} />
              <input name="full_name" className="input sm:col-span-2" placeholder="Full name" required />
              <select name="role" className="input"><option value="director">Director</option><option value="secretary">Secretary</option><option value="other">Other</option></select>
              <input name="appointed_on" type="date" className="input" title="Appointed on" />
              <input name="nationality" className="input" placeholder="Nationality" />
              <button className="btn-secondary">Add</button>
            </form>
          </Card>

          {/* Accounting periods */}
          <Card pad={false}>
            <div className="p-5"><CardTitle>Accounting periods ({periods.length})</CardTitle></div>
            {periods.length === 0 ? <p className="px-5 pb-3 text-sm text-slate-400">Track the client company&apos;s accounting periods here.</p> : (
              <div className="overflow-x-auto">
                <table className="min-w-full divide-y divide-slate-200">
                  <thead><tr><th className="th">Period</th><th className="th">From</th><th className="th">To</th><th className="th">Status</th><th className="th" /></tr></thead>
                  <tbody className="divide-y divide-slate-100">
                    {periods.map((p) => (
                      <tr key={p.id}>
                        <td className="td font-medium">{p.label}</td>
                        <td className="td text-xs">{fmtDate(p.starts_on)}</td>
                        <td className="td text-xs">{fmtDate(p.ends_on)}</td>
                        <td className="td"><Badge tone={p.status === "open" ? "blue" : "green"}>{p.status}</Badge></td>
                        <td className="td text-right">
                          {p.status === "open" && (
                            <form action={setCompanyPeriodStatusAction.bind(null, params.id, p.id, "filed")}>
                              <button className="text-xs font-semibold text-indigo-600 hover:underline">Mark filed</button>
                            </form>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <form action={addCompanyPeriodAction} className="grid gap-2 border-t border-slate-100 p-5 sm:grid-cols-5">
              <input type="hidden" name="company_id" value={params.id} />
              <input name="label" className="input" placeholder="Year ended 2026" required />
              <input name="starts_on" type="date" className="input" required />
              <input name="ends_on" type="date" className="input" required />
              <button className="btn-secondary">Add period</button>
            </form>
          </Card>

          {/* Deals */}
          <Card pad={false}>
            <div className="p-5"><CardTitle>Deals</CardTitle></div>
            {deals.length === 0 ? <p className="px-5 pb-5 text-sm text-slate-400">No deals linked to this company.</p> : (
              <ul className="divide-y divide-slate-100 pb-2">
                {deals.map((d) => (
                  <li key={d.id} className="flex items-center justify-between px-5 py-3">
                    <div><p className="font-medium">{d.title}</p><p className="text-xs text-slate-400">{d.stage}</p></div>
                    <span className="font-bold">{gbp(d.value)}</span>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>

        <div className="space-y-6">
          <Card>
            <CardTitle>Company profile</CardTitle>
            <form action={saveCrmCompanyAction} className="space-y-3">
              <input type="hidden" name="id" value={params.id} />
              <div><label className="label">Name</label><input name="name" className="input" defaultValue={company.name} required /></div>
              <div><label className="label">Website</label><input name="website" className="input" defaultValue={company.website ?? ""} /></div>
              <div><label className="label">Industry</label><input name="industry" className="input" defaultValue={company.industry ?? ""} /></div>
              <div>
                <label className="label">Stage</label>
                <select name="stage" className="input" defaultValue={company.stage}>
                  <option value="lead">Lead</option><option value="active">Active</option><option value="dormant">Dormant</option><option value="exited">Exited</option>
                </select>
              </div>
              <div>
                <label className="label">Accounting reference month</label>
                <select name="accounting_reference_month" className="input" defaultValue={company.accounting_reference_month ?? ""}>
                  <option value="">—</option>
                  {MONTHS.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}
                </select>
              </div>
              <div><label className="label">Next accounts due</label><input name="next_accounts_due" type="date" className="input" defaultValue={company.next_accounts_due ? String(company.next_accounts_due).slice(0, 10) : ""} /></div>
              <label className="flex items-center gap-2 text-sm text-slate-600">
                <input name="vat_registered" type="checkbox" defaultChecked={!!company.vat_registered} className="accent-indigo-600" /> VAT registered
              </label>
              <button className="btn-primary w-full">Save profile</button>
            </form>
          </Card>

          <Card>
            <CardTitle>People ({people.length})</CardTitle>
            {people.length === 0 ? <p className="text-sm text-slate-400">Add people on the CRM contacts page.</p> : (
              <ul className="space-y-2">
                {people.map((p) => (
                  <li key={p.id} className="rounded-xl bg-slate-50 px-3 py-2">
                    <p className="text-sm font-semibold">{p.first_name} {p.last_name}</p>
                    <p className="text-xs text-slate-400">{[p.job_title, p.email].filter(Boolean).join(" · ")}</p>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          <Card pad={false}>
            <div className="p-5"><CardTitle>Activity</CardTitle></div>
            <form action={addActivityAction} className="space-y-2 px-5">
              <input type="hidden" name="company_id" value={params.id} />
              <input name="subject" className="input" placeholder="e.g. Year-end review call" required />
              <select name="kind" className="input"><option value="note">Note</option><option value="call">Call</option><option value="email">Email</option><option value="meeting">Meeting</option></select>
              <button className="btn-secondary w-full">Log activity</button>
            </form>
            <ul className="space-y-2 p-5">
              {activities.map((a) => (
                <li key={a.id} className="rounded-xl bg-slate-50 px-3 py-2 text-sm">
                  <p className="font-medium">{a.subject}</p>
                  <p className="text-xs text-slate-400">{a.kind} · {a.by_name ?? "Leap"} · {fmtDate(a.created_at)}</p>
                </li>
              ))}
            </ul>
          </Card>
        </div>
      </div>
    </div>
  );
}
