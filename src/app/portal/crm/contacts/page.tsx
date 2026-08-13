import { redirect } from "next/navigation";
import { requireClientScope } from "@/lib/access";
import { sql } from "@/lib/db";
import { saveCrmContactAction } from "@/actions/crm";
import { PageHeader, Card, CardTitle, Badge, Table, EmptyState } from "@/components/ui";

export const dynamic = "force-dynamic";
export const metadata = { title: "CRM Contacts" };

export default async function CrmContactsPage() {
  const scope = await requireClientScope();
  const enabled = await sql(`SELECT enabled FROM client_modules WHERE client_id=$1 AND module='crm'`, [scope.clientId]);
  if (!enabled[0]?.enabled) redirect("/portal");
  const clientId = scope.clientId;

  const [people, companies, accountingContacts] = await Promise.all([
    sql(
      `SELECT p.*, cc.name AS company_name FROM crm_contacts p LEFT JOIN crm_companies cc ON cc.id=p.company_id
        WHERE p.client_id=$1 ORDER BY p.first_name`,
      [clientId]
    ),
    sql(`SELECT id, name FROM crm_companies WHERE client_id=$1 ORDER BY name`, [clientId]),
    sql(`SELECT id, name FROM contacts WHERE client_id=$1 AND is_active ORDER BY name`, [clientId]),
  ]);

  return (
    <div>
      <PageHeader title="CRM contacts" subtitle="People at your customer companies — optionally linked to accounting contacts." />

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="lg:col-span-2">
          {people.length === 0 ? (
            <EmptyState title="No CRM contacts yet" hint="Add directors, finance leads and decision-makers." />
          ) : (
            <Table>
              <thead><tr><th className="th">Name</th><th className="th">Company</th><th className="th">Email / phone</th><th className="th">Linked</th></tr></thead>
              <tbody className="divide-y divide-slate-100">
                {people.map((p) => (
                  <tr key={p.id} className="hover:bg-slate-50">
                    <td className="td">
                      <p className="font-semibold">{p.first_name} {p.last_name}</p>
                      <p className="text-xs text-slate-400">{p.job_title ?? "—"}</p>
                    </td>
                    <td className="td">{p.company_name ?? "—"}</td>
                    <td className="td text-xs">{[p.email, p.phone].filter(Boolean).join(" · ") || "—"}</td>
                    <td className="td">{p.linked_contact_id ? <Badge tone="green">accounting linked</Badge> : <span className="text-xs text-slate-300">—</span>}</td>
                  </tr>
                ))}
              </tbody>
            </Table>
          )}
        </div>

        <Card>
          <CardTitle>Add person</CardTitle>
          <form action={saveCrmContactAction} className="space-y-3">
            <div className="grid grid-cols-2 gap-2">
              <div><label className="label">First name *</label><input name="first_name" className="input" required /></div>
              <div><label className="label">Last name</label><input name="last_name" className="input" /></div>
            </div>
            <div><label className="label">Job title</label><input name="job_title" className="input" /></div>
            <div><label className="label">Email</label><input name="email" type="email" className="input" /></div>
            <div><label className="label">Phone</label><input name="phone" className="input" /></div>
            <div>
              <label className="label">Company</label>
              <select name="company_id" className="input" defaultValue="">
                <option value="">—</option>
                {companies.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </div>
            <div>
              <label className="label">Link to accounting contact</label>
              <select name="linked_contact_id" className="input" defaultValue="">
                <option value="">—</option>
                {accountingContacts.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </div>
            <button className="btn-primary w-full">Add person</button>
          </form>
        </Card>
      </div>
    </div>
  );
}
