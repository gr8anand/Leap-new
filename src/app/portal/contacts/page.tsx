import Link from "next/link";
import { requireClientScope } from "@/lib/access";
import { sql } from "@/lib/db";
import { saveContactAction, deleteContactAction } from "@/actions/records";
import { PageHeader, Card, CardTitle, Badge, Table, EmptyState } from "@/components/ui";

export const dynamic = "force-dynamic";
export const metadata = { title: "Contacts" };

export default async function ContactsPage({ searchParams }: { searchParams: { kind?: string } }) {
  const scope = await requireClientScope();
  const kindFilter = searchParams.kind === "customer" || searchParams.kind === "vendor" ? searchParams.kind : null;

  const [contacts, accounts] = await Promise.all([
    sql(
      `SELECT ct.*,
              (SELECT count(*)::int FROM invoices i WHERE i.contact_id = ct.id) AS doc_count
         FROM contacts ct WHERE ct.client_id = $1 ${kindFilter ? "AND ct.kind = $2" : ""}
        ORDER BY ct.name`,
      kindFilter ? [scope.clientId, kindFilter] : [scope.clientId]
    ),
    sql(`SELECT id, code, name FROM accounts WHERE client_id=$1 AND type='expense' AND archived=false ORDER BY code`, [scope.clientId]),
  ]);

  return (
    <div>
      <PageHeader title="Contacts" subtitle="Customers and vendors used across invoices, expenses and CRM." />

      <div className="mb-4 flex gap-1 rounded-xl bg-slate-100 p-1 text-sm font-medium" style={{ width: "fit-content" }}>
        {[{ v: "", l: "All" }, { v: "customer", l: "Customers" }, { v: "vendor", l: "Vendors" }].map((t) => (
          <Link key={t.v} href={`/portal/contacts${t.v ? `?kind=${t.v}` : ""}`}
            className={`rounded-lg px-3.5 py-1.5 ${(kindFilter ?? "") === t.v ? "bg-white shadow-sm text-slate-900" : "text-slate-500 hover:text-slate-800"}`}>
            {t.l}
          </Link>
        ))}
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="lg:col-span-2">
          {contacts.length === 0 ? (
            <EmptyState title="No contacts yet" hint="Add your first customer or vendor to start invoicing." />
          ) : (
            <Table>
              <thead><tr><th className="th">Name</th><th className="th">Type</th><th className="th">Email</th><th className="th">Phone</th><th className="th">Docs</th><th className="th" /></tr></thead>
              <tbody className="divide-y divide-slate-100">
                {contacts.map((c) => (
                  <tr key={c.id} className="hover:bg-slate-50">
                    <td className="td">
                      <p className="font-semibold">{c.name}</p>
                      <p className="text-xs text-slate-400">{[c.city, c.postcode].filter(Boolean).join(", ") || "—"}</p>
                    </td>
                    <td className="td"><Badge tone={c.kind === "customer" ? "green" : c.kind === "vendor" ? "amber" : "blue"}>{c.kind}</Badge></td>
                    <td className="td text-xs">{c.email ?? "—"}</td>
                    <td className="td text-xs">{c.phone ?? "—"}</td>
                    <td className="td">{c.doc_count}</td>
                    <td className="td text-right">
                      <form action={deleteContactAction.bind(null, scope.clientId, c.id)}>
                        <button className="text-xs font-semibold text-rose-500 hover:underline">Delete</button>
                      </form>
                    </td>
                  </tr>
                ))}
              </tbody>
            </Table>
          )}
        </div>

        <Card>
          <CardTitle>Add contact</CardTitle>
          <form action={saveContactAction} className="space-y-3">
            <div>
              <label className="label">Type</label>
              <select name="kind" className="input">
                <option value="customer">Customer</option>
                <option value="vendor">Vendor</option>
                <option value="both">Both</option>
              </select>
            </div>
            <div><label className="label">Name *</label><input name="name" className="input" required placeholder="Acme Ltd / John Smith" /></div>
            <div><label className="label">Email</label><input name="email" type="email" className="input" /></div>
            <div><label className="label">Phone</label><input name="phone" className="input" /></div>
            <div><label className="label">Company number</label><input name="company_number" className="input" /></div>
            <div className="grid grid-cols-2 gap-2">
              <input name="city" className="input" placeholder="City" />
              <input name="postcode" className="input" placeholder="Postcode" />
            </div>
            <div><label className="label">VAT number</label><input name="vat_number" className="input" /></div>
            <button className="btn-primary w-full">Add contact</button>
          </form>
        </Card>
      </div>
    </div>
  );
}
