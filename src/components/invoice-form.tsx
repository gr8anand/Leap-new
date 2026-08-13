"use client";

import { useState } from "react";

export interface AccountOption { id: string; code: string; name: string }
export interface ContactOption { id: string; name: string }
export interface LineDraft { description: string; accountId: string; qty: string; unitPrice: string; vatRate: string }

const VAT_RATES = ["20", "5", "0"];

export default function InvoiceForm({
  kind,
  accounts,
  contacts,
  initialLines,
  initial,
  readOnly,
}: {
  kind: "sale" | "purchase";
  accounts: AccountOption[];
  contacts: ContactOption[];
  initialLines?: LineDraft[];
  initial?: { contactId?: string; issueDate?: string; dueDate?: string; notes?: string };
  readOnly?: boolean;
}) {
  const defaultAccount = kind === "sale"
    ? accounts.find((a) => a.code === "4000")?.id ?? accounts[0]?.id ?? ""
    : accounts.find((a) => a.code === "6110")?.id ?? accounts[0]?.id ?? "";

  const blankLine = (): LineDraft => ({ description: "", accountId: defaultAccount, qty: "1", unitPrice: "", vatRate: "20" });
  const [lines, setLines] = useState<LineDraft[]>(initialLines && initialLines.length ? initialLines : [blankLine()]);

  const update = (i: number, patch: Partial<LineDraft>) => setLines((ls) => ls.map((l, j) => (j === i ? { ...l, ...patch } : l)));

  const totals = lines.reduce(
    (acc, l) => {
      const net = (parseFloat(l.qty) || 0) * (parseFloat(l.unitPrice) || 0);
      const vat = (net * (parseFloat(l.vatRate) || 0)) / 100;
      return { net: acc.net + net, vat: acc.vat + vat };
    },
    { net: 0, vat: 0 }
  );

  const fmt = (n: number) => n.toLocaleString("en-GB", { style: "currency", currency: "GBP" });
  const today = new Date().toISOString().slice(0, 10);
  const plus30 = new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10);

  return (
    <div className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div>
          <label className="label">{kind === "sale" ? "Customer" : "Vendor"}</label>
          <select name="contact_id" className="input" defaultValue={initial?.contactId ?? ""}>
            <option value="">— Select —</option>
            {contacts.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </div>
        <div>
          <label className="label">Issue date</label>
          <input type="date" name="issue_date" className="input" defaultValue={initial?.issueDate ?? today} required />
        </div>
        <div>
          <label className="label">Due date</label>
          <input type="date" name="due_date" className="input" defaultValue={initial?.dueDate ?? plus30} required />
        </div>
        <div className="flex items-end">
          <p className="rounded-lg bg-slate-100 px-3 py-2 text-xs text-slate-500">Numbered automatically on save.</p>
        </div>
      </div>

      <div className="card overflow-hidden">
        <div className="grid grid-cols-12 gap-2 border-b border-slate-200 bg-slate-50 px-4 py-2 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
          <span className="col-span-4">Description</span>
          <span className="col-span-3">Ledger account</span>
          <span className="col-span-1 text-right">Qty</span>
          <span className="col-span-2 text-right">Unit price</span>
          <span className="col-span-1 text-right">VAT %</span>
          <span className="col-span-1" />
        </div>
        <div className="divide-y divide-slate-100 px-4 py-2">
          {lines.map((l, i) => (
            <div key={i} className="grid grid-cols-12 items-center gap-2 py-1.5">
              <input className="input col-span-4" name="line_description[]" placeholder={kind === "sale" ? "Services rendered…" : "What was purchased?"} value={l.description} onChange={(e) => update(i, { description: e.target.value })} disabled={readOnly} />
              <select className="input col-span-3" name="line_account[]" value={l.accountId} onChange={(e) => update(i, { accountId: e.target.value })} disabled={readOnly}>
                {accounts.map((a) => <option key={a.id} value={a.id}>{a.code} · {a.name}</option>)}
              </select>
              <input className="input col-span-1 text-right" name="line_qty[]" type="number" step="0.01" min="0" value={l.qty} onChange={(e) => update(i, { qty: e.target.value })} disabled={readOnly} />
              <input className="input col-span-2 text-right" name="line_price[]" type="number" step="0.01" min="0" placeholder="0.00" value={l.unitPrice} onChange={(e) => update(i, { unitPrice: e.target.value })} disabled={readOnly} />
              <select className="input col-span-1" name="line_vat[]" value={l.vatRate} onChange={(e) => update(i, { vatRate: e.target.value })} disabled={readOnly}>
                {VAT_RATES.map((r) => <option key={r} value={r}>{r}%</option>)}
              </select>
              <div className="col-span-1 text-right">
                {!readOnly && (
                  <button type="button" onClick={() => setLines((ls) => ls.filter((_, j) => j !== i))} className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600" title="Remove line">
                    ✕
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
        {!readOnly && (
          <div className="border-t border-slate-100 px-4 py-2">
            <button type="button" onClick={() => setLines((ls) => [...ls, blankLine()])} className="text-sm font-semibold text-indigo-600 hover:underline">
              + Add line
            </button>
          </div>
        )}
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <div>
          <label className="label">Notes</label>
          <textarea name="notes" rows={3} className="input" defaultValue={initial?.notes ?? ""} placeholder="Payment terms, references…" disabled={readOnly} />
        </div>
        <div className="card flex flex-col justify-center gap-1.5 bg-slate-50 p-4 text-sm">
          <div className="flex justify-between text-slate-500"><span>Subtotal (net)</span><span>{fmt(totals.net)}</span></div>
          <div className="flex justify-between text-slate-500"><span>VAT</span><span>{fmt(totals.vat)}</span></div>
          <div className="mt-1 flex justify-between border-t border-slate-200 pt-2 text-base font-bold text-slate-900"><span>Total</span><span>{fmt(totals.net + totals.vat)}</span></div>
        </div>
      </div>
    </div>
  );
}
