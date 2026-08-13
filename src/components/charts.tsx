"use client";

export function BarChart({ data, height = 160 }: { data: Array<{ label: string; a: number; b: number }>; height?: number }) {
  const max = Math.max(1, ...data.map((d) => Math.max(d.a, d.b)));
  return (
    <div>
      <div className="flex items-end gap-3" style={{ height }}>
        {data.map((d, i) => (
          <div key={i} className="flex flex-1 items-end justify-center gap-1">
            <div className="w-full max-w-[18px] rounded-t bg-indigo-500/90" style={{ height: `${(d.a / max) * 100}%` }} title={`Income £${d.a.toLocaleString()}`} />
            <div className="w-full max-w-[18px] rounded-t bg-slate-300" style={{ height: `${(d.b / max) * 100}%` }} title={`Expenses £${d.b.toLocaleString()}`} />
          </div>
        ))}
      </div>
      <div className="mt-2 flex gap-3 border-t border-slate-100 pt-2">
        {data.map((d, i) => (
          <div key={i} className="flex-1 text-center text-[11px] font-medium text-slate-400">{d.label}</div>
        ))}
      </div>
      <div className="mt-3 flex items-center gap-4 text-xs text-slate-500">
        <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm bg-indigo-500" /> Income</span>
        <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm bg-slate-300" /> Expenses</span>
      </div>
    </div>
  );
}

export function Donut({ segments, size = 150, label, sub }: { segments: Array<{ value: number; color: string; name: string }>; size?: number; label?: string; sub?: string }) {
  const total = Math.max(0.0001, segments.reduce((s, x) => s + x.value, 0));
  const r = 40;
  const c = 2 * Math.PI * r;
  let offset = 0;
  return (
    <div className="flex items-center gap-5">
      <svg width={size} height={size} viewBox="0 0 100 100">
        <circle cx="50" cy="50" r={r} fill="none" stroke="#f1f5f9" strokeWidth="12" />
        {segments.map((s, i) => {
          const frac = s.value / total;
          const dash = `${frac * c} ${c}`;
          const el = (
            <circle key={i} cx="50" cy="50" r={r} fill="none" stroke={s.color} strokeWidth="12"
              strokeDasharray={dash} strokeDashoffset={-offset * c} transform="rotate(-90 50 50)" strokeLinecap="butt" />
          );
          offset += frac;
          return el;
        })}
        {label ? (
          <text x="50" y="48" textAnchor="middle" className="fill-slate-900" fontSize="11" fontWeight="700">{label}</text>
        ) : null}
        {sub ? (
          <text x="50" y="60" textAnchor="middle" className="fill-slate-400" fontSize="6.5">{sub}</text>
        ) : null}
      </svg>
      <ul className="space-y-1.5 text-xs">
        {segments.map((s, i) => (
          <li key={i} className="flex items-center gap-2 text-slate-600">
            <span className="h-2.5 w-2.5 rounded-sm" style={{ background: s.color }} />
            <span className="max-w-[140px] truncate">{s.name}</span>
            <span className="font-semibold text-slate-900">£{Math.round(s.value).toLocaleString()}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
