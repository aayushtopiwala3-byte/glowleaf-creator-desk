import Link from "next/link";
import type { FounderStatus } from "@/lib/ui/copy";
import { initialsOf } from "@/lib/ui/copy";
import { StatusPill } from "../ui";

export interface CardData {
  inviteId: string;
  name: string;
  niche: string;
  status: FounderStatus;
  feeChip: string;
  timeLine: string;
  href: string;
  overdue?: boolean;
  nextStep?: string | null;
}

/** V3 §4.3-3 Creator card. Keyed by status so a card re-mounts (slides in) when it changes column. */
export function CreatorCard({ c }: { c: CardData }) {
  return (
    <Link
      href={c.href}
      scroll={false}
      className={`anim-slide block rounded-2xl border bg-paper p-3.5 shadow-[0_1px_2px_rgb(30_26_22/.04)] transition-shadow hover:shadow-md focus-visible:shadow-md ${c.overdue ? "border-coral/40" : "border-line"}`}
      data-testid="creator-card"
      data-invite={c.inviteId}
      data-status={c.status.key}
    >
      <div className="flex items-start gap-3">
        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-leaf-soft font-display text-sm font-semibold text-leaf" aria-hidden="true">
          {initialsOf(c.name)}
        </span>
        <div className="min-w-0 flex-1">
          <div className="truncate font-semibold text-ink" title={c.name}>{c.name}</div>
          <div className="truncate text-[11px] text-ink-soft">{c.inviteId}{c.niche ? ` · ${c.niche}` : ""}</div>
        </div>
      </div>
      <div className="mt-2">
        <span className="tabular inline-block rounded-full bg-cream px-2.5 py-0.5 text-xs font-semibold text-ink">{c.feeChip}</span>
      </div>
      <div className="mt-2.5 flex items-center justify-between gap-2">
        <StatusPill status={c.status.key} label={c.status.label} />
        <span className="truncate text-[11px] text-ink-soft">{c.overdue ? "Overdue post" : c.timeLine}</span>
      </div>
      <div className="mt-1.5 truncate text-xs text-ink-soft">{c.nextStep ?? c.status.sub}</div>
    </Link>
  );
}
