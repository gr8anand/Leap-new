import Link from "next/link";
import { redirect } from "next/navigation";
import { requireClientScope } from "@/lib/access";
import { sql } from "@/lib/db";
import { saveCrmCompanyAction } from "@/actions/crm";
import { PageHeader, Card, CardTitle, Badge, Table, EmptyState, Field } from "@/components/ui";
import { fmtDateShort } from "@/lib/format";

export const dynamic = "force-dynamic";
export const metadata = { title: "CRM Companies" };

const MONTHS = ["January","February","March","April","May","June","July","August","September","October","November","December"];

export default async function CrmCompaniesPage() {
  const scope = await requireClientScope();
  const enabled = await sql(`SELECT enabled FROM client_modules WHERE client_id=$1 AND module='crm'`, [scope.clientId]);
  if (!enabled[0]?.enabled) redirect("/portal");
  const clientId = scope.clientId;

  const companies = await sql(
    `SELECT cc.*,
            (SELECT count(*) FROM crm_officers o WHERE o.company_id=cc.id AND o.resigned_on IS NULL)::int AS officers,
            (SELECT count(*) FROM crm_contacts p WHERE p.company_id=cc.id)::int AS people,
            (SELECT count(*) FROM crm_deals d WHERE d.company_id=cc.id AND d.stage NOT IN ('won','lost'))::int AS open_deals
       FROM crm_companies cc WHERE cc.client_id=$1 ORDER BY cc.name`,
    [clientId]
  );

  return (
    <div>
      <PageHeader title="Companies" subtitle="Track accounting periods, directors, secretary and metadata for every customer." />

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="lg:col-span-2">
          {companies.length === 0 ? (
            <EmptyState title="No companies yet" hint="Add your customers as companies to track their filings and officers." />
          ) : (
            <Table>
              <thead><tr><th className="th">Company</th><th className="th">Stage</th><th className="th">Officers</th><th className="th">Accounts due</th><th className="th">Deals</th></tr></thead>
              <tbody className="divide-y divide-slate-100">
                {companies.map((c) => (
                  <tr key={c.id} className="hover:bg-slate-50">
                    <td className="td">
                      <Link href={`/portal/crm/companies/${c.id}`} className="font-semibold text-indigo-600 hover:underline">{c.name}</Link>
                      <p className="text-xs text-slate-400">{[c.company_number && `No. ${c.company_number}`, c.industry].filter(Boolean).join(" · ") || "—"}</p>
                    </td>
                    <td className="td"><Badge tone={c.stage === "active" ? "green" : c.stage === "lead" ? "blue" : "slate"}>{c.stage}</Badge></td>
                    <td className="td">{c.officers}</td>
                    <td className="td text-xs">{c.next_accounts_due ? fmtDateShort(c.next_accounts_due) : "—"}</td>
                    <td className="td">{c.open_deals}</td>
                  </tr>
                ))}
              </tbody>
            </Table>
          )}
        </div>

        <Card>
          <CardTitle>Add company</CardTitle>
          <form action={saveCrmCompanyAction} className="space-y-3">
            <div><label className="label">Company name *</label><input name="name" className="input" required /></div>
            <div className="grid grid-cols-2 gap-2">
              <div><label className="label">Company no.</label><input name="company_number" className="input" /></div>
              <div><label className="label">Website</label><input name="website" className="input" placeholder="https://" /></div>
            </div>
            <div><label className="label">Industry</label><input name="industry" className="input" /></div>
            <div>
              <label className="label">Stage</label>
              <select name="stage" className="input" defaultValue="lead">
                <option value="lead">Lead</option><option value="active">Active</option><option value="dormant">Dormant</option><option value="exited">Exited</option>
              </select>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="label">Accounting ref. month</label>
                <select name="accounting_reference_month" className="input" defaultValue="">
                  <option value="">—</option>
                  {MONTHS.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}
                </select>
              </div>
              <div><label className="label">Accounts due</label><input name="next_accounts_due" type="date" className="input" /></div>
            </div>
            <label className="flex items-center gap-2 text-sm text-slate-600">
              <input name="vat_registered" type="checkbox" className="accent-indigo-600" /> VAT registered
            </label>
            <button className="btn-primary w-full">Add company</button>
          </form>
        </Card>
      </div>
    </div>
  );
}
