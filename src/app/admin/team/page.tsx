import { requirePractice } from "@/lib/access";
import { sql } from "@/lib/db";
import { createLeapUserAction, setUserActiveAction } from "@/actions/admin";
import { PageHeader, Card, CardTitle, Badge, Table, Field } from "@/components/ui";
import { fmtDate } from "@/lib/format";
import { roleLabel } from "@/lib/core";

export const dynamic = "force-dynamic";
export const metadata = { title: "Team & Users" };

export default async function TeamPage() {
  const me = await requirePractice();
  const [leapUsers, clientUsers] = await Promise.all([
    sql(`SELECT id, full_name, email, role, job_title, is_active, last_login_at FROM users WHERE role IN ('leap_admin','account_manager') ORDER BY role, full_name`),
    sql(
      `SELECT u.id, u.full_name, u.email, u.is_active, u.last_login_at, c.name AS client_name
         FROM users u JOIN clients c ON c.id = u.client_id
        ORDER BY c.name, u.full_name`
    ),
  ]);
  const isAdmin = me.role === "leap_admin";

  return (
    <div>
      <PageHeader title="Team & Users" subtitle="Leap practice staff and every client login on the portal." />
      <div className="grid gap-6 lg:grid-cols-2">
        <Card pad={false}>
          <div className="p-5"><CardTitle>Leap staff</CardTitle></div>
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200">
              <thead><tr><th className="th">Name</th><th className="th">Role</th><th className="th">Status</th><th className="th">Last login</th>{isAdmin && <th className="th" />}</tr></thead>
              <tbody className="divide-y divide-slate-100">
                {leapUsers.map((u) => (
                  <tr key={u.id}>
                    <td className="td">
                      <p className="font-medium">{u.full_name}</p>
                      <p className="text-xs text-slate-400">{u.email}</p>
                    </td>
                    <td className="td"><Badge tone={u.role === "leap_admin" ? "indigo" : "blue"}>{roleLabel(u.role)}</Badge></td>
                    <td className="td"><Badge tone={u.is_active ? "green" : "red"}>{u.is_active ? "active" : "disabled"}</Badge></td>
                    <td className="td text-xs">{u.last_login_at ? fmtDate(u.last_login_at) : "never"}</td>
                    {isAdmin && (
                      <td className="td text-right">
                        {u.id !== me.id && (
                          <form action={setUserActiveAction.bind(null, u.id, !u.is_active)}>
                            <button className="text-xs font-semibold text-slate-500 hover:text-slate-800">{u.is_active ? "Deactivate" : "Activate"}</button>
                          </form>
                        )}
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {isAdmin && (
            <form action={createLeapUserAction} className="border-t border-slate-100 p-5">
              <p className="mb-3 text-xs font-semibold uppercase tracking-wide text-slate-500">Add practice staff</p>
              <div className="grid gap-3 sm:grid-cols-2">
                <input name="full_name" className="input" placeholder="Full name" required />
                <input name="email" type="email" className="input" placeholder="email@leap.co.uk" required />
                <input name="job_title" className="input" placeholder="Job title" />
                <select name="role" className="input" defaultValue="account_manager">
                  <option value="account_manager">Account Manager</option>
                  <option value="leap_admin">Leap Admin</option>
                </select>
              </div>
              <div className="mt-3 flex justify-end"><button className="btn-primary">Add to team</button></div>
            </form>
          )}
        </Card>

        <Card pad={false}>
          <div className="p-5"><CardTitle>Client logins ({clientUsers.length})</CardTitle></div>
          {clientUsers.length === 0 ? (
            <p className="px-5 pb-5 text-sm text-slate-400">Client users appear here once clients are onboarded.</p>
          ) : (
            <div className="max-h-[540px] overflow-auto">
              <table className="min-w-full divide-y divide-slate-200">
                <thead className="sticky top-0 bg-white"><tr><th className="th">User</th><th className="th">Client</th><th className="th">Status</th></tr></thead>
                <tbody className="divide-y divide-slate-100">
                  {clientUsers.map((u) => (
                    <tr key={u.id}>
                      <td className="td">
                        <p className="font-medium">{u.full_name}</p>
                        <p className="text-xs text-slate-400">{u.email}</p>
                      </td>
                      <td className="td text-xs">{u.client_name}</td>
                      <td className="td"><Badge tone={u.is_active ? "green" : "red"}>{u.is_active ? "active" : "disabled"}</Badge></td>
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
