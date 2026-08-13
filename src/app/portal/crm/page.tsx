import Link from "next/link";
import { redirect } from "next/navigation";
import { requireClientScope } from "@/lib/access";
import { sql } from "@/lib/db";
import { addActivityAction } from "@/actions/crm";
import { PageHeader, Card, CardTitle, Stat, Badge, Field } from "@/components/ui";
import { gbp, fmtDateShort, initials } from "@/lib/format";

export const dynamic = "force-dynamic";
export const metadata = { title: "CRM" };

export default async function CrmPage() {
  const scope = await requireClientScope();
  const enabled = await sql(`SELECT enabled FROM client_modules WHERE client_id=$1 AND module='crm'`, [scope.clientId]);
  if (!enabled[0]?.enabled) redirect("/portal");
  const clientId = scope.clientId;

  const [kpis, companies, deals, activities, contacts] = await Promise.all([
    sql(
      `SELECT
        (SELECT count(*) FROM crm_companies WHERE client_id=$1)::int AS companies,
        (SELECT count(*) FROM crm_contacts WHERE client_id=$1)::int AS contacts,
        (SELECT COALESCE(SUM(value),0)::float8 FROM crm_deals WHERE client_id=$1 AND stage NOT IN ('won','lost')) AS open_value,
        (SELECT COALESCE(SUM(value),0)::float8 FROM crm_deals WHERE client_id=$1 AND stage='won' AND created_at >= date_trunc('quarter', now())) AS won_q`,
      [clientId]
    ),
    sql(
      `SELECT cc.*,
              (SELECT count(*) FROM crm_officers o WHERE o.company_id = cc.id AND o.resigned_on IS NULL)::int AS officers,
              (SELECT count(*) FROM crm_company_periods p WHERE p.company_id = cc.id)::int AS periods
         FROM crm_companies cc WHERE cc.client_id=$1 ORDER BY cc.created_at DESC LIMIT 6`,
      [clientId]
    ),
    sql(
      `SELECT d.*, cc.name AS company_name FROM crm_deals d LEFT JOIN crm_companies cc ON cc.id=d.company_id
        WHERE d.client_id=$1 AND d.stage NOT IN ('won','lost') ORDER BY d.value DESC LIMIT 6`,
      [clientId]
    ),
    sql(
      `SELECT a.*, cc.name AS company_name, u.full_name AS by_name
         FROM crm_activities a
         LEFT JOIN crm_companies cc ON cc.id = a.company_id
         LEFT JOIN users u ON u.id = a.created_by
        WHERE a.client_id=$1 ORDER BY a.created_at DESC LIMIT 8`,
      [clientId]
    ),
    sql(`SELECT id FROM crm_contacts WHERE client_id=$1 LIMIT 1`, [clientId]),
  ]);

  return (
    <div>
      <PageHeader
        title="CRM"
        subtitle="Relationships, pipeline and company compliance data — linked to your accounting."
        actions={
          <>
            <Link href="/portal/crm/pipeline" className="btn-secondary">Pipeline</Link>
            <Link href="/portal/crm/companies" className="btn-primary">Companies</Link>
          </>
        }
      />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Stat label="Open pipeline" value={gbp(kpis[0].open_value)} sub="active deals" tone="accent" />
        <Stat label="Won this quarter" value={gbp(kpis[0].won_q)} tone="good" />
        <Stat label="Companies" value={String(kpis[0].companies)} sub="with officers & periods" />
        <Stat label="Contacts" value={String(kpis[0].contacts)} sub="linked people" />
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <Card pad={false}>
            <div className="p-5"><CardTitle action={<Link href="/portal/crm/companies" className="text-xs font-semibold text-indigo-600 hover:underline">All companies</Link>}>Latest companies</CardTitle></div>
            {companies.length === 0 ? (
              <p className="px-5 pb-5 text-sm text-slate-400">Track your customers as companies — including their accounting periods, directors and secretaries.</p>
            ) : (
              <div className="divide-y divide-slate-100 pb-2">
                {companies.map((c) => (
                  <Link key={c.id} href={`/portal/crm/companies/${c.id}`} className="flex items-center justify-between px-5 py-3 hover:bg-slate-50">
                    <div>
                      <p className="font-semibold text-slate-900">{c.name}</p>
                      <p className="text-xs text-slate-400">
                        {[c.industry, c.company_number && `No. ${c.company_number}`, `${c.officers} officers`, `${c.periods} periods`].filter(Boolean).join(" · ")}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      {c.next_accounts_due && <Badge tone="amber">accounts due {fmtDateShort(c.next_accounts_due)}</Badge>}
                      <Badge tone={c.stage === "active" ? "green" : c.stage === "lead" ? "blue" : "slate"}>{c.stage}</Badge>
                    </div>
                  </Link>
                ))}
              </div>
            )}
          </Card>

          <Card pad={false}>
            <div className="p-5"><CardTitle action={<Link href="/portal/crm/pipeline" className="text-xs font-semibold text-indigo-600 hover:underline">Open pipeline</Link>}>Top open deals</CardTitle></div>
            {deals.length === 0 ? <p className="px-5 pb-5 text-sm text-slate-400">No open deals — add one on the pipeline board.</p> : (
              <div className="divide-y divide-slate-100 pb-2">
                {deals.map((d) => (
                  <div key={d.id} className="flex items-center justify-between px-5 py-3">
                    <div>
                      <p className="font-semibold text-slate-900">{d.title}</p>
                      <p className="text-xs text-slate-400">{d.company_name ?? "—"}</p>
                    </div>
                    <div className="flex items-center gap-3">
                      <Badge tone="indigo">{d.stage}</Badge>
                      <span className="font-bold">{gbp(d.value)}</span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Card>
        </div>

        <div className="space-y-6">
          <Card>
            <CardTitle>Log activity</CardTitle>
            <form action={addActivityAction} className="space-y-3">
              <div>
                <label className="label">Type</label>
                <select name="kind" className="input">
                  <option value="note">Note</option><option value="call">Call</option><option value="email">Email</option><option value="meeting">Meeting</option><option value="task">Task</option>
                </select>
              </div>
              <div><label className="label">Subject *</label><input name="subject" className="input" required /></div>
              <div><label className="label">Details</label><textarea name="body" rows={2} className="input" /></div>
              <div><label className="label">Due (tasks)</label><input name="due_on" type="date" className="input" /></div>
              <button className="btn-primary w-full">Log</button>
            </form>
          </Card>

          <Card pad={false}>
            <div className="p-5"><CardTitle>Recent activity</CardTitle></div>
            {activities.length === 0 ? <p className="px-5 pb-5 text-sm text-slate-400">Calls, notes and meetings appear here.</p> : (
              <ul className="space-y-3 px-5 pb-5">
                {activities.map((a) => (
                  <li key={a.id} className="flex gap-3">
                    <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-indigo-50 text-[10px] font-bold text-indigo-600">
                      {initials(a.by_name ?? "L")}
                    </span>
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-slate-800">{a.subject}</p>
                      <p className="text-xs text-slate-400">
                        <Badge tone="slate">{a.kind}</Badge> {a.company_name ? `· ${a.company_name}` : ""} · {fmtDateShort(a.created_at)}
                      </p>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      </div>
    </div>
  );
}
