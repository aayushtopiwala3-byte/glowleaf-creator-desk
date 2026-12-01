// V3 §4.3-4 / V4 §2 Creator drawer: a plain "What happened" story on top, the conversation as chat bubbles,
// and "Why this happened" (what we read, who read it, what decided it, safety checks) folded below — all in
// plain English. The technical log lives under Under the hood.

import { formatDeadline, formatInr } from "@/lib/format";
import { founderStatus, initialsOf, istWhen, type Resolution } from "@/lib/ui/copy";
import { storyFor } from "@/lib/ui/story";
import type { InvRow, RunRow } from "@/lib/ui/data";
import type { messages, decisions, escalations, postDeal } from "@/lib/db/schema";
import { CREATOR_KINDS, type OutKind } from "@/lib/email/guard";
import { StatusPill } from "../ui";
import { DecideButtons } from "../DecideButtons";
import { WhyThisHappened } from "./WhyThisHappened";
import { PracticeReply } from "./PracticeReply";
import { deliveryTag, inviteBlockedSentence, LATE_REPLY, LATE_REPLY_ACKED, READING_REPLY, REPLY_WAITING, STALE_REPLY, resolutionNote, topicFromReason, WHY_TITLE } from "@/lib/copy";
import { isReservedDomain } from "@/lib/email/reserved";
import { PostDealTracker } from "./PostDealTracker";
import { DrawerShell } from "./DrawerShell";

type Msg = typeof messages.$inferSelect;
type Dec = typeof decisions.$inferSelect;


export function CreatorDrawer(props: {
  run: RunRow;
  inv: InvRow;
  msgs: Msg[];
  decs: Dec[];
  escalation: typeof escalations.$inferSelect | null;
  resolution: (Resolution & { decidedBy?: string }) | null;
  post: typeof postDeal.$inferSelect | null;
  reviewWindowDays: number;
  closeHref: string;
  summarySent?: boolean;
}) {
  const { run, inv, msgs, decs, escalation, resolution } = props;
  const status = founderStatus(inv, resolution);
  const first = inv.creatorName.split(" ")[0];
  const holdingNoteSent = msgs.some((m) => m.kind === "holding" && m.status !== "blocked" && m.status !== "failed");
  const firstLateId = msgs.find((m) => m.direction === "in" && m.status === "late")?.id ?? null;
  const lateAcked = msgs.some((m) => m.kind === "late_ack" && m.status !== "blocked" && m.status !== "failed");
  const story = storyFor(inv, decs, resolution ? { decision: resolution.decision, note: resolution.note ?? null } : null, { holdingNoteSent });
  const practice = run.mode === "sandbox";
  // §3: the invite itself was held because the file's own text named a fee above max.
  const inviteBlocked = !!escalation && escalation.quote.startsWith("(no creator words") && inv.outboundCount === 0;
  return (
    <DrawerShell closeHref={props.closeHref} title={`${inv.creatorName} — conversation`}>
      <header className="flex items-start gap-4">
        <span className="grid h-14 w-14 shrink-0 place-items-center rounded-full bg-leaf-soft font-display text-lg font-semibold text-leaf">{initialsOf(inv.creatorName)}</span>
        <div className="min-w-0">
          <h2 className="font-display text-2xl font-semibold text-ink">{inv.creatorName}</h2>
          <div className="mt-1 flex flex-wrap items-center gap-2">
            <StatusPill status={status.key} label={status.label} size="md" />
            <span className="text-sm text-ink-soft">{status.sub}</span>
          </div>
          <p className="mt-2 text-xs text-ink-soft">
            {inv.inviteId} · {inv.creatorEmail} · {inv.deliverables}, posting by {formatDeadline(inv.postDeadline)} · standard {formatInr(inv.standardFee)}, max {formatInr(inv.maxFee)}
          </p>
        </div>
      </header>

      <section className="mt-6 rounded-[20px] bg-paper p-4 ring-1 ring-line" aria-labelledby="what-happened">
        <h3 id="what-happened" className="label">What happened</h3>
        <p className="mt-2 text-[15px] leading-relaxed text-ink" data-testid="what-happened">
          {story.length ? story.join(" ") : "We haven't heard back yet."}
        </p>
        {resolution && (
          <p className="mt-2 text-xs text-ink-soft" data-testid="resolution-note">
            {resolutionNote(resolution.decision, first, topicFromReason(inv.escalationReason ?? inv.finalReason), !!props.summarySent)} · {istWhen(resolution.decidedAt)}
            {resolution.note ? ` · your note: “${resolution.note}”` : ""}
          </p>
        )}
      </section>

      {escalation && escalation.status === "open" && !resolution && (
        <section className="mt-4 rounded-[20px] bg-coral-bg/50 p-4 ring-1 ring-coral/20" aria-label="Your decision">
          <h3 className="label">Your call</h3>
          {inviteBlocked ? (
            <p className="mt-2 text-sm text-ink" data-testid="invite-blocked">{inviteBlockedSentence(escalation.feeContext, { name: inv.creatorName, max: inv.maxFee })}</p>
          ) : (
            !escalation.quote.startsWith("(no creator words") && <blockquote className="mt-2 font-display text-lg italic text-ink">“{escalation.quote}”</blockquote>
          )}
          <DecideButtons escalationId={escalation.id} inviteId={inv.inviteId} creatorName={inv.creatorName} creatorEmail={inv.creatorEmail} campaign={inv.campaign} topic={status.sub.replace(/^Asked about /, "")} practice={practice} variant={inviteBlocked ? "blocked" : "decide"} />
        </section>
      )}

      {inv.finalStatus === "CONFIRMED" && (
        <section className="mt-4" aria-label="After the yes">
          <PostDealTracker invitationId={inv.id} postDeadline={inv.postDeadline} reviewWindowDays={props.reviewWindowDays} initial={props.post ? { productSentAt: props.post.productSentAt?.toISOString() ?? null, postedAt: props.post.postedAt?.toISOString() ?? null, postUrl: props.post.postUrl, paidAt: props.post.paidAt?.toISOString() ?? null } : null} />
        </section>
      )}

      {practice && !inv.finalStatus && run.status === "ACTIVE" && <PracticeReply runId={run.id} inviteId={inv.inviteId} firstName={first} standardFee={inv.standardFee} maxFee={inv.maxFee} />}

      <section className="mt-6" aria-labelledby="conversation">
        <h3 id="conversation" className="label mb-3">Conversation</h3>
        <ol className="space-y-3" data-testid="conversation">
          {msgs.map((m) => {
            if (m.direction === "in") {
              return (
                <li key={m.id} className="flex justify-start">
                  <div className="max-w-[85%] rounded-[18px] rounded-bl-md bg-paper px-4 py-3 shadow-sm ring-1 ring-line">
                    <div className="text-[11px] font-semibold text-ink-soft">
                      {first} · {istWhen(m.createdAt)}
                      {m.status === "ignored" ? " · auto-reply, ignored" : ""}
                    </div>
                    <p className="mt-1 whitespace-pre-wrap text-sm text-ink">{m.cleanedText || m.bodyText || "(empty reply)"}</p>
                    {REPLY_WAITING.includes(m.status) && (
                      <p className="mt-2 text-xs font-medium text-honey" data-testid="reply-reading">
                        {READING_REPLY}
                      </p>
                    )}
                    {m.status === "skipped_stale" && <p className="mt-2 text-xs text-ink-soft">{STALE_REPLY}</p>}
                    {m.status === "late" && (
                      <p className="mt-2 text-xs font-medium text-ink-soft" data-testid="late-reply-label">
                        {m.id === firstLateId && lateAcked ? LATE_REPLY_ACKED : LATE_REPLY}
                      </p>
                    )}
                  </div>
                </li>
              );
            }
            if (m.kind === "escalation") {
              return (
                <li key={m.id} className="text-center text-xs text-ink-soft">
                  We emailed you about this · {istWhen(m.createdAt)}
                </li>
              );
            }
            if (!CREATOR_KINDS.includes(m.kind as OutKind)) return null;
            return (
              <li key={m.id} className="flex justify-end">
                <div className={`max-w-[85%] rounded-[18px] rounded-br-md px-4 py-3 ${m.status === "blocked" || m.status === "failed" ? "bg-coral-bg ring-1 ring-coral/30" : "bg-leaf-soft"}`}>
                  <div className="text-[11px] font-semibold text-leaf">
                    {m.kind === "decision_reply" ? "Your reply" : "Us"} · {istWhen(m.createdAt)} · {deliveryTag(m.status, { testAddress: isReservedDomain(m.toAddr), practice })}
                  </div>
                  <div className="mt-1 text-xs font-semibold text-ink">{m.subject}</div>
                  <p className="mt-1 whitespace-pre-wrap text-sm text-ink">{m.bodyText}</p>
                </div>
              </li>
            );
          })}
        </ol>
      </section>

      <details className="group mt-6 rounded-[20px] bg-paper p-4 ring-1 ring-line" data-testid="drawer-details">
        <summary className="cursor-pointer list-none font-semibold text-ink">{WHY_TITLE}</summary>
        <div className="mt-4">
          <WhyThisHappened inv={inv} practice={practice} runId={run.id} />
        </div>
      </details>
    </DrawerShell>
  );
}
