import Link from "next/link";
import { sql } from "@/lib/db";
import { saveInvoiceAction } from "@/actions/records";
import InvoiceForm from "@/components/invoice-form";
import { PageHeader, Card, CardTitle } from "@/components/ui";

export async function NewInvoicePage({ clientId, kind }: { clientId: string; kind: "sale" | "purchase" }) {
  const isSale = kind === "sale";
  const [accounts, contacts] = await Promise.all([
    sql(`SELECT id, code, name FROM accounts WHERE client_id=$1 AND archived=false AND type=$2 ORDER BY code`, [clientId, isSale ? "income" : "expense"]),
    sql(`SELECT id, name FROM contacts WHERE client_id=$1 AND is_active AND (kind=$2 OR kind='both') ORDER BY name`, [clientId, isSale ? "customer" : "vendor"]),
  ]);

  return (
    <div className="max-w-4xl">
      <PageHeader
        title={isSale ? "New sales invoice" : "New purchase invoice"}
        subtitle={isSale ? "Saved as a draft, then posted to the ledger when ready." : "Record a supplier bill — reclaim input VAT automatically."}
      />
      <Card>
        <form action={saveInvoiceAction} className="space-y-5">
          <input type="hidden" name="kind" value={kind} />
          <InvoiceForm kind={kind} accounts={accounts as any} contacts={contacts as any} />
          <div className="flex justify-end gap-2">
            <Link href={`/portal/${isSale ? "sales" : "purchases"}`} className="btn-secondary">Cancel</Link>
            <button className="btn-primary">Save draft</button>
          </div>
        </form>
      </Card>
      <p className="mt-3 text-xs text-slate-400">
        Tip: add {isSale ? "customers" : "vendors"} first in <Link className="text-indigo-600 underline" href="/portal/contacts">Contacts</Link> so they appear in the dropdown.
      </p>
    </div>
  );
}
