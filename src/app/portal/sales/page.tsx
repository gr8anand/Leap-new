import { requireClientScope } from "@/lib/access";
import { InvoicesList } from "@/components/invoices-page";

export const dynamic = "force-dynamic";
export const metadata = { title: "Sales" };

export default async function SalesPage() {
  const scope = await requireClientScope();
  return <InvoicesList clientId={scope.clientId} kind="sale" />;
}
