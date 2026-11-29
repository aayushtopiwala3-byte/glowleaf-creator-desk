// V3 §4.3-4 Creator drawer: the conversation as chat bubbles, a plain "What happened" story on top, and the
// full audit trail (rule, AI reading, verified quotes, guard checks) folded under "Details".

import { formatDeadline, formatInr } from "@/lib/format";
import { founderStatus, initialsOf, istWhen, type Resolution } from "@/lib/ui/copy";
import { storyFor } from "@/lib/ui/story";
import type { InvRow, RunRow } from "@/lib/ui/data";
import type { messages, decisions, escalations, postDeal } from "@/lib/db/schema";
import { CREATOR_KINDS, type OutKind } from "@/lib/email/guard";
import { StatusPill } from "../ui";
import { DecideButtons } from "../DecideButtons";
import { InvitationDetails } from "../InvitationDetails";
import { PostDealTracker } from "./PostDealTracker";
import { DrawerShell } from "./DrawerShell";

type Msg = typeof messages.$inferSelect;
type Dec = typeof decisions.$inferSelect;

const DELIVERY: Record<string, string> = { sent: "Sent", simulated: "Simulated (no real email)", queued: "Sending…", sending: "Sending…", failed: "Couldn't send", blocked: "Held back by a safety check", bounced: "Bounced" };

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
}) {
  const { run, inv, msgs, decs, escalation, resolution } = props;
  const status = founderStatus(inv, resolution);
  const first = inv.creatorName.split(" ")[0];
  const story = storyFor(inv, decs, resolution ? { decision: resolution.decision, note: resolution.note ?? null } : null);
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
          <p className="mt-2 text-xs text-ink-soft">
            Decided by {resolution.decidedBy ?? "Brand manager"} · {istWhen(resolution.decidedAt)}
            {resolution.note ? ` · “${resolution.note}”` : ""}
          </p>
        )}
      </section>

      {escalation && escalation.status === "open" && !resolution && (
        <section className="mt-4 rounded-[20px] bg-coral-bg/50 p-4 ring-1 ring-coral/20" aria-label="Your decision">
          <h3 className="label">Your call</h3>
          {!escalation.quote.startsWith("(no creator words") && <blockquote className="mt-2 font-display text-lg italic text-ink">“{escalation.quote}”</blockquote>}
          <DecideButtons escalationId={escalation.id} inviteId={inv.inviteId} creatorName={inv.creatorName} creatorEmail={inv.creatorEmail} campaign={inv.campaign} topic={status.sub.replace(/^Asked about /, "")} practice={run.mode === "sandbox"} />
        </section>
      )}

      {inv.finalStatus === "CONFIRMED" && (
        <section className="mt-4" aria-label="After the yes">
          <PostDealTracker invitationId={inv.id} postDeadline={inv.postDeadline} reviewWindowDays={props.reviewWindowDays} initial={props.post ? { productSentAt: props.post.productSentAt?.toISOString() ?? null, postedAt: props.post.postedAt?.toISOString() ?? null, postUrl: props.post.postUrl, paidAt: props.post.paidAt?.toISOString() ?? null } : null} />
        </section>
      )}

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
                      {m.status === "ignored" ? " · auto-reply, ignored" : m.status === "late" ? " · after it was settled" : ""}
                    </div>
                    <p className="mt-1 whitespace-pre-wrap text-sm text-ink">{m.cleanedText || m.bodyText || "(empty reply)"}</p>
                  </div>
                </li>
              );
            }
            if (m.kind === "escalation") {
              return (
                <li key={m.id} className="text-center text-xs text-ink-soft">
                  We flagged this to you · “{m.subject}” · {istWhen(m.createdAt)}
                </li>
              );
            }
            if (!CREATOR_KINDS.includes(m.kind as OutKind)) return null;
            return (
              <li key={m.id} className="flex justify-end">
                <div className={`max-w-[85%] rounded-[18px] rounded-br-md px-4 py-3 ${m.status === "blocked" || m.status === "failed" ? "bg-coral-bg ring-1 ring-coral/30" : "bg-leaf-soft"}`}>
                  <div className="text-[11px] font-semibold text-leaf">
                    {m.kind === "decision_reply" ? "Your reply" : "Us"} · {istWhen(m.createdAt)} · {DELIVERY[m.status] ?? m.status}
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
        <summary className="cursor-pointer list-none font-semibold text-ink">
          Details <span className="text-sm font-normal text-ink-soft">— the rule that fired, the AI&apos;s reading and the safety checks</span>
        </summary>
        <div className="mt-4">
          <InvitationDetails runId={run.id} inviteId={inv.inviteId} />
        </div>
      </details>
    </DrawerShell>
  );
}
