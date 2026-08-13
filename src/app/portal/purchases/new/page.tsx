import { requireClientScope } from "@/lib/access";
import { NewInvoicePage } from "@/components/new-invoice-page";

export const dynamic = "force-dynamic";
export const metadata = { title: "New purchase invoice" };

export default async function NewPurchasePage() {
  const scope = await requireClientScope();
  return <NewInvoicePage clientId={scope.clientId} kind="purchase" />;
}
