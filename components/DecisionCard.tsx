// V3 §4.3-6 Decision card ("Needs you"): who, their exact words, the fee situation in one line, and
// the one-tap decision (Approve / Decline politely / I'll reply myself).

import Link from "next/link";
import { formatDeadline, formatInr } from "@/lib/format";
import { initialsOf, istWhen, topicFromReason } from "@/lib/ui/copy";
import type { NeedsYouItem } from "@/lib/ui/data";
import { DecideButtons } from "./DecideButtons";
import { StatusPill } from "./ui";

export function DecisionCard({ item, showCampaign = true }: { item: NeedsYouItem; showCampaign?: boolean }) {
  const { escalation: e, inv, run } = item;
  const guard = e.quote.startsWith("(no creator words");
  const topic = guard ? "a safety check" : topicFromReason(inv.escalationReason ?? inv.finalReason);
  return (
    <article className="card anim-rise border-coral/20 p-5" data-testid="decision-card">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-center gap-3">
          <span className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-coral-bg font-display font-semibold text-coral">{initialsOf(inv.creatorName)}</span>
          <div>
            <div className="font-semibold text-ink">
              {inv.creatorName} <span className="text-xs font-normal text-ink-soft">{inv.inviteId}</span>
            </div>
            <div className="text-xs text-ink-soft">
              {showCampaign && (
                <>
                  <Link className="hover:text-leaf hover:underline" href={`/campaigns/${run.id}`}>
                    {item.campaign}
                  </Link>{" "}
                  ·{" "}
                </>
              )}
              {istWhen(e.createdAt)}
            </div>
          </div>
        </div>
        <StatusPill status="needs" label={guard ? "Needs you: safety check" : `Needs you: ${topic}`} />
      </div>
      {guard ? (
        <p className="mt-3 text-sm text-ink">A safety check stopped an email to {inv.creatorName.split(" ")[0]}, so we paused this creator for you. {e.feeContext}</p>
      ) : (
        <blockquote className="mt-3 rounded-2xl bg-cream px-4 py-3 font-display text-[17px] italic leading-snug text-ink">“{e.quote}”</blockquote>
      )}
      <p className="tabular mt-3 text-sm text-ink-soft">
        Offered {formatInr(inv.standardFee)} · your max {formatInr(inv.maxFee)} · {inv.deliverables}, posting by {formatDeadline(inv.postDeadline)}
      </p>
      <p className="mt-1 text-xs text-ink-soft">We haven&apos;t agreed or refused — we sent {inv.creatorName.split(" ")[0]} a neutral note saying you&apos;ll reply.</p>
      <DecideButtons
        escalationId={e.id}
        inviteId={inv.inviteId}
        creatorName={inv.creatorName}
        creatorEmail={inv.creatorEmail}
        campaign={inv.campaign}
        topic={topic}
        practice={run.mode === "sandbox"}
        drawerHref={`/campaigns/${run.id}?creator=${encodeURIComponent(inv.inviteId)}`}
      />
    </article>
  );
}
