import Link from "next/link";
import { notFound } from "next/navigation";
import { requirePractice } from "@/lib/access";
import { sql } from "@/lib/db";
import { getPortalClient } from "@/lib/client-context";
import {
  toggleModuleAction, assignManagerAction, unassignManagerAction,
  createClientUserAction, updateClientAction, setUserActiveAction,
} from "@/actions/admin";
import { setActiveClientAction } from "@/actions/session";
import { PageHeader, Card, CardTitle, Badge, Field } from "@/components/ui";
import { fmtDate, gbp } from "@/lib/format";

export const dynamic = "force-dynamic";
export const metadata = { title: "Client" };

const MONTHS = ["January","February","March","April","May","June","July","August","September","October","November","December"];

export default async function ClientDetailPage({ params }: { params: { id: string } }) {
  const me = await requirePractice();
  if (me.role === "account_manager") {
    const ok = await sql(`SELECT 1 FROM client_account_managers WHERE client_id=$1 AND user_id=$2`, [params.id, me.id]);
    if (!ok.length) notFound();
  }
  const client = await getPortalClient(params.id);
  if (!client) notFound();

  const [users, allManagers, filings, periods, vatStats] = await Promise.all([
    sql(`SELECT id, full_name, email, job_title, is_active, last_login_at FROM users WHERE client_id=$1 ORDER BY created_at`, [params.id]),
    sql(`SELECT id, full_name, email FROM users WHERE role IN ('account_manager','leap_admin') AND is_active ORDER BY full_name`),
    sql(
      `SELECT 'VAT' AS kind, status, period_end::text AS ref, submitted_at FROM vat_returns WHERE client_id=$1
       UNION ALL SELECT 'CT600', status, 'FY', submitted_at FROM ct600_filings WHERE client_id=$1
       UNION ALL SELECT 'SA', status, tax_year, submitted_at FROM sa_filings WHERE client_id=$1
       ORDER BY submitted_at DESC NULLS LAST LIMIT 8`,
      [params.id]
    ),
    sql(`SELECT * FROM accounting_periods WHERE client_id=$1 ORDER BY ends_on DESC LIMIT 3`, [params.id]),
    sql(`SELECT count(*)::int n FROM vat_returns WHERE client_id=$1 AND status='filed'`, [params.id]),
  ]);

  const assignedIds = new Set(client.accountManagers.map((m) => m.id));
  const isAdmin = me.role === "leap_admin";

  return (
    <div>
      <PageHeader
        title={client.name}
        subtitle={[client.company_number && `Company No. ${client.company_number}`, client.industry, client.city].filter(Boolean).join(" · ")}
        actions={
          <>
            <form action={async () => { "use server"; await setActiveClientAction(params.id); }}>
              <button className="btn-primary">Open workspace</button>
            </form>
          </>
        }
      />

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          {/* Company profile */}
          <Card>
            <CardTitle>Company profile</CardTitle>
            <form action={updateClientAction.bind(null, client.id)} className="grid gap-4 sm:grid-cols-2">
              <Field label="Company name"><input name="name" defaultValue={client.name} className="input" required /></Field>
              <Field label="Status">
                <select name="status" defaultValue={client.status} className="input">
                  <option value="active">Active</option><option value="onboarding">Onboarding</option><option value="archived">Archived</option>
                </select>
              </Field>
              <Field label="Company number"><input name="company_number" defaultValue={client.company_number ?? ""} className="input" /></Field>
              <Field label="Corporation Tax UTR"><input name="utr" defaultValue={client.utr ?? ""} className="input" /></Field>
              <Field label="VAT number"><input name="vat_number" defaultValue={client.vat_number ?? ""} className="input" /></Field>
              <Field label="VAT stagger month">
                <select name="vat_stagger_month" className="input" defaultValue={3}>
                  {MONTHS.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}
                </select>
              </Field>
              <Field label="Email"><input name="email" type="email" defaultValue={client.email ?? ""} className="input" /></Field>
              <Field label="Phone"><input name="phone" defaultValue={client.phone ?? ""} className="input" /></Field>
              <Field label="Address"><input name="address_line_1" defaultValue={client.address_line_1 ?? ""} className="input" /></Field>
              <div className="grid grid-cols-2 gap-3">
                <Field label="City"><input name="city" defaultValue={client.city ?? ""} className="input" /></Field>
                <Field label="Postcode"><input name="postcode" defaultValue={client.postcode ?? ""} className="input" /></Field>
              </div>
              <Field label="Industry"><input name="industry" className="input" /></Field>
              <Field label="Accounting reference month">
                <select name="accounting_reference_month" defaultValue={client.accounting_reference_month} className="input">
                  {MONTHS.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}
                </select>
              </Field>
              {isAdmin && <div className="sm:col-span-2 flex justify-end"><button className="btn-secondary">Save profile</button></div>}
            </form>
          </Card>

          {/* Users */}
          <Card pad={false}>
            <div className="p-5"><CardTitle>Client users ({users.length})</CardTitle></div>
            <div className="overflow-x-auto">
              <table className="min-w-full divide-y divide-slate-200">
                <thead><tr><th className="th">Name</th><th className="th">Email</th><th className="th">Status</th><th className="th">Last login</th>{isAdmin && <th className="th" />}</tr></thead>
                <tbody className="divide-y divide-slate-100">
                  {users.map((u) => (
                    <tr key={u.id}>
                      <td className="td font-medium">{u.full_name}</td>
                      <td className="td text-xs">{u.email}</td>
                      <td className="td"><Badge tone={u.is_active ? "green" : "red"}>{u.is_active ? "active" : "disabled"}</Badge></td>
                      <td className="td text-xs">{u.last_login_at ? fmtDate(u.last_login_at) : "never"}</td>
                      {isAdmin && (
                        <td className="td text-right">
                          <form action={setUserActiveAction.bind(null, u.id, !u.is_active)}>
                            <button className="text-xs font-semibold text-slate-500 hover:text-slate-800">{u.is_active ? "Deactivate" : "Activate"}</button>
                          </form>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="border-t border-slate-100 p-5">
              <p className="mb-3 text-xs font-semibold uppercase tracking-wide text-slate-500">Invite another user</p>
              <form action={createClientUserAction.bind(null, client.id)} className="grid gap-3 sm:grid-cols-4">
                <input name="full_name" className="input" placeholder="Full name" required />
                <input name="email" type="email" className="input" placeholder="email@client.co.uk" required />
                <input name="job_title" className="input" placeholder="Job title" />
                <button className="btn-primary">Add user</button>
              </form>
            </div>
          </Card>

          {/* Filings */}
          <Card pad={false}>
            <div className="p-5"><CardTitle>Filing history</CardTitle></div>
            {filings.length === 0 ? (
              <p className="px-5 pb-5 text-sm text-slate-400">Nothing filed yet. Drafts appear in the Filing Centre.</p>
            ) : (
              <div className="overflow-x-auto pb-2">
                <table className="min-w-full divide-y divide-slate-200">
                  <thead><tr><th className="th">Type</th><th className="th">Period</th><th className="th">Status</th><th className="th">Submitted</th></tr></thead>
                  <tbody className="divide-y divide-slate-100">
                    {filings.map((f, i) => (
                      <tr key={i}>
                        <td className="td font-semibold">{f.kind}</td>
                        <td className="td">{f.ref}</td>
                        <td className="td"><Badge tone={f.status === "filed" ? "green" : "amber"}>{f.status}</Badge></td>
                        <td className="td text-xs">{f.submitted_at ? fmtDate(f.submitted_at) : "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </div>

        {/* Right column */}
        <div className="space-y-6">
          <Card>
            <CardTitle>Modules</CardTitle>
            <ul className="space-y-2">
              {["accounting", "crm", "outsourcing", "payroll"].map((mod) => {
                const enabled = !!client.modules[mod];
                const locked = mod === "accounting";
                return (
                  <li key={mod} className="flex items-center justify-between rounded-xl border border-slate-200 px-3 py-2.5">
                    <div>
                      <p className="text-sm font-semibold capitalize">{mod}</p>
                      <p className="text-xs text-slate-400">
                        {mod === "accounting" && "Core bookkeeping, VAT & filings"}
                        {mod === "crm" && "Pipeline, companies, officers & periods"}
                        {mod === "outsourcing" && "Partner task assignment & tracking"}
                        {mod === "payroll" && "Coming soon"}
                      </p>
                    </div>
                    {locked ? (
                      <Badge tone="indigo">always on</Badge>
                    ) : (
                      <form action={toggleModuleAction.bind(null, client.id, mod, !enabled)}>
                        <button disabled={!isAdmin} className={enabled ? "btn-secondary text-xs" : "btn-primary text-xs"}>
                          {enabled ? "Disable" : "Enable"}
                        </button>
                      </form>
                    )}
                  </li>
                );
              })}
            </ul>
          </Card>

          <Card>
            <CardTitle>Account managers</CardTitle>
            <ul className="space-y-2">
              {client.accountManagers.map((m) => (
                <li key={m.id} className="flex items-center justify-between rounded-xl bg-slate-50 px-3 py-2">
                  <div>
                    <p className="text-sm font-semibold">{m.full_name} {m.is_primary && <Badge tone="indigo">primary</Badge>}</p>
                    <p className="text-xs text-slate-400">{m.email}</p>
                  </div>
                  {isAdmin && (
                    <form action={unassignManagerAction.bind(null, client.id, m.id)}>
                      <button className="text-xs font-semibold text-rose-600 hover:underline">Remove</button>
                    </form>
                  )}
                </li>
              ))}
              {client.accountManagers.length === 0 && <p className="text-sm text-amber-600">No account manager mapped — every client needs one.</p>}
            </ul>
            {isAdmin && (
              <ManagerAdder client={client.id} candidates={allManagers.filter((m) => !assignedIds.has(m.id))} />
            )}
          </Card>

          <Card>
            <CardTitle>Recent periods</CardTitle>
            {periods.length === 0 ? <p className="text-sm text-slate-400">No accounting periods created yet.</p> : (
              <ul className="space-y-2 text-sm">
                {periods.map((p) => (
                  <li key={p.id} className="flex items-center justify-between rounded-xl bg-slate-50 px-3 py-2">
                    <span>{p.name}</span>
                    <Badge tone={p.status === "open" ? "blue" : "slate"}>{p.status}</Badge>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          <Card>
            <CardTitle>Snapshot</CardTitle>
            <dl className="space-y-2 text-sm">
              <div className="flex justify-between"><dt className="text-slate-500">VAT returns filed</dt><dd className="font-semibold">{vatStats[0].n}</dd></div>
              <div className="flex justify-between"><dt className="text-slate-500">Portal users</dt><dd className="font-semibold">{users.filter((u) => u.is_active).length}</dd></div>
            </dl>
          </Card>
        </div>
      </div>
    </div>
  );
}

function ManagerAdder({ client, candidates }: { client: string; candidates: any[] }) {
  if (candidates.length === 0) return <p className="mt-3 text-xs text-slate-400">All available staff are already mapped.</p>;
  return (
    <form
      action={async (formData: FormData) => {
        "use server";
        const userId = String(formData.get("user_id"));
        if (userId) await assignManagerAction(client, userId, false);
      }}
      className="mt-3 flex gap-2"
    >
      <select name="user_id" className="input" defaultValue="">
        <option value="" disabled>Select team member…</option>
        {candidates.map((m) => <option key={m.id} value={m.id}>{m.full_name}</option>)}
      </select>
      <button className="btn-secondary shrink-0">Map</button>
    </form>
  );
}
