import { requireAdmin } from "@/lib/access";
import { sql } from "@/lib/db";
import { createClientAction } from "@/actions/admin";
import { PageHeader, Card, CardTitle, Field } from "@/components/ui";

export const dynamic = "force-dynamic";
export const metadata = { title: "New client" };

const MONTHS = ["January","February","March","April","May","June","July","August","September","October","November","December"];

export default async function NewClientPage() {
  await requireAdmin();
  const managers = await sql(
    `SELECT id, full_name, email FROM users WHERE role IN ('account_manager','leap_admin') AND is_active ORDER BY full_name`
  );

  return (
    <div className="max-w-3xl">
      <PageHeader title="Onboard a new client" subtitle="Company details, modules, account managers and the first client login — all in one go." />
      <form action={createClientAction} className="space-y-6">
        <Card>
          <CardTitle>Company</CardTitle>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Company name *"><input name="name" className="input" required placeholder="Acme Trading Ltd" /></Field>
            <Field label="Industry"><input name="industry" className="input" placeholder="Software consultancy" /></Field>
            <Field label="Company number"><input name="company_number" className="input" placeholder="12345678" /></Field>
            <Field label="Corporation Tax UTR"><input name="utr" className="input" placeholder="10-digit UTR" /></Field>
            <Field label="Email"><input name="email" type="email" className="input" placeholder="accounts@acme.co.uk" /></Field>
            <Field label="Phone"><input name="phone" className="input" /></Field>
            <Field label="Address"><input name="address_line_1" className="input" placeholder="1 High Street" /></Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="City"><input name="city" className="input" /></Field>
              <Field label="Postcode"><input name="postcode" className="input" /></Field>
            </div>
            <Field label="Incorporated on"><input name="incorporation_date" type="date" className="input" /></Field>
            <Field label="Accounting reference month" hint="Month the financial year ends.">
              <select name="accounting_reference_month" className="input" defaultValue={3}>
                {MONTHS.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}
              </select>
            </Field>
          </div>
        </Card>

        <Card>
          <CardTitle>VAT</CardTitle>
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="VAT number" hint="Leave blank if not registered."><input name="vat_number" className="input" placeholder="GB 123 4567 89" /></Field>
            <Field label="Registered on"><input name="vat_registered_on" type="date" className="input" /></Field>
            <Field label="Stagger (period-end month)" hint="Month the first VAT quarter ends.">
              <select name="vat_stagger_month" className="input" defaultValue={3}>
                {MONTHS.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}
              </select>
            </Field>
          </div>
        </Card>

        <Card>
          <CardTitle>Modules</CardTitle>
          <div className="grid gap-3 sm:grid-cols-3">
            <label className="flex items-start gap-3 rounded-xl border border-slate-200 p-3">
              <input type="checkbox" checked readOnly className="mt-1 accent-indigo-600" />
              <span><span className="block text-sm font-semibold">Accounting</span><span className="text-xs text-slate-500">Invoices, expenses, VAT, filings. Always on.</span></span>
            </label>
            <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-slate-200 p-3 hover:bg-slate-50">
              <input name="module_crm" type="checkbox" className="mt-1 accent-indigo-600" />
              <span><span className="block text-sm font-semibold">CRM</span><span className="text-xs text-slate-500">Pipeline, companies, directors &amp; period tracking.</span></span>
            </label>
            <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-slate-200 p-3 hover:bg-slate-50">
              <input name="module_outsourcing" type="checkbox" className="mt-1 accent-indigo-600" />
              <span><span className="block text-sm font-semibold">Outsourcing tasks</span><span className="text-xs text-slate-500">Assign work to outsourcing partner teams.</span></span>
            </label>
          </div>
        </Card>

        <Card>
          <CardTitle>Account managers</CardTitle>
          <p className="mb-3 text-xs text-slate-500">Every client must map to at least one Leap Account Manager. The first selected manager becomes primary and gains filing rights.</p>
          <div className="grid gap-2 sm:grid-cols-2">
            {managers.map((m) => (
              <label key={m.id} className="flex cursor-pointer items-center gap-3 rounded-xl border border-slate-200 px-3 py-2 hover:bg-slate-50">
                <input name="account_managers" value={m.id} type="checkbox" className="accent-indigo-600" />
                <span className="text-sm font-medium">{m.full_name}</span>
                <span className="text-xs text-slate-400">{m.email}</span>
              </label>
            ))}
          </div>
        </Card>

        <Card>
          <CardTitle>First client user</CardTitle>
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="Full name"><input name="user_name" className="input" placeholder="Jane Director" /></Field>
            <Field label="Email *"><input name="user_email" type="email" className="input" placeholder="jane@acme.co.uk" /></Field>
            <Field label="Temporary password" hint="They can be reset by Leap."><input name="user_password" className="input" placeholder="auto-generate" /></Field>
          </div>
        </Card>

        <div className="flex justify-end gap-2">
          <a href="/admin/clients" className="btn-secondary">Cancel</a>
          <button className="btn-primary">Create client</button>
        </div>
      </form>
    </div>
  );
}
