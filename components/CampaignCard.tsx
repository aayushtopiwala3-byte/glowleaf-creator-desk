import Link from "next/link";
import { formatInr } from "@/lib/format";
import { istTime, istWhen, plural, relative } from "@/lib/ui/copy";
import type { CampaignSummary } from "@/lib/ui/data";
import { runNow } from "@/lib/jobs/context";
import { GlowRing } from "./GlowRing";
import { MoneyBar } from "./MoneyBar";
import { CampaignPill } from "./ui";

export function CampaignCard({ c }: { c: CampaignSummary }) {
  const live = c.run.status === "ACTIVE";
  const now = runNow(c.run);
  const when = live && c.run.deadlineAt ? `Wraps up by ${istTime(new Date(c.run.deadlineAt.getTime() - c.run.sandboxClockOffsetMin * 60000))} · ${relative(c.run.deadlineAt, now)}` : c.run.status === "COMPLETE" ? `Wrapped ${istWhen(c.run.completedAt ?? c.run.uploadedAt)}` : `Uploaded ${istWhen(c.run.uploadedAt)}`;
  return (
    <Link href={`/campaigns/${c.run.id}`} className="card anim-rise group flex flex-col gap-4 p-5 transition-shadow hover:shadow-lg" data-testid="campaign-card">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <CampaignPill status={c.run.status} practice={c.practice} />
          <h3 className="mt-2 truncate font-display text-lg font-semibold text-ink group-hover:text-leaf">{c.name}</h3>
          <p className="mt-0.5 text-xs text-ink-soft">{when}</p>
          <p className="tabular mt-0.5 text-xs text-ink-soft" data-testid="campaign-meta">
            {istWhen(c.run.uploadedAt)} · {plural(c.counts.total, "creator")}
          </p>
        </div>
        {c.run.status !== "REJECTED" && <GlowRing done={c.accounted} total={c.counts.total} live={live} size={76} />}
      </div>
      {c.run.status === "REJECTED" ? (
        <p className="text-sm text-coral">Nothing was sent — the file needed fixes.</p>
      ) : (
        <>
          <div className="tabular flex flex-wrap gap-x-4 gap-y-1 text-sm text-ink-soft">
            <span>
              <b className="text-ink">{c.counts.CONFIRMED}</b> locked
            </span>
            <span>{formatInr(c.money.committed)} committed</span>
            {c.needsYou > 0 && <span className="font-semibold text-coral">{plural(c.needsYou, "needs you", "need you")}</span>}
          </div>
          <MoneyBar money={c.money} compact />
        </>
      )}
    </Link>
  );
}
