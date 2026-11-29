import type { ReactNode } from "react";
import type { FounderKey } from "@/lib/ui/copy";
import { IconAlert, IconChat, IconCheck, IconClock, IconLock, IconMoon, IconOut, LeafArt } from "./icons";

// ---- Founder status pill: icon + word, never colour alone (V3 §4.1) ---------------------------
const STATUS_TONE: Record<FounderKey, string> = {
  waiting: "bg-lilac-bg text-lilac",
  talking: "bg-honey-bg text-honey",
  needs: "bg-coral-bg text-coral",
  locked: "bg-leaf-soft text-leaf",
  passed: "bg-pebble-bg text-pebble",
  noreply: "bg-mist-bg text-mist",
  handled: "bg-pebble-bg text-pebble",
};
const STATUS_ICON: Record<FounderKey, (p: { className?: string }) => ReactNode> = {
  waiting: IconClock,
  talking: IconChat,
  needs: IconAlert,
  locked: IconLock,
  passed: IconOut,
  noreply: IconMoon,
  handled: IconCheck,
};

export function StatusPill({ status, label, size = "sm" }: { status: FounderKey; label: string; size?: "sm" | "md" }) {
  const Icon = STATUS_ICON[status];
  return (
    <span className={`inline-flex items-center gap-1 whitespace-nowrap rounded-full font-semibold ${size === "md" ? "px-3 py-1 text-sm" : "px-2 py-0.5 text-xs"} ${STATUS_TONE[status]}`}>
      <Icon className="shrink-0" />
      {label}
    </span>
  );
}

export function CampaignPill({ status, practice }: { status: string; practice?: boolean }) {
  const map: Record<string, [string, string]> = {
    ACTIVE: ["Live", "bg-leaf-soft text-leaf"],
    COMPLETE: ["Wrapped", "bg-pebble-bg text-pebble"],
    REJECTED: ["Rejected", "bg-coral-bg text-coral"],
  };
  const [label, cls] = map[status] ?? [status, "bg-pebble-bg text-pebble"];
  return (
    <span className="inline-flex flex-wrap items-center gap-1">
      <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold ${cls}`}>
        {status === "ACTIVE" && <span className="h-1.5 w-1.5 rounded-full bg-current" aria-hidden="true" />}
        {label}
      </span>
      {practice && <span className="rounded-full bg-apricot-soft px-2.5 py-0.5 text-xs font-semibold text-ink">Practice</span>}
    </span>
  );
}

// ---- Legacy badge (engine words) — used by the "under the hood" pages ----------------------------
const BADGE_STYLE: Record<string, string> = {
  CONFIRMED: "bg-leaf-soft text-leaf",
  DECLINED: "bg-pebble-bg text-pebble",
  NO_RESPONSE: "bg-mist-bg text-mist",
  ESCALATED: "bg-coral-bg text-coral",
  INVITED: "bg-lilac-bg text-lilac",
  COUNTERED: "bg-honey-bg text-honey",
  CLARIFYING: "bg-honey-bg text-honey",
  PENDING: "bg-lilac-bg text-lilac",
  ACTIVE: "bg-leaf-soft text-leaf",
  COMPLETE: "bg-pebble-bg text-pebble",
  REJECTED: "bg-coral-bg text-coral",
  sent: "bg-leaf-soft text-leaf",
  simulated: "bg-mist-bg text-mist",
  queued: "bg-lilac-bg text-lilac",
  sending: "bg-lilac-bg text-lilac",
  failed: "bg-coral-bg text-coral",
  blocked: "bg-coral-bg text-coral",
  bounced: "bg-coral-bg text-coral",
  processed: "bg-leaf-soft text-leaf",
  ignored: "bg-pebble-bg text-pebble",
  late: "bg-honey-bg text-honey",
  unmatched: "bg-coral-bg text-coral",
  queued_for_ai: "bg-honey-bg text-honey",
  received: "bg-lilac-bg text-lilac",
  live: "bg-leaf-soft text-leaf",
  sandbox: "bg-apricot-soft text-ink",
  open: "bg-coral-bg text-coral",
  resolved: "bg-pebble-bg text-pebble",
};

export function Badge({ children, tone, title }: { children: ReactNode; tone?: string; title?: string }) {
  const key = tone ?? (typeof children === "string" ? children : "");
  return (
    <span title={title} className={`inline-flex items-center whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide ${BADGE_STYLE[key] ?? "bg-pebble-bg text-pebble"}`}>
      {children}
    </span>
  );
}

export function Card({ title, subtitle, children, right, className = "", id }: { title?: ReactNode; subtitle?: ReactNode; children: ReactNode; right?: ReactNode; className?: string; id?: string }) {
  return (
    <section id={id} className={`card p-5 sm:p-6 ${className}`}>
      {(title || right) && (
        <div className="mb-4 flex flex-wrap items-start justify-between gap-2">
          <div>
            {title && <h2 className="font-display text-xl font-semibold text-ink">{title}</h2>}
            {subtitle && <p className="mt-1 text-sm text-ink-soft">{subtitle}</p>}
          </div>
          {right}
        </div>
      )}
      {children}
    </section>
  );
}

export function Stat({ label, value, hint, tone = "default" }: { label: string; value: ReactNode; hint?: ReactNode; tone?: "default" | "good" | "warn" | "bad" }) {
  const color = tone === "good" ? "text-leaf" : tone === "warn" ? "text-honey" : tone === "bad" ? "text-coral" : "text-ink";
  return (
    <div className="rounded-2xl border border-line bg-paper px-4 py-3">
      <div className="label">{label}</div>
      <div className={`tabular mt-1 font-display text-2xl font-semibold ${color}`}>{value}</div>
      {hint && <div className="mt-0.5 text-xs text-ink-soft">{hint}</div>}
    </div>
  );
}

export function Banner({ tone, children }: { tone: "red" | "amber" | "green" | "blue"; children: ReactNode }) {
  const cls = {
    red: "border-coral/25 bg-coral-bg text-coral",
    amber: "border-honey/20 bg-honey-bg text-honey",
    green: "border-leaf/20 bg-leaf-soft text-leaf",
    blue: "border-lilac/20 bg-lilac-bg text-lilac",
  }[tone];
  return <div className={`rounded-2xl border px-4 py-2.5 text-sm ${cls}`}>{children}</div>;
}

export function Empty({ children, art, action }: { children: ReactNode; art?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-2 rounded-2xl border border-dashed border-line bg-cream/60 px-4 py-8 text-center text-sm text-ink-soft">
      {art ?? <LeafArt className="h-14 w-20" />}
      <div className="max-w-md">{children}</div>
      {action}
    </div>
  );
}
