import Link from "next/link";
import { sql } from "@/lib/db";
import { PageHeader, Badge, Table, EmptyState, LinkButton, invoiceStatusBadge } from "@/components/ui";
import { gbp, fmtDateShort } from "@/lib/format";

export async function InvoicesList({ clientId, kind }: { clientId: string; kind: "sale" | "purchase" }) {
  const isSale = kind === "sale";
  const [invoices, stats] = await Promise.all([
    sql(
      `SELECT i.*, c.name AS contact,
              COALESCE((SELECT SUM(p.amount) FROM payments p WHERE p.invoice_id = i.id),0)::float8 AS paid
         FROM invoices i LEFT JOIN contacts c ON c.id = i.contact_id
        WHERE i.client_id=$1 AND i.kind=$2
        ORDER BY i.issue_date DESC, i.created_at DESC`,
      [clientId, kind]
    ),
    sql(
      `SELECT
         COALESCE(SUM(CASE WHEN status='draft' THEN total END),0)::float8 AS drafts,
         COALESCE(SUM(CASE WHEN status IN ('posted','partial') THEN total END),0)::float8 AS open,
         COALESCE(SUM(CASE WHEN status='paid' THEN total END),0)::float8 AS paid
        FROM invoices WHERE client_id=$1 AND kind=$2`,
      [clientId, kind]
    ),
  ]);

  return (
    <div>
      <PageHeader
        title={isSale ? "Sales invoices" : "Purchase invoices"}
        subtitle={isSale ? "Bill customers, track payment and post to the ledger." : "Record supplier bills and pay them from the ledger."}
        actions={<LinkButton href={`/portal/${isSale ? "sales" : "purchases"}/new`}>+ New {isSale ? "invoice" : "bill"}</LinkButton>}
      />

      <div className="mb-6 flex flex-wrap gap-2 text-sm">
        <span className="rounded-full bg-slate-100 px-3 py-1 text-slate-600">Drafts: <b>{gbp(stats[0].drafts)}</b></span>
        <span className="rounded-full bg-sky-50 px-3 py-1 text-sky-700">{isSale ? "Awaiting payment" : "Unpaid"}: <b>{gbp(stats[0].open)}</b></span>
        <span className="rounded-full bg-emerald-50 px-3 py-1 text-emerald-700">Paid: <b>{gbp(stats[0].paid)}</b></span>
      </div>

      {invoices.length === 0 ? (
        <EmptyState
          title={isSale ? "No sales invoices yet" : "No purchase invoices yet"}
          hint={isSale ? "Create an invoice — it posts to the ledger and VAT return automatically." : "Record a supplier bill to track what you owe and reclaim input VAT."}
          action={<LinkButton href={`/portal/${isSale ? "sales" : "purchases"}/new`}>Create {isSale ? "invoice" : "bill"}</LinkButton>}
        />
      ) : (
        <Table>
          <thead>
            <tr>
              <th className="th">Number</th><th className="th">{isSale ? "Customer" : "Vendor"}</th>
              <th className="th">Issued</th><th className="th">Due</th><th className="th text-right">Total</th>
              <th className="th text-right">{isSale ? "Received" : "Paid"}</th><th className="th">Status</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {invoices.map((inv) => {
              const b = invoiceStatusBadge(inv.status);
              const total = Number(inv.total);
              return (
                <tr key={inv.id} className="hover:bg-slate-50">
                  <td className="td"><Link href={`/portal/${isSale ? "sales" : "purchases"}/${inv.id}`} className="font-semibold text-indigo-600 hover:underline">{inv.number}</Link></td>
                  <td className="td">{inv.contact ?? "—"}</td>
                  <td className="td text-xs">{fmtDateShort(inv.issue_date)}</td>
                  <td className="td text-xs">{fmtDateShort(inv.due_date)}</td>
                  <td className="td text-right font-semibold">{gbp(total)}</td>
                  <td className="td text-right text-xs">{gbp(inv.paid)}</td>
                  <td className="td"><Badge tone={b.tone}>{b.label}</Badge></td>
                </tr>
              );
            })}
          </tbody>
        </Table>
      )}
    </div>
  );
}
