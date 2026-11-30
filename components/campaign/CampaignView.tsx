// V3 §5.4 Campaign page — shared by /campaigns/{id} (canonical) and the legacy /runs/{id}; the creator
// drawer opens from ?creator=INV-xxx or the legacy /runs/{id}/inv/{inviteId}.
// Contract (§0.1): data-testid="run-status" on the status pill, "summary-text" on the exact summary
// block, "upload-result" after an upload (?uploaded=1) and on rejected runs.

import Link from "next/link";
import { notFound } from "next/navigation";
import { and, asc, desc, eq, inArray, isNull } from "drizzle-orm";
import { getDb } from "@/lib/db/client";
import { decisions, escalationResolutions, escalations, invitations, messages, postDeal, runCreators, runs, summaries, suppression } from "@/lib/db/schema";
import { maybeTick, summaryLines } from "@/lib/jobs/tick";
import { runNow } from "@/lib/jobs/context";
import { rowToState } from "@/lib/jobs/apply";
import { nextTimer } from "@/lib/engine/tick";
import { computeCounts } from "@/lib/counts";
import { getSettings } from "@/lib/settings";
import type { RunSettings } from "@/lib/settings-defaults";
import type { Issue } from "@/lib/roster/types";
import { isReservedDomain } from "@/lib/email/reserved";
import { formatInr } from "@/lib/format";
import { feeChip, founderStatus, istTime, istWhen, relative, type Resolution } from "@/lib/ui/copy";
import { moneyFor, needsYou, runName } from "@/lib/ui/data";
import { GlowRing } from "../GlowRing";
import { MoneyBar } from "../MoneyBar";
import { DecisionCard } from "../DecisionCard";
import { IssueList, TidyUpList } from "../IssueList";
import { deliveryTag, invitesHeadline, PRACTICE_NOTE, previewLine, SUMMARY_LEGEND, TEST_ADDRESS_NOTE, TEST_ADDRESSES_NOTE } from "@/lib/copy";
import { CampaignPill, Card, Stat } from "../ui";
import { InvitationTable, type InvView } from "../InvitationTable";
import { StatusBoard } from "./StatusBoard";
import type { CardData } from "./CreatorCard";
import { CreatorDrawer } from "./CreatorDrawer";
import { LiveUpdates } from "./LiveUpdates";
import { BudgetForm } from "./BudgetForm";
import { PracticeControls } from "./PracticeControls";
import { RunAgain } from "./RunAgain";

export interface CampaignViewProps {
  runId: string;
  searchParams: { uploaded?: string; view?: string; creator?: string };
  /** Legacy /runs/{id} links keep their own base so the drawer closes back to the same URL. */
  base: "/campaigns" | "/runs";
  creatorFromPath?: string;
}

export async function CampaignView({ runId, searchParams: sp, base, creatorFromPath }: CampaignViewProps) {
  const db = await getDb();
  const exists = (await db.select({ id: runs.id }).from(runs).where(eq(runs.id, runId)))[0];
  if (!exists) notFound();
  await maybeTick(db, runId);
  const run = (await db.select().from(runs).where(eq(runs.id, runId)))[0];
  const rows = await db.select().from(invitations).where(eq(invitations.runId, runId)).orderBy(asc(invitations.sheetOrder));
  const name = runName(run, rows);
  const practice = run.mode === "sandbox";
  const selfHref = `${base}/${run.id}`;

  if (run.status === "REJECTED") {
    const errors = run.errors as Issue[];
    const notified = run.managerNotified as string[];
    return (
      <div className="mx-auto max-w-3xl space-y-6">
        <div>
          <Link href="/campaigns" className="text-sm text-ink-soft hover:text-ink">← Campaigns</Link>
          <div className="mt-2 flex flex-wrap items-center gap-3">
            <h1 className="font-display text-3xl font-semibold">{name}</h1>
            <span data-testid="run-status" data-status="REJECTED">
              <CampaignPill status="REJECTED" />
            </span>
          </div>
          <p className="mt-1 text-sm text-ink-soft">Uploaded {istWhen(run.uploadedAt)} · source file {run.fileName}</p>
        </div>
        <div data-testid="upload-result" data-accepted="false" className="rounded-[20px] border border-coral/25 bg-coral-bg p-5">
          <div className="font-display text-xl font-semibold text-coral">Rejected — nothing was sent to creators</div>
          <p className="mt-1 text-sm text-ink">
            Fix {errors.length === 1 ? "this" : `these ${errors.length} things`} and upload again.{" "}
            {notified.length ? `We emailed the same list to ${notified.join(", ")}.` : "There was no valid manager email in the file, so this list is shown here only."}
          </p>
        </div>
        <Card title="What to fix">
          <IssueList issues={errors} />
        </Card>
        <Link href="/campaigns/new" className="btn btn-primary">Upload a fixed file</Link>
      </div>
    );
  }

  const settings = run.settingsSnapshot as RunSettings;
  const app = await getSettings(db);
  const now = runNow(run);
  const offsetMs = run.sandboxClockOffsetMin * 60000;
  const realDeadline = run.deadlineAt ? new Date(run.deadlineAt.getTime() - offsetMs) : null;
  const ids = rows.map((r) => r.id);
  const [decs, inbound, esc, res, sums, summary, needs] = await Promise.all([
    ids.length ? db.select().from(decisions).where(eq(decisions.runId, runId)).orderBy(asc(decisions.createdAt)) : Promise.resolve([]),
    db.select({ inv: messages.invitationId, at: messages.createdAt, readAt: messages.readAt }).from(messages).where(and(eq(messages.runId, runId), eq(messages.direction, "in"))),
    db.select().from(escalations).where(eq(escalations.runId, runId)),
    ids.length ? db.select().from(escalationResolutions).where(inArray(escalationResolutions.invitationId, ids)) : Promise.resolve([]),
    db.select().from(summaries).where(eq(summaries.runId, runId)),
    summaryLines(db, runId),
    needsYou(db, { runId }),
  ]);
  const resByInv = new Map(res.map((r) => [r.invitationId, r]));
  const counts = computeCounts(rows, run.status);
  // Run it again (§6.6): who asked not to be emailed starts unticked.
  const optedOut = new Set(
    !practice && run.status === "COMPLETE" && rows.length
      ? (await db.select({ e: suppression.email }).from(suppression).where(and(isNull(suppression.liftedAt), inArray(suppression.email, [...new Set(rows.map((r) => r.creatorEmail.toLowerCase()))])))).map((x) => x.e.toLowerCase())
      : [],
  );
  const accounted = counts.total - counts.open;
  const money = moneyFor(rows, run.budget ?? null);
  const posts = ids.length ? await db.select().from(postDeal).where(inArray(postDeal.invitationId, ids)) : [];
  const postByInv = new Map(posts.map((p) => [p.invitationId, p]));
  const niches = new Map((await db.select({ id: runCreators.id, niche: runCreators.niche }).from(runCreators).where(eq(runCreators.runId, runId))).map((x) => [x.id, x.niche]));

  const askedFee = (invId: string): number | null => {
    for (let i = decs.length - 1; i >= 0; i--) {
      const d = decs[i];
      if (d.invitationId !== invId) continue;
      const f = (d.inputs as { fees?: { value: number }[] } | null)?.fees;
      if (f && f.length === 1) return f[0].value;
    }
    return null;
  };
  const lastReply = (invId: string) => inbound.filter((m) => m.inv === invId).map((m) => m.at).sort((a, b) => b.getTime() - a.getTime())[0] ?? null;
  const viewSuffix = sp.view === "list" ? "?view=list&" : "?";
  const cards: CardData[] = rows.map((r) => {
    const resolution: Resolution | null = resByInv.get(r.id) ? { decision: resByInv.get(r.id)!.decision, decidedAt: resByInv.get(r.id)!.decidedAt, note: resByInv.get(r.id)!.note } : null;
    const status = founderStatus(r, resolution);
    const t = run.deadlineAt ? nextTimer(rowToState(r), settings, run.deadlineAt) : null;
    const replied = lastReply(r.id);
    const timeLine = t ? (t.what === "reminder" ? `nudge ${relative(t.at, now)}` : t.what === "no_response" ? `wrap-up ${relative(t.at, now)}` : `window closes ${relative(t.at, now)}`) : replied ? `replied ${relative(new Date(replied.getTime() + offsetMs), now)}` : `updated ${relative(new Date(r.lastActivityAt.getTime()), now)}`;
    const post = postByInv.get(r.id);
    const overdue = r.finalStatus === "CONFIRMED" && !post?.postedAt && wallClockMs() > new Date(`${r.postDeadline}T23:59:59+05:30`).getTime();
    const nextStep = r.finalStatus === "CONFIRMED" ? (!post?.productSentAt ? "Next: send the product" : !post.postedAt ? "Next: wait for the post" : !post.paidAt ? "Next: pay" : "All done") : null;
    return { inviteId: r.inviteId, name: r.creatorName, niche: niches.get(r.runCreatorId) ?? "", status, feeChip: feeChip(r, askedFee(r.id)), timeLine, href: `${selfHref}${viewSuffix}creator=${encodeURIComponent(r.inviteId)}`, overdue, nextStep };
  });

  // Drawer
  const drawerId = creatorFromPath ?? sp.creator;
  const drawerInv = drawerId ? rows.find((r) => r.inviteId === drawerId) : undefined;
  let drawer: React.ReactNode = null;
  if (drawerInv) {
    const msgs = await db.select().from(messages).where(eq(messages.invitationId, drawerInv.id)).orderBy(asc(messages.createdAt));
    await db.update(messages).set({ readAt: new Date() }).where(and(eq(messages.invitationId, drawerInv.id), eq(messages.direction, "in"), isNull(messages.readAt)));
    const r = resByInv.get(drawerInv.id);
    drawer = (
      <CreatorDrawer
        run={run}
        inv={drawerInv}
        msgs={msgs}
        decs={decs.filter((d) => d.invitationId === drawerInv.id)}
        escalation={esc.find((e) => e.invitationId === drawerInv.id) ?? null}
        resolution={r ? { decision: r.decision, decidedAt: r.decidedAt, note: r.note, decidedBy: r.decidedBy } : null}
        post={postByInv.get(drawerInv.id) ?? null}
        reviewWindowDays={app.review_window_days}
        closeHref={sp.view === "list" ? `${selfHref}?view=list` : selfHref}
        summarySent={sums.length > 0}
      />
    );
  }

  const outs = await db.select({ kind: messages.kind, to: messages.toAddr, status: messages.status, statusDetail: messages.statusDetail, sentAt: messages.sentAt, createdAt: messages.createdAt }).from(messages).where(and(eq(messages.runId, runId), eq(messages.direction, "out"))).orderBy(desc(messages.createdAt));
  const inviteMsgs = outs.filter((m) => m.kind === "invite" && m.status !== "blocked");
  const testNote = practice ? PRACTICE_NOTE : inviteMsgs.length && inviteMsgs.every((m) => isReservedDomain(m.to)) ? (inviteMsgs.length === 1 ? TEST_ADDRESS_NOTE : TEST_ADDRESSES_NOTE) : "";
  const summaryMsgs = outs.filter((m) => m.kind === "summary");
  const live = run.status === "ACTIVE";
  const view: InvView[] = rows.map((r, i) => ({
    inviteId: r.inviteId,
    creatorName: r.creatorName,
    creatorEmail: r.creatorEmail,
    managerEmail: r.managerEmail,
    state: r.state,
    finalStatus: r.finalStatus,
    finalReason: r.finalReason,
    agreedFee: r.agreedFee,
    standardFee: r.standardFee,
    maxFee: r.maxFee,
    currentOffer: r.currentOffer,
    lateReply: r.lateReply,
    bounced: r.bounced,
    lastActivityAt: r.lastActivityAt.toISOString(),
    sheetOrder: r.sheetOrder,
    next: run.deadlineAt ? (() => {
      const t = nextTimer(rowToState(r), settings, run.deadlineAt!);
      return t ? { what: t.what, at: t.at.toISOString() } : null;
    })() : null,
    lastEmailStatus: null,
    founder: cards[i].status,
    href: cards[i].href.replace("?view=list&", "?view=list&"),
  }));

  return (
    <div className="space-y-6">
      {practice && <div className="rounded-full bg-apricot-soft px-4 py-1.5 text-center text-sm font-semibold text-ink" data-testid="practice-ribbon">Practice — no real emails</div>}
      {run.source === "test" && <div className="rounded-full bg-mist-bg px-4 py-1.5 text-center text-sm font-semibold text-mist" data-testid="test-ribbon">Automated test — created by the app&apos;s own checks, hidden from your pages</div>}
      <header className="flex flex-wrap items-start justify-between gap-5">
        <div className="min-w-0">
          <Link href="/campaigns" className="text-sm text-ink-soft hover:text-ink">← Campaigns</Link>
          <h1 className="mt-2 font-display text-3xl font-semibold text-ink sm:text-4xl" data-testid="campaign-title">{name}</h1>
          <div className="mt-2 flex flex-wrap items-center gap-3">
            <span data-testid="run-status" data-status={run.status}>
              <CampaignPill status={run.status} practice={practice} />
            </span>
            <span className="text-sm text-ink-soft">
              Uploaded {istTime(run.uploadedAt)}
              {live && realDeadline ? <> · <span title={`${istWhen(realDeadline)} IST`}>you&apos;ll get the summary by {istTime(realDeadline)} ({relative(run.deadlineAt!, now)})</span></> : run.completedAt ? ` · wrapped ${istWhen(run.completedAt)}` : ""}
            </span>
            <LiveUpdates runId={run.id} active={live} />
          </div>
        </div>
        <GlowRing done={accounted} total={counts.total} live={live} size={128} />
      </header>

      {sp.uploaded && (
        <div data-testid="upload-result" data-accepted="true" className="anim-rise rounded-[20px] border border-leaf/25 bg-leaf-soft p-4">
          <div className="font-display text-xl font-semibold text-leaf">{invitesHeadline(inviteMsgs.length)}</div>
          <p className="text-sm text-ink">
            We&apos;ll nudge silent creators after {settings.reminderAfterMin} minutes{realDeadline ? ` and send your summary by ${istTime(realDeadline)}` : ""}.
          </p>
          <p className="mt-0.5 text-xs text-ink-soft">
            Accepted — {inviteMsgs.length} invitation{inviteMsgs.length === 1 ? "" : "s"} sent. {testNote}
          </p>
          {(run.warnings as Issue[]).length > 0 && (
            <div className="mt-2">
              <TidyUpList warnings={run.warnings as Issue[]} />
            </div>
          )}
        </div>
      )}

      {needs.length > 0 && (
        <section aria-labelledby="needs-title">
          <h2 id="needs-title" className="mb-3 font-display text-xl font-semibold">Needs you</h2>
          <div className="grid gap-4 lg:grid-cols-2">
            {needs.map((n) => (
              <DecisionCard key={n.escalation.id} item={n} showCampaign={false} />
            ))}
          </div>
        </section>
      )}

      {practice && live && (
        <PracticeControls runId={run.id} creators={rows.filter((r) => !r.finalStatus).map((r) => ({ inviteId: r.inviteId, name: r.creatorName }))} />
      )}

      <section aria-labelledby="board-title">
        <div className="mb-3 flex flex-wrap items-end justify-between gap-2">
          <h2 id="board-title" className="font-display text-xl font-semibold">Creators</h2>
          <div className="flex rounded-full bg-paper p-1 ring-1 ring-line" role="group" aria-label="View">
            <Link href={selfHref} scroll={false} aria-current={sp.view !== "list" ? "true" : undefined} className={`rounded-full px-3 py-1 text-sm ${sp.view !== "list" ? "bg-ink text-white" : "text-ink-soft"}`}>
              Board
            </Link>
            <Link href={`${selfHref}?view=list`} scroll={false} aria-current={sp.view === "list" ? "true" : undefined} className={`rounded-full px-3 py-1 text-sm ${sp.view === "list" ? "bg-ink text-white" : "text-ink-soft"}`}>
              List
            </Link>
          </div>
        </div>
        {sp.view === "list" ? <InvitationTable runId={run.id} rows={view} offsetMs={offsetMs} /> : <StatusBoard cards={cards} />}
      </section>

      <div className="grid gap-5 lg:grid-cols-2">
        <Card title="Money" subtitle="Every fee is decided by code, inside each creator's approved maximum.">
          <MoneyBar money={money} />
          <div className="tabular mt-4 grid grid-cols-2 gap-2 sm:grid-cols-3">
            <Stat label="Locked" value={formatInr(money.committed)} tone="good" />
            <Stat label="Best case" value={formatInr(money.best)} hint="open creators at standard" />
            <Stat label="Worst case" value={formatInr(money.worst)} hint="open creators at max" />
          </div>
          {money.overBudgetWorst > 0 && (
            <p className="mt-3 rounded-xl bg-honey-bg px-3 py-2 text-sm text-honey" role="status">
              If everyone still open says yes at max, you&apos;d be {formatInr(money.overBudgetWorst)} over budget.
            </p>
          )}
          <div className="mt-4">
            <BudgetForm runId={run.id} budget={run.budget ?? null} />
          </div>
          <p className="mt-3 text-xs text-ink-soft">Deals above an approved max: <b className="text-ink">{counts.aboveMax}</b> — enforced by code.</p>
        </Card>

        <Card
          title="Summary"
          subtitle={summary.final ? "Sent — one email per manager, subject “Creator outreach summary”." : "We'll email this once every creator is locked or accounted for."}
          right={<span className={`rounded-full px-3 py-1 text-xs font-semibold ${summary.final ? "bg-leaf-soft text-leaf" : "bg-cream text-ink-soft ring-1 ring-line"}`}>{summary.final ? "Sent" : "Not yet"}</span>}
        >
          <div className="label mb-1.5">Exactly what we email you</div>
          <pre data-testid="summary-text" data-final={summary.final ? "true" : "false"} className="mono overflow-x-auto rounded-2xl bg-ink p-4 text-sm leading-relaxed text-cream">
            {(summary.final ? summary.lines : summary.lines.map(previewLine)).join("\n")}
          </pre>
          <p className="mt-2 text-xs text-ink-soft" data-testid="summary-legend">{SUMMARY_LEGEND}</p>
          {summaryMsgs.length > 0 && (
            <ul className="mt-2 space-y-0.5 text-xs text-ink-soft">
              {summaryMsgs.map((m, i) => (
                <li key={i}>
                  To {m.to} · {deliveryTag(m.status, { testAddress: isReservedDomain(m.to), practice })} · {istWhen(m.sentAt ?? m.createdAt)}
                </li>
              ))}
            </ul>
          )}
          {!summary.final && <p className="mt-1 text-xs text-ink-soft">“Still talking” only appears in this preview. The email uses the four final words above.</p>}
          <p className="mt-1 text-xs text-ink-soft">
            Also at{" "}
            <a className="link mono" href={`/api/runs/${run.id}/summary`}>
              /api/runs/{run.id.slice(0, 8)}…/summary
            </a>
          </p>
          {sums.length > 0 && <span className="sr-only">{sums.length} summary sent</span>}
        </Card>
      </div>

      {!practice && run.status === "COMPLETE" && (
        <Card title="Run it again" subtitle="Same creators, fees and deliverables — choose who to invite and a new posting deadline.">
          <RunAgain
            runId={run.id}
            creators={rows.map((r) => ({ inviteId: r.inviteId, name: r.creatorName, outcome: founderStatus(r).label.toLowerCase(), optedOut: optedOut.has(r.creatorEmail.toLowerCase()) }))}
            defaultDeadline={rerunDates().defaultDeadline}
            minDeadline={rerunDates().minDeadline}
          />
        </Card>
      )}

      <details className="card p-5" data-testid="campaign-details">
        <summary className="cursor-pointer list-none font-display text-lg font-semibold">Details</summary>
        <div className="mt-4 space-y-4 text-sm text-ink-soft">
          <p>
            Source file <b className="text-ink">{run.fileName}</b> · uploaded {istWhen(run.uploadedAt)} IST · {practice ? "practice campaign — nothing is emailed" : "live campaign"}.
          </p>
          <p>
            We nudge a creator after {settings.reminderAfterMin} minutes of silence, mark them “no reply” {settings.noResponseAfterMin} minutes after that, and wrap the campaign up within {settings.runDeadlineMin} minutes of the upload. Counter-offers {settings.counterEnabled ? "are on (once, at max)" : "are off"}; AI reading {settings.aiEnabled ? "is on" : "is off (rules only)"}.
          </p>
          <p>AI spend for this campaign: ${run.aiCostUsd.toFixed(4)}{run.aiCeilingHit ? " — cap reached, now read by rules" : ""}.</p>
          {(run.warnings as Issue[]).length > 0 && (
            <div>
              <div className="label mb-2">Your file</div>
              <TidyUpList warnings={run.warnings as Issue[]} />
            </div>
          )}
          <p>
            <Link className="link" href={`/outbox?run=${run.id}`}>All emails for this campaign (raw)</Link>
          </p>
        </div>
      </details>
      {drawer}
    </div>
  );
}

/** YYYY-MM-DD in IST (for date inputs). */
function isoDay(ms: number): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(ms));
}

/** Run it again: default posting deadline three weeks out; earliest tomorrow (IST). */
function rerunDates(now = new Date()): { defaultDeadline: string; minDeadline: string } {
  return { defaultDeadline: isoDay(now.getTime() + 21 * 86400000), minDeadline: isoDay(now.getTime() + 86400000) };
}

/** Real time (posting deadlines are real dates, even in practice campaigns). */
function wallClockMs(): number {
  return Date.now();
}
