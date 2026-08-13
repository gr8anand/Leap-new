import { requireClientScope } from "@/lib/access";
import { InvoiceDetail } from "@/components/invoice-detail";

export const dynamic = "force-dynamic";
export const metadata = { title: "Purchase invoice" };

export default async function PurchaseDetailPage({ params }: { params: { id: string } }) {
  const scope = await requireClientScope();
  return <InvoiceDetail clientId={scope.clientId} invoiceId={params.id} kind="purchase" />;
}
