import { num } from "./core";

const gbpFmt = new Intl.NumberFormat("en-GB", { style: "currency", currency: "GBP" });
const numFmt = new Intl.NumberFormat("en-GB");
const dateFmt = new Intl.DateTimeFormat("en-GB", { day: "2-digit", month: "short", year: "numeric" });
const dateShortFmt = new Intl.DateTimeFormat("en-GB", { day: "2-digit", month: "short" });

export function gbp(v: unknown): string {
  return gbpFmt.format(num(v));
}

export function gbp0(v: unknown): string {
  return "£" + numFmt.format(Math.round(num(v)));
}

export function pct(v: unknown): string {
  return `${num(v).toFixed(num(v) % 1 === 0 ? 0 : 2)}%`;
}

export function fmtDate(v: unknown): string {
  if (!v) return "—";
  const d = new Date(v as any);
  if (isNaN(d.getTime())) return "—";
  return dateFmt.format(d);
}

export function fmtDateShort(v: unknown): string {
  if (!v) return "—";
  const d = new Date(v as any);
  if (isNaN(d.getTime())) return "—";
  return dateShortFmt.format(d);
}

export function isoDate(v: unknown): string {
  if (!v) return "";
  const d = new Date(v as any);
  if (isNaN(d.getTime())) return "";
  return d.toISOString().slice(0, 10);
}

export function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]!.toUpperCase())
    .join("");
}

export function cn(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(" ");
}
