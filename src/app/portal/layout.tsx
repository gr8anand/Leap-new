import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { AppShell, type NavItem } from "@/components/shell";
import { requireClientScope } from "@/lib/access";
import { isPractice } from "@/lib/auth";
import { getPortalClient } from "@/lib/client-context";
import { Badge } from "@/components/ui";

export const metadata: Metadata = { title: "Portal" };
export const dynamic = "force-dynamic";

export default async function PortalLayout({ children }: { children: React.ReactNode }) {
  const scope = await requireClientScope();
  const client = await getPortalClient(scope.clientId);
  if (!client) redirect("/login");

  const m = client.modules;
  const nav: NavItem[] = [
    { href: "/portal", label: "Dashboard", icon: "dashboard" },
    { href: "/portal/sales", label: "Sales", icon: "sales" },
    { href: "/portal/purchases", label: "Purchases", icon: "purchases" },
    { href: "/portal/expenses", label: "Expenses", icon: "receipt" },
    { href: "/portal/contacts", label: "Contacts", icon: "users" },
    { href: "/portal/reports", label: "Reports", icon: "chart" },
    { href: "/portal/vat", label: "VAT", icon: "shield" },
    { href: "/portal/filings", label: "Filing Centre", icon: "file" },
    { href: "/portal/crm", label: "CRM", icon: "briefcase", hidden: !m.crm },
    { href: "/portal/tasks", label: "Tasks", icon: "tasks", hidden: !m.outsourcing },
    { href: "/portal/settings", label: "Settings", icon: "settings" },
  ];

  return (
    <AppShell
      nav={nav}
      user={scope.user}
      contextLabel={
        <div className="flex items-center gap-2">
          <span className="text-sm font-semibold text-slate-700">{client.name}</span>
          {client.company_number ? <span className="text-xs text-slate-400">No. {client.company_number}</span> : null}
          {scope.practice ? <Badge tone="indigo">Practice view</Badge> : null}
        </div>
      }
    >
      {children}
    </AppShell>
  );
}
