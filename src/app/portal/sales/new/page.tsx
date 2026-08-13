import { requireClientScope } from "@/lib/access";
import { NewInvoicePage } from "@/components/new-invoice-page";

export const dynamic = "force-dynamic";
export const metadata = { title: "New sales invoice" };

export default async function NewSalePage() {
  const scope = await requireClientScope();
  return <NewInvoicePage clientId={scope.clientId} kind="sale" />;
}
