import { requireClientScope } from "@/lib/access";
import { InvoicesList } from "@/components/invoices-page";

export const dynamic = "force-dynamic";
export const metadata = { title: "Purchases" };

export default async function PurchasesPage() {
  const scope = await requireClientScope();
  return <InvoicesList clientId={scope.clientId} kind="purchase" />;
}
