import type { Metadata } from "next";
import { AppShell, type NavItem } from "@/components/shell";
import { requirePractice } from "@/lib/access";
import { sql } from "@/lib/db";

export const metadata: Metadata = { title: "Admin Console" };
export const dynamic = "force-dynamic";

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const user = await requirePractice();

  const pending = await sql(
    `SELECT
       (SELECT count(*) FROM vat_returns WHERE status='draft')::int +
       (SELECT count(*) FROM ct600_filings WHERE status='draft')::int +
       (SELECT count(*) FROM sa_filings WHERE status='draft')::int AS n`
  );

  const nav: NavItem[] = [
    { href: "/admin", label: "Dashboard", icon: "dashboard" },
    { href: "/admin/clients", label: "Clients", icon: "building" },
    { href: "/admin/team", label: "Team & Users", icon: "users" },
    { href: "/admin/filings", label: "Filing Centre", icon: "file", badge: pending[0].n > 0 ? String(pending[0].n) : undefined },
  ];

  return (
    <AppShell nav={nav} user={user} contextLabel={<span className="text-sm font-semibold text-slate-700">Leap Admin Console</span>}>
      {children}
    </AppShell>
  );
}
