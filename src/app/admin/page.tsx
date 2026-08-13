import Link from "next/link";
import { requirePractice } from "@/lib/access";
import { isPractice } from "@/lib/auth";
import { sql } from "@/lib/db";
import { listClients } from "@/lib/client-context";
import { PageHeader, Card, CardTitle, Stat, Badge, Table, EmptyState, LinkButton } from "@/components/ui";
import { fmtDate } from "@/lib/format";
import { setActiveClientFormAction } from "@/actions/session";

export const dynamic = "force-dynamic";

export default async function AdminDashboard() {
  const user = await requirePractice();
  const scoped = user.role === "account_manager" ? { forUserId: user.id } : undefined;

  const [clients, counts, deadlines] = await Promise.all([
    listClients(scoped),
    sql(
      `SELECT
        (SELECT count(*) FROM users WHERE role='client_user' AND is_active)::int AS client_users,
        (SELECT count(*) FROM vat_returns WHERE status='draft')::int AS vat_drafts,
        (SELECT count(*) FROM ct600_filings WHERE status='draft')::int AS ct_drafts,
        (SELECT count(*) FROM sa_filings WHERE status='draft')::int AS sa_drafts,
        (SELECT count(*) FROM vat_returns WHERE status='filed')::int AS vat_filed,
        (SELECT count(*) FROM ct600_filings WHERE status='filed')::int AS ct_filed`
    ),
    sql(
      `SELECT c.name AS client, vr.due_by, 'VAT return' AS kind
         FROM vat_returns vr JOIN clients c ON c.id = vr.client_id
        WHERE vr.status IN ('draft','approved') AND vr.due_by >= now()::date - 7
        ORDER BY vr.due_by LIMIT 6`
    ),
  ]);
  const c = counts[0];

  return (
    <div>
      <PageHeader
        title={`Good day, ${user.full_name.split(" ")[0]}`}
        subtitle={user.role === "account_manager" ? "Your assigned clients at a glance." : "Practice-wide overview."}
        actions={<LinkButton href="/admin/clients/new">+ New client</LinkButton>}
      />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Stat label="Active clients" value={String(clients.length)} sub="on the portal" />
        <Stat label="Client users" value={String(c.client_users)} sub="active logins" />
        <Stat label="Draft filings" value={String(Number(c.vat_drafts) + Number(c.ct_drafts) + Number(c.sa_drafts))} sub={`${c.vat_drafts} VAT · ${c.ct_drafts} CT600 · ${c.sa_drafts} SA`} tone="accent" />
        <Stat label="Filed with HMRC" value={String(Number(c.vat_filed) + Number(c.ct_filed))} sub="VAT + CT600" tone="good" />
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-3">
        <div className="lg:col-span-2">
          <Card pad={false}>
            <div className="p-5"><CardTitle>Your clients</CardTitle></div>
            {clients.length === 0 ? (
              <div className="p-5 pt-0"><EmptyState title="No clients yet" hint="Create your first client to get started." action={<LinkButton href="/admin/clients/new">Create client</LinkButton>} /></div>
            ) : (
              <div className="overflow-x-auto">
                <table className="min-w-full divide-y divide-slate-200">
                  <thead><tr><th className="th">Client</th><th className="th">Account managers</th><th className="th">Modules</th><th className="th">Users</th><th className="th" /></tr></thead>
                  <tbody className="divide-y divide-slate-100">
                    {clients.slice(0, 8).map((cl) => (
                      <tr key={cl.id} className="hover:bg-slate-50">
                        <td className="td">
                          <Link href={`/admin/clients/${cl.id}`} className="font-semibold text-slate-900 hover:text-indigo-600">{cl.name}</Link>
                          <p className="text-xs text-slate-400">{cl.company_number ? `No. ${cl.company_number}` : "—"}</p>
                        </td>
                        <td className="td text-xs">{cl.managers ?? <span className="text-amber-600">Unassigned</span>}</td>
                        <td className="td">
                          <div className="flex flex-wrap gap-1">
                            {(cl.modules ?? "").split(",").filter(Boolean).map((mod) => (
                              <Badge key={mod} tone={mod.trim() === "crm" ? "violet" : mod.trim() === "outsourcing" ? "blue" : "indigo"}>{mod.trim()}</Badge>
                            ))}
                          </div>
                        </td>
                        <td className="td">{cl.user_count}</td>
                        <td className="td text-right">
                          <form action={setActiveClientFormAction}>
                            <input type="hidden" name="client_id" value={cl.id} />
                            <button className="btn-secondary text-xs">Open workspace</button>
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

        <Card>
          <CardTitle action={<Link href="/admin/filings" className="text-xs font-semibold text-indigo-600 hover:underline">View all</Link>}>
            Upcoming deadlines
          </CardTitle>
          {deadlines.length === 0 ? (
            <p className="text-sm text-slate-400">No filing deadlines in the next window.</p>
          ) : (
            <ul className="space-y-3">
              {deadlines.map((d, i) => (
                <li key={i} className="flex items-center justify-between rounded-xl bg-slate-50 px-3 py-2.5">
                  <div>
                    <p className="text-sm font-semibold text-slate-800">{d.kind}</p>
                    <p className="text-xs text-slate-500">{d.client}</p>
                  </div>
                  <Badge tone="amber">due {fmtDate(d.due_by)}</Badge>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </div>
  );
}
