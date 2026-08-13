import { redirect } from "next/navigation";
import { requireClientScope } from "@/lib/access";
import { sql } from "@/lib/db";
import { saveDealAction, moveDealAction } from "@/actions/crm";
import { PageHeader, Card, CardTitle, Field } from "@/components/ui";
import { gbp, fmtDateShort } from "@/lib/format";

export const dynamic = "force-dynamic";
export const metadata = { title: "Pipeline" };

const STAGES = ["lead", "qualified", "proposal", "negotiation", "won", "lost"] as const;
const STAGE_COLORS: Record<string, string> = {
  lead: "bg-sky-50 ring-sky-200", qualified: "bg-indigo-50 ring-indigo-200",
  proposal: "bg-violet-50 ring-violet-200", negotiation: "bg-amber-50 ring-amber-200",
  won: "bg-emerald-50 ring-emerald-200", lost: "bg-slate-100 ring-slate-200",
};

export default async function PipelinePage() {
  const scope = await requireClientScope();
  const enabled = await sql(`SELECT enabled FROM client_modules WHERE client_id=$1 AND module='crm'`, [scope.clientId]);
  if (!enabled[0]?.enabled) redirect("/portal");
  const clientId = scope.clientId;

  const [deals, companies, contacts] = await Promise.all([
    sql(`SELECT d.*, cc.name AS company_name FROM crm_deals d LEFT JOIN crm_companies cc ON cc.id=d.company_id WHERE d.client_id=$1 ORDER BY d.created_at DESC`, [clientId]),
    sql(`SELECT id, name FROM crm_companies WHERE client_id=$1 ORDER BY name`, [clientId]),
    sql(`SELECT id, first_name, last_name FROM crm_contacts WHERE client_id=$1 ORDER BY first_name`, [clientId]),
  ]);

  return (
    <div>
      <PageHeader title="Pipeline" subtitle="Move deals through stages as they progress." />

      <div className="mb-6 grid gap-4 xl:grid-cols-6 lg:grid-cols-3 sm:grid-cols-2">
        {STAGES.map((stage) => {
          const items = deals.filter((d) => d.stage === stage);
          const value = items.reduce((s, d) => s + Number(d.value), 0);
          return (
            <div key={stage} className={`rounded-2xl p-3 ring-1 ${STAGE_COLORS[stage]}`}>
              <p className="mb-2 flex items-center justify-between text-xs font-bold uppercase tracking-wide text-slate-500">
                <span>{stage}</span><span>{items.length}</span>
              </p>
              <p className="mb-3 text-xs text-slate-400">{gbp(value)}</p>
              <div className="space-y-2">
                {items.map((d) => (
                  <div key={d.id} className="rounded-xl bg-white p-3 shadow-sm ring-1 ring-slate-200">
                    <p className="text-sm font-semibold text-slate-800">{d.title}</p>
                    <p className="text-xs text-slate-400">{d.company_name ?? "—"}</p>
                    <p className="mt-1 text-sm font-bold text-indigo-600">{gbp(d.value)}</p>
                    {d.expected_close_on && <p className="text-[11px] text-slate-400">close {fmtDateShort(d.expected_close_on)}</p>}
                    <form action={moveDealAction} className="mt-2 flex gap-1">
                      <input type="hidden" name="deal_id" value={d.id} />
                      <select name="stage" defaultValue={d.stage} className="input !py-1 text-xs">
                        {STAGES.map((s) => <option key={s} value={s}>{s}</option>)}
                      </select>
                      <button className="btn-secondary !px-2 !py-1 text-xs">Move</button>
                    </form>
                  </div>
                ))}
              </div>
            </div>
          );
        })}
      </div>

      <Card>
        <CardTitle>Add deal</CardTitle>
        <form action={saveDealAction} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-6">
          <div className="lg:col-span-2"><label className="label">Title *</label><input name="title" className="input" required placeholder="Annual accounts package" /></div>
          <div>
            <label className="label">Company</label>
            <select name="company_id" className="input" defaultValue="">
              <option value="">—</option>
              {companies.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </div>
          <div><label className="label">Value £</label><input name="value" type="number" step="0.01" className="input" defaultValue="0" /></div>
          <div><label className="label">Expected close</label><input name="expected_close_on" type="date" className="input" /></div>
          <div className="flex items-end"><button className="btn-primary w-full">Add deal</button></div>
        </form>
      </Card>
    </div>
  );
}
