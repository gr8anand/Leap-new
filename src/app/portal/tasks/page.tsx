import { redirect } from "next/navigation";
import { requireClientScope } from "@/lib/access";
import { sql } from "@/lib/db";
import { createTaskAction, setTaskStatusFormAction } from "@/actions/tasks";
import { createPartnerTeamAction } from "@/actions/admin";
import { PageHeader, Card, CardTitle, Badge } from "@/components/ui";
import { fmtDateShort, cn } from "@/lib/format";

export const dynamic = "force-dynamic";
export const metadata = { title: "Tasks" };

const STATUSES = ["open", "in_progress", "review", "done"] as const;
const STATUS_LABEL: Record<string, string> = { open: "Open", in_progress: "In progress", review: "In review", done: "Done" };
const PRIORITY_TONE: Record<string, string> = { low: "slate", medium: "blue", high: "amber", urgent: "red" };

export default async function TasksPage() {
  const scope = await requireClientScope();
  const enabled = await sql(`SELECT enabled FROM client_modules WHERE client_id=$1 AND module='outsourcing'`, [scope.clientId]);
  if (!enabled[0]?.enabled) redirect("/portal");
  const clientId = scope.clientId;

  const [tasks, partners, users] = await Promise.all([
    sql(
      `SELECT t.*, u.full_name AS assignee_name, pt.name AS partner_name, pt.partner_org,
              (SELECT count(*) FROM task_events te WHERE te.task_id=t.id)::int AS event_count
         FROM tasks t
         LEFT JOIN users u ON u.id = t.assignee_user_id
         LEFT JOIN partner_teams pt ON pt.id = t.partner_team_id
        WHERE t.client_id=$1 AND t.status <> 'cancelled'
        ORDER BY CASE t.priority WHEN 'urgent' THEN 0 WHEN 'high' THEN 1 WHEN 'medium' THEN 2 ELSE 3 END, t.due_on NULLS LAST`,
      [clientId]
    ),
    sql(`SELECT id, name, partner_org FROM partner_teams WHERE client_id=$1 OR client_id IS NULL ORDER BY name`, [clientId]),
    sql(`SELECT id, full_name FROM users WHERE (client_id=$1 OR role IN ('account_manager','leap_admin')) AND is_active ORDER BY full_name`, [clientId]),
  ]);

  return (
    <div>
      <PageHeader
        title="Tasks & outsourcing"
        subtitle="Assign work to your team or an outsourcing partner and track it to closure."
      />

      <div className="grid gap-4 lg:grid-cols-4">
        {STATUSES.map((status) => {
          const items = tasks.filter((t) => t.status === status);
          return (
            <div key={status} className="rounded-2xl bg-slate-100/70 p-3">
              <p className="mb-3 flex items-center justify-between px-1 text-xs font-bold uppercase tracking-wide text-slate-500">
                <span>{STATUS_LABEL[status]}</span><span>{items.length}</span>
              </p>
              <div className="space-y-2">
                {items.map((t) => (
                  <div key={t.id} className="rounded-xl bg-white p-3 shadow-sm ring-1 ring-slate-200">
                    <div className="flex items-start justify-between gap-2">
                      <p className="text-sm font-semibold text-slate-800">{t.title}</p>
                      <Badge tone={PRIORITY_TONE[t.priority]}>{t.priority}</Badge>
                    </div>
                    {t.description && <p className="mt-1 line-clamp-2 text-xs text-slate-500">{t.description}</p>}
                    <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[11px]">
                      {t.partner_name ? (
                        <Badge tone="violet">⇢ {t.partner_org}: {t.partner_name}</Badge>
                      ) : t.assignee_name ? (
                        <Badge tone="indigo">{t.assignee_name}</Badge>
                      ) : (
                        <Badge>unassigned</Badge>
                      )}
                      {t.due_on && <span className="text-slate-400">due {fmtDateShort(t.due_on)}</span>}
                    </div>
                    <form action={setTaskStatusFormAction} className="mt-2 flex gap-1">
                      <input type="hidden" name="task_id" value={t.id} />
                      <select name="status" className="input !py-1 text-xs" defaultValue={t.status}>
                        {STATUSES.map((s) => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}
                      </select>
                      <button className="btn-secondary !px-2 !py-1 text-xs">Set</button>
                    </form>
                  </div>
                ))}
              </div>
            </div>
          );
        })}
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-3">
        <Card>
          <CardTitle>New task</CardTitle>
          <form action={createTaskAction} className="space-y-3">
            <div><label className="label">Title *</label><input name="title" className="input" required placeholder="Prepare Q2 management accounts" /></div>
            <div><label className="label">Description</label><textarea name="description" rows={2} className="input" /></div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="label">Priority</label>
                <select name="priority" className="input" defaultValue="medium">
                  <option value="low">Low</option><option value="medium">Medium</option><option value="high">High</option><option value="urgent">Urgent</option>
                </select>
              </div>
              <div><label className="label">Due</label><input name="due_on" type="date" className="input" /></div>
            </div>
            <div>
              <label className="label">Assign to</label>
              <select name="partner_team_id" className="input" defaultValue="">
                <option value="">— Outsourcing partner team —</option>
                {partners.map((p) => <option key={p.id} value={p.id}>{p.name} ({p.partner_org})</option>)}
              </select>
            </div>
            <div>
              <label className="label">Or assign person</label>
              <select name="assignee_user_id" className="input" defaultValue="">
                <option value="">—</option>
                {users.map((u) => <option key={u.id} value={u.id}>{u.full_name}</option>)}
              </select>
            </div>
            <button className="btn-primary w-full">Create task</button>
          </form>
        </Card>

        <Card className="lg:col-span-2">
          <CardTitle>Outsourcing partners</CardTitle>
          {partners.length === 0 ? (
            <p className="text-sm text-slate-400">No partner teams configured. Add one below to start delegating work.</p>
          ) : (
            <ul className="space-y-2">
              {partners.map((p) => (
                <li key={p.id} className="flex items-center justify-between rounded-xl bg-slate-50 px-3 py-2.5">
                  <div>
                    <p className="text-sm font-semibold">{p.name}</p>
                    <p className="text-xs text-slate-400">{p.partner_org}</p>
                  </div>
                  <Badge tone="violet">{tasks.filter((t) => t.partner_team_id === p.id && t.status !== "done").length} active</Badge>
                </li>
              ))}
            </ul>
          )}
          {scope.practice && (
            <form action={createPartnerTeamAction} className="mt-4 grid gap-2 border-t border-slate-100 pt-4 sm:grid-cols-5">
              <input type="hidden" name="client_id" value={clientId} />
              <input name="name" className="input" placeholder="Team name (e.g. Bookkeeping pod)" required />
              <input name="partner_org" className="input" placeholder="Partner organisation" required />
              <input name="email" className="input" placeholder="Contact email" />
              <input name="speciality" className="input" placeholder="Speciality" />
              <button className="btn-secondary">Add partner team</button>
            </form>
          )}
        </Card>
      </div>
    </div>
  );
}
