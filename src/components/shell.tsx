"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { logoutAction } from "@/actions/auth";
import { cn, initials } from "@/lib/format";
import { roleLabel } from "@/lib/core";
import {
  IconLogout, IconBolt, IconMenu, IconClose, IconDashboard, IconSales, IconPurchases, IconReceipt,
  IconUsers, IconBuilding, IconChart, IconShield, IconFile, IconBriefcase, IconTasks, IconSettings, IconBank,
} from "./icons";

export type IconKey =
  | "dashboard" | "sales" | "purchases" | "receipt" | "users" | "building" | "chart"
  | "shield" | "file" | "briefcase" | "tasks" | "settings" | "bank";

const ICONS: Record<IconKey, (p: any) => React.ReactNode> = {
  dashboard: IconDashboard, sales: IconSales, purchases: IconPurchases, receipt: IconReceipt,
  users: IconUsers, building: IconBuilding, chart: IconChart, shield: IconShield,
  file: IconFile, briefcase: IconBriefcase, tasks: IconTasks, settings: IconSettings, bank: IconBank,
};

export interface NavItem {
  href: string;
  label: string;
  icon: IconKey;
  badge?: string;
  hidden?: boolean;
}

export function Brand() {
  return (
    <Link href="/" className="flex items-center gap-2.5">
      <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-indigo-500 text-white shadow-lg shadow-indigo-500/30">
        <IconBolt width={20} height={20} />
      </span>
      <span className="text-lg font-bold tracking-tight text-white">
        Leap<span className="text-indigo-400">.</span>
        <span className="ml-2 hidden text-[10px] font-semibold uppercase tracking-widest text-slate-400 sm:inline">Practice Cloud</span>
      </span>
    </Link>
  );
}

export function AppShell({
  nav,
  user,
  contextLabel,
  children,
}: {
  nav: NavItem[];
  user: { full_name: string; role: string; email: string };
  contextLabel?: React.ReactNode;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const visible = nav.filter((n) => !n.hidden);
  const isActive = (href: string) => (href === pathname ? true : href !== "/" && pathname.startsWith(href));

  return (
    <div className="min-h-screen lg:flex">
      {/* Sidebar (desktop) */}
      <aside className="hidden bg-slate-900 lg:fixed lg:inset-y-0 lg:flex lg:w-64 lg:shrink-0 lg:flex-col">
        <div className="flex h-16 items-center px-5">
          <Brand />
        </div>
        <nav className="flex-1 space-y-0.5 overflow-y-auto px-3 py-4">
          {visible.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              className={cn(
                "flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition",
                isActive(item.href)
                  ? "bg-indigo-500/15 text-white ring-1 ring-inset ring-indigo-400/30"
                  : "text-slate-400 hover:bg-white/5 hover:text-slate-100"
              )}
            >
              {renderIcon(item.icon)}
              <span className="flex-1">{item.label}</span>
              {item.badge ? <span className="rounded-full bg-indigo-500 px-1.5 py-0.5 text-[10px] font-bold text-white">{item.badge}</span> : null}
            </Link>
          ))}
        </nav>
        <div className="border-t border-white/10 p-4">
          <div className="flex items-center gap-3">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-indigo-500/20 text-xs font-bold text-indigo-300">
              {initials(user.full_name)}
            </span>
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-semibold text-white">{user.full_name}</p>
              <p className="truncate text-xs text-slate-400">{roleLabel(user.role)}</p>
            </div>
            <form action={logoutAction}>
              <button title="Sign out" className="rounded-lg p-2 text-slate-400 hover:bg-white/10 hover:text-white">
                <IconLogout />
              </button>
            </form>
          </div>
        </div>
      </aside>

      {/* Mobile header */}
      <div className="lg:hidden">
        <MobileNav nav={visible} isActive={isActive} />
      </div>

      {/* Main */}
      <div className="min-w-0 flex-1 lg:pl-64">
        <header className="sticky top-0 z-20 hidden h-16 items-center justify-between border-b border-slate-200 bg-white/80 px-6 backdrop-blur lg:flex">
          <div>{contextLabel}</div>
          <div className="text-xs text-slate-400">HMRC sandbox mode · demo environment</div>
        </header>
        <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6 lg:px-8">{children}</main>
      </div>
    </div>
  );
}

function renderIcon(key: IconKey) {
  const C = ICONS[key];
  return <C width={17} height={17} />;
}

function MobileNav({ nav, isActive }: { nav: NavItem[]; isActive: (href: string) => boolean }) {
  return (
    <details className="group relative border-b border-slate-200 bg-slate-900">
      <summary className="flex h-14 list-none items-center justify-between px-4">
        <Brand />
        <span className="text-slate-300 group-open:hidden"><IconMenu width={22} height={22} /></span>
        <span className="hidden text-slate-300 group-open:block"><IconClose width={22} height={22} /></span>
      </summary>
      <div className="max-h-[70vh] overflow-y-auto border-t border-white/10 px-3 pb-4 pt-2">
        {nav.map((item) => (
          <Link
            key={item.href}
            href={item.href}
            className={cn(
              "flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium",
              isActive(item.href) ? "bg-indigo-500/15 text-white" : "text-slate-300"
            )}
          >
            {renderIcon(item.icon)}
            {item.label}
            {item.badge ? <span className="ml-auto rounded-full bg-indigo-500 px-1.5 py-0.5 text-[10px] font-bold text-white">{item.badge}</span> : null}
          </Link>
        ))}
        <form action={logoutAction} className="mt-2">
          <button className="flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium text-slate-300">
            <IconLogout width={17} height={17} /> Sign out
          </button>
        </form>
      </div>
    </details>
  );
}
