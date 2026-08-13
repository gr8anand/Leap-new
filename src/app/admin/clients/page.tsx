import Link from "next/link";
import { requirePractice } from "@/lib/access";
import { listClients } from "@/lib/client-context";
import { PageHeader, Badge, Table, EmptyState, LinkButton } from "@/components/ui";
import { setActiveClientFormAction } from "@/actions/session";

export const dynamic = "force-dynamic";
export const metadata = { title: "Clients" };

export default async function ClientsPage() {
  const user = await requirePractice();
  const clients = await listClients(user.role === "account_manager" ? { forUserId: user.id } : undefined);

  return (
    <div>
      <PageHeader
        title="Clients"
        subtitle="Every client company onboarded onto the Leap portal."
        actions={user.role === "leap_admin" ? <LinkButton href="/admin/clients/new">+ New client</LinkButton> : undefined}
      />
      {clients.length === 0 ? (
        <EmptyState title="No clients yet" hint="Create a client company, map an account manager and invite their first user." action={<LinkButton href="/admin/clients/new">Create client</LinkButton>} />
      ) : (
        <Table>
          <thead>
            <tr>
              <th className="th">Client</th><th className="th">Status</th><th className="th">Account managers</th>
              <th className="th">Modules</th><th className="th">Users</th><th className="th">VAT no.</th><th className="th" />
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {clients.map((cl) => (
              <tr key={cl.id} className="hover:bg-slate-50">
                <td className="td">
                  <Link href={`/admin/clients/${cl.id}`} className="font-semibold text-slate-900 hover:text-indigo-600">{cl.name}</Link>
                  <p className="text-xs text-slate-400">{[cl.company_number && `Co. ${cl.company_number}`, cl.city].filter(Boolean).join(" · ") || "—"}</p>
                </td>
                <td className="td"><Badge tone={cl.status === "active" ? "green" : "amber"}>{cl.status}</Badge></td>
                <td className="td text-xs">{cl.managers ?? <span className="text-amber-600">Unassigned</span>}</td>
                <td className="td">
                  <div className="flex flex-wrap gap-1">
                    {(cl.modules ?? "").split(",").filter(Boolean).map((mod) => (
                      <Badge key={mod} tone={mod.trim() === "crm" ? "violet" : mod.trim() === "outsourcing" ? "blue" : "indigo"}>{mod.trim()}</Badge>
                    ))}
                  </div>
                </td>
                <td className="td">{cl.user_count}</td>
                <td className="td text-xs">{cl.vat_number ?? "—"}</td>
                <td className="td text-right">
                  <form action={setActiveClientFormAction}>
                    <input type="hidden" name="client_id" value={cl.id} />
                    <button className="btn-secondary text-xs">Open workspace</button>
                  </form>
                </td>
              </tr>
            ))}
          </tbody>
        </Table>
      )}
    </div>
  );
}
