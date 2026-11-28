import type { ReactNode } from "react";

const STATUS_STYLE: Record<string, string> = {
  CONFIRMED: "bg-emerald-100 text-emerald-800 border-emerald-200",
  DECLINED: "bg-stone-100 text-stone-700 border-stone-200",
  NO_RESPONSE: "bg-amber-100 text-amber-800 border-amber-200",
  ESCALATED: "bg-violet-100 text-violet-800 border-violet-200",
  INVITED: "bg-sky-100 text-sky-800 border-sky-200",
  COUNTERED: "bg-sky-100 text-sky-800 border-sky-200",
  CLARIFYING: "bg-sky-100 text-sky-800 border-sky-200",
  PENDING: "bg-sky-100 text-sky-800 border-sky-200",
  ACTIVE: "bg-sky-100 text-sky-800 border-sky-200",
  COMPLETE: "bg-emerald-100 text-emerald-800 border-emerald-200",
  REJECTED: "bg-red-100 text-red-800 border-red-200",
  sent: "bg-emerald-100 text-emerald-800 border-emerald-200",
  simulated: "bg-slate-100 text-slate-700 border-slate-200",
  queued: "bg-sky-100 text-sky-800 border-sky-200",
  sending: "bg-sky-100 text-sky-800 border-sky-200",
  failed: "bg-red-100 text-red-800 border-red-300",
  blocked: "bg-red-100 text-red-800 border-red-300",
  bounced: "bg-red-100 text-red-800 border-red-300",
  processed: "bg-emerald-50 text-emerald-800 border-emerald-200",
  ignored: "bg-stone-100 text-stone-600 border-stone-200",
  late: "bg-amber-100 text-amber-800 border-amber-200",
  unmatched: "bg-red-100 text-red-800 border-red-300",
  queued_for_ai: "bg-amber-100 text-amber-800 border-amber-200",
  received: "bg-sky-100 text-sky-800 border-sky-200",
  live: "bg-emerald-100 text-emerald-800 border-emerald-200",
  sandbox: "bg-amber-100 text-amber-800 border-amber-200",
  open: "bg-violet-100 text-violet-800 border-violet-200",
  resolved: "bg-stone-100 text-stone-700 border-stone-200",
};

export function Badge({ children, tone, title }: { children: ReactNode; tone?: string; title?: string }) {
  const key = tone ?? (typeof children === "string" ? children : "");
  return (
    <span title={title} className={`inline-flex items-center rounded-md border px-1.5 py-0.5 text-[11px] font-semibold uppercase tracking-wide whitespace-nowrap ${STATUS_STYLE[key] ?? "bg-stone-100 text-stone-700 border-stone-200"}`}>
      {children}
    </span>
  );
}

export function Card({ title, subtitle, children, right, className = "" }: { title?: ReactNode; subtitle?: ReactNode; children: ReactNode; right?: ReactNode; className?: string }) {
  return (
    <section className={`card p-4 sm:p-5 ${className}`}>
      {(title || right) && (
        <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
          <div>
            {title && <h2 className="text-base font-semibold text-stone-900">{title}</h2>}
            {subtitle && <p className="mt-0.5 text-sm text-stone-600">{subtitle}</p>}
          </div>
          {right}
        </div>
      )}
      {children}
    </section>
  );
}

export function Stat({ label, value, hint, tone = "default" }: { label: string; value: ReactNode; hint?: ReactNode; tone?: "default" | "good" | "warn" | "bad" }) {
  const color = tone === "good" ? "text-emerald-700" : tone === "warn" ? "text-amber-700" : tone === "bad" ? "text-red-700" : "text-stone-900";
  return (
    <div className="rounded-lg border border-stone-200 bg-white px-3 py-2.5">
      <div className="label">{label}</div>
      <div className={`mt-1 text-xl font-semibold ${color}`}>{value}</div>
      {hint && <div className="mt-0.5 text-xs text-stone-500">{hint}</div>}
    </div>
  );
}

export function Banner({ tone, children }: { tone: "red" | "amber" | "green" | "blue"; children: ReactNode }) {
  const cls = {
    red: "border-red-300 bg-red-50 text-red-900",
    amber: "border-amber-300 bg-amber-50 text-amber-900",
    green: "border-emerald-300 bg-emerald-50 text-emerald-900",
    blue: "border-sky-300 bg-sky-50 text-sky-900",
  }[tone];
  return <div className={`rounded-lg border px-3 py-2 text-sm ${cls}`}>{children}</div>;
}

export function Empty({ children }: { children: ReactNode }) {
  return <div className="rounded-lg border border-dashed border-stone-300 bg-stone-50 px-4 py-6 text-center text-sm text-stone-600">{children}</div>;
}
