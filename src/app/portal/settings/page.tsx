import { requireClientScope } from "@/lib/access";
import { sql } from "@/lib/db";
import { getPortalClient } from "@/lib/client-context";
import { createClientUserAction } from "@/actions/admin";
import { PageHeader, Card, CardTitle, Badge, Table, Field } from "@/components/ui";
import { fmtDate } from "@/lib/format";

export const dynamic = "force-dynamic";
export const metadata = { title: "Settings" };

export default async function SettingsPage() {
  const scope = await requireClientScope();
  const client = await getPortalClient(scope.clientId);
  if (!client) return null;

  const users = await sql(
    `SELECT id, full_name, email, job_title, is_active, last_login_at FROM users WHERE client_id=$1 ORDER BY created_at`,
    [scope.clientId]
  );

  return (
    <div>
      <PageHeader title="Settings" subtitle="Company profile, portal users and enabled modules." />

      <div className="grid gap-6 lg:grid-cols-3">
        <Card>
          <CardTitle>Company profile</CardTitle>
          <dl className="space-y-2.5 text-sm">
            <Row k="Company name" v={client.name} />
            <Row k="Company number" v={client.company_number ?? "—"} />
            <Row k="CT UTR" v={client.utr ?? "—"} />
            <Row k="VAT number" v={client.vat_number ?? "—"} />
            <Row k="Email" v={client.email ?? "—"} />
            <Row k="Phone" v={client.phone ?? "—"} />
            <Row k="Address" v={[client.address_line_1, client.city, client.postcode].filter(Boolean).join(", ") || "—"} />
          </dl>
          <p className="mt-4 rounded-lg bg-slate-50 p-3 text-xs text-slate-500">
            Company details are managed with your Leap account manager. Ask them to update anything that&apos;s wrong.
          </p>
        </Card>

        <Card pad={false}>
          <div className="p-5"><CardTitle>Portal users ({users.length})</CardTitle></div>
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200">
              <thead><tr><th className="th">Name</th><th className="th">Status</th><th className="th">Last login</th></tr></thead>
              <tbody className="divide-y divide-slate-100">
                {users.map((u) => (
                  <tr key={u.id}>
                    <td className="td">
                      <p className="font-medium">{u.full_name}</p>
                      <p className="text-xs text-slate-400">{u.email}</p>
                    </td>
                    <td className="td"><Badge tone={u.is_active ? "green" : "red"}>{u.is_active ? "active" : "disabled"}</Badge></td>
                    <td className="td text-xs">{u.last_login_at ? fmtDate(u.last_login_at) : "never"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <form action={createClientUserAction.bind(null, scope.clientId)} className="grid gap-2 border-t border-slate-100 p-5 sm:grid-cols-2">
            <input name="full_name" className="input" placeholder="Full name" required />
            <input name="email" type="email" className="input" placeholder="email@company.co.uk" required />
            <input name="job_title" className="input" placeholder="Job title" />
            <button className="btn-primary">Invite user</button>
          </form>
        </Card>

        <div className="space-y-6">
          <Card>
            <CardTitle>Your Leap team</CardTitle>
            <ul className="space-y-2">
              {client.accountManagers.map((m) => (
                <li key={m.id} className="rounded-xl bg-slate-50 px-3 py-2.5">
                  <p className="text-sm font-semibold">{m.full_name} {m.is_primary && <Badge tone="indigo">primary</Badge>}</p>
                  <p className="text-xs text-slate-400">{m.email}</p>
                </li>
              ))}
            </ul>
          </Card>
          <Card>
            <CardTitle>Modules</CardTitle>
            <ul className="space-y-2 text-sm">
              {["accounting", "crm", "outsourcing"].map((mod) => (
                <li key={mod} className="flex items-center justify-between">
                  <span className="capitalize">{mod}</span>
                  <Badge tone={client.modules[mod] ? "green" : "slate"}>{client.modules[mod] ? "enabled" : "off"}</Badge>
                </li>
              ))}
            </ul>
            <p className="mt-3 text-xs text-slate-400">Modules are enabled by Leap Admins as your engagement grows.</p>
          </Card>
        </div>
      </div>
    </div>
  );
}

function Row({ k, v }: { k: string; v: string }) {
  return (
    <div className="flex justify-between gap-3">
      <dt className="text-slate-500">{k}</dt>
      <dd className="text-right font-medium text-slate-800">{v}</dd>
    </div>
  );
}
