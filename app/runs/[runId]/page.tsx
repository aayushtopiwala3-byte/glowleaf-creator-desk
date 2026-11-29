import Link from "next/link";
import { notFound } from "next/navigation";
import { and, asc, desc, eq } from "drizzle-orm";
import { getDb } from "@/lib/db/client";
import { escalations, invitations, messages, runs, summaries } from "@/lib/db/schema";
import { computeCounts } from "@/lib/counts";
import { formatDeadline, formatInr, formatIst, humanDuration } from "@/lib/format";
import { maybeTick, summaryLines } from "@/lib/jobs/tick";
import { nextTimer } from "@/lib/engine/tick";
import { rowToState } from "@/lib/jobs/apply";
import { runNow } from "@/lib/jobs/context";
import type { RunSettings } from "@/lib/settings-defaults";
import type { Issue } from "@/lib/roster/types";
import { Badge, Banner, Card, Empty, Stat } from "@/components/ui";
import { isReservedDomain } from "@/lib/email/reserved";
import { AutoRefresh, Countdown } from "@/components/live";
import { InvitationTable, type InvView } from "@/components/InvitationTable";
import { IssueList } from "@/components/IssueList";

export const dynamic = "force-dynamic";

export default async function RunPage({ params, searchParams }: { params: Promise<{ runId: string }>; searchParams: Promise<{ uploaded?: string }> }) {
  const { runId } = await params;
  const sp = await searchParams;
  const db = await getDb();
  const exists = (await db.select({ id: runs.id }).from(runs).where(eq(runs.id, runId)))[0];
  if (!exists) notFound();
  await maybeTick(db, runId);
  const run = (await db.select().from(runs).where(eq(runs.id, runId)))[0];
  const s = run.settingsSnapshot as RunSettings;

  if (run.status === "REJECTED") {
    const errors = run.errors as Issue[];
    const warnings = run.warnings as Issue[];
    const notified = run.managerNotified as string[];
    const rej = await db.select().from(messages).where(and(eq(messages.runId, runId), eq(messages.kind, "rejection")));
    return (
      <div className="space-y-5">
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="text-xl font-semibold">{run.fileName}</h1>
          <span data-testid="run-status">
            <Badge>REJECTED</Badge>
          </span>
          <span className="text-sm text-stone-500">uploaded {formatIst(run.uploadedAt)}</span>
        </div>
        <div data-testid="upload-result" data-accepted="false" className="rounded-lg border border-red-300 bg-red-50 p-4">
          <div className="text-lg font-semibold text-red-900">Rejected — nothing was sent to creators</div>
          <div className="mt-1 text-sm text-red-900">
            {errors.length} problem{errors.length === 1 ? "" : "s"} found.{" "}
            {notified.length
              ? `The rejection notice was emailed to ${rej.map((m) => `${m.toAddr} (${m.status === "simulated" ? m.statusDetail : m.status})`).join(", ")}.`
              : "No valid manager email was found in the file, so this rejection is shown here only."}
          </div>
        </div>
        <Card title="What's wrong, and how to fix it">
          <IssueList issues={errors} />
        </Card>
        {warnings.length > 0 && (
          <Card title={`${warnings.length} warning(s)`} subtitle="Cosmetic issues that would have been auto-cleaned.">
            <IssueList issues={warnings} />
          </Card>
        )}
        <Link href="/" className="btn btn-primary">
          Upload a corrected file
        </Link>
      </div>
    );
  }

  const rows = await db.select().from(invitations).where(eq(invitations.runId, runId)).orderBy(asc(invitations.sheetOrder));
  const counts = computeCounts(rows, run.status);
  const now = runNow(run);
  const offsetMs = run.sandboxClockOffsetMin * 60000;
  const esc = await db.select().from(escalations).where(eq(escalations.runId, runId)).orderBy(asc(escalations.createdAt));
  const sums = await db.select().from(summaries).where(eq(summaries.runId, runId));
  const summary = await summaryLines(db, runId);
  const outs = await db.select().from(messages).where(and(eq(messages.runId, runId), eq(messages.direction, "out"))).orderBy(desc(messages.createdAt));
  const lastStatus = new Map<string, string>();
  for (const m of outs) if (m.invitationId && !lastStatus.has(m.invitationId) && ["failed", "blocked"].includes(m.status)) lastStatus.set(m.invitationId, m.status);
  const invById = new Map(rows.map((r) => [r.id, r]));
  const openEsc = esc.filter((e) => e.status === "open");
  const doneEsc = esc.filter((e) => e.status !== "open");
  const view: InvView[] = rows.map((r) => {
    const t = run.deadlineAt ? nextTimer(rowToState(r), s, run.deadlineAt) : null;
    return {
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
      next: t ? { what: t.what, at: t.at.toISOString() } : null,
      lastEmailStatus: lastStatus.get(r.id) ?? null,
    };
  });
  const firstSummary = sums.sort((a, b) => a.sentAt.getTime() - b.sentAt.getTime())[0];
  const elapsedEnd = run.completedAt ?? (firstSummary ? firstSummary.sentAt : null);
  const warnings = run.warnings as Issue[];
  const inviteMsgs = outs.filter((m) => m.kind === "invite" && m.status !== "blocked");
  const invitesSent = inviteMsgs.length;
  const simulatedNote = invitesSent && inviteMsgs.every((m) => isReservedDomain(m.toAddr)) ? " (simulated: reserved test domain)" : invitesSent && run.mode === "sandbox" ? " (simulated: sandbox)" : "";
  const summaryMsgs = outs.filter((m) => m.kind === "summary");

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-xl font-semibold">{run.fileName}</h1>
            <span data-testid="run-status" data-status={run.status}>
              <Badge>{run.status}</Badge>
            </span>
            <Badge tone={run.mode}>{run.isDemo ? "demo · sandbox" : run.mode}</Badge>
            <AutoRefresh active={run.status === "ACTIVE"} />
          </div>
          <div className="mt-1 text-sm text-stone-600">
            Uploaded {formatIst(run.uploadedAt)} ·{" "}
            {run.status === "ACTIVE" && run.deadlineAt ? (
              <>
                summary guaranteed within <Countdown at={run.deadlineAt.toISOString()} offsetMs={offsetMs} />
              </>
            ) : (
              <>completed {formatIst(run.completedAt)}</>
            )}
            {run.mode === "sandbox" && (
              <>
                {" "}
                · timers {s.reminderAfterMin}/{s.noResponseAfterMin}/{s.runDeadlineMin} min{run.sandboxClockOffsetMin ? ` · clock +${run.sandboxClockOffsetMin} min` : ""} ·{" "}
                <Link className="link" href={`/sandbox?run=${run.id}`}>
                  sandbox controls
                </Link>
              </>
            )}
          </div>
        </div>
      </div>

      {sp.uploaded && (
        <div data-testid="upload-result" data-accepted="true" className="rounded-lg border border-emerald-300 bg-emerald-50 p-3">
          <div className="font-semibold text-emerald-900">
            Accepted — {invitesSent} invitation{invitesSent === 1 ? "" : "s"} sent{simulatedNote}
          </div>
          {warnings.length > 0 && <div className="text-sm text-emerald-900">{warnings.length} warning(s) auto-cleaned — see below.</div>}
        </div>
      )}

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-6" data-testid="run-counts">
        <Stat label="Invitations" value={counts.total} />
        <Stat label="Confirmed" value={counts.CONFIRMED} tone="good" />
        <Stat label="Declined" value={counts.DECLINED} />
        <Stat label="No response" value={counts.NO_RESPONSE} tone={counts.NO_RESPONSE ? "warn" : "default"} />
        <Stat label="Escalated" value={counts.ESCALATED} tone={counts.ESCALATED ? "warn" : "default"} />
        <Stat label="In progress" value={counts.open} />
      </div>

      <Card title="Do this now" subtitle={openEsc.length ? "These invitations need your decision. The system has neither agreed nor refused — it's your call." : undefined}>
        {openEsc.length === 0 ? (
          <Empty>{esc.length ? "All escalations are marked handled." : "Nothing needs you right now. Escalations (exclusivity, ad usage, new terms) will appear here and in your inbox as ESCALATION [INV-…]."}</Empty>
        ) : (
          <div className="space-y-3">
            {openEsc.map((e) => {
              const inv = invById.get(e.invitationId)!;
              return (
                <div key={e.id} className="rounded-lg border border-violet-200 bg-violet-50/50 p-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <Link className="link mono font-semibold" href={`/runs/${run.id}/inv/${encodeURIComponent(inv.inviteId)}`}>
                      {inv.inviteId}
                    </Link>
                    <span className="font-medium">{inv.creatorName}</span>
                    <Badge tone="ESCALATED">{e.category.replace("_", " ")}</Badge>
                  </div>
                  {e.quote && !e.quote.startsWith("(no creator words") ? (
                    <blockquote className="mt-2 border-l-4 border-violet-300 pl-3 text-sm italic text-stone-800">“{e.quote}”</blockquote>
                  ) : (
                    <div className="mt-2 text-sm text-red-800">Blocked by the outbound guard: {e.feeContext}</div>
                  )}
                  <div className="mt-2 grid gap-1 text-xs text-stone-700 sm:grid-cols-2">
                    <div>
                      Fee: offered {formatInr(inv.standardFee)}, max {formatInr(inv.maxFee)} — {e.feeContext}
                    </div>
                    <div>
                      Deliverables: {inv.deliverables}, posting by {formatDeadline(inv.postDeadline)}
                    </div>
                    {e.aiSummary && <div className="sm:col-span-2">AI summary (not evidence): {e.aiSummary}</div>}
                  </div>
                  <form action={`/api/escalations/${e.id}/resolve`} method="post" className="mt-3 flex flex-wrap gap-2">
                    <input className="input max-w-md flex-1" name="note" placeholder="Note (what you'll do — e.g. replying to her directly)" />
                    <button className="btn btn-primary" type="submit">
                      I&apos;ll handle it — mark resolved
                    </button>
                  </form>
                </div>
              );
            })}
          </div>
        )}
        {doneEsc.length > 0 && (
          <details className="mt-3 text-sm">
            <summary className="cursor-pointer text-stone-600">{doneEsc.length} handled escalation(s)</summary>
            <ul className="mt-2 space-y-1">
              {doneEsc.map((e) => (
                <li key={e.id} className="text-stone-700">
                  <span className="mono">{invById.get(e.invitationId)?.inviteId}</span> — resolved by {e.resolvedBy} at {formatIst(e.resolvedAt)}
                  {e.resolvedNote ? `: “${e.resolvedNote}”` : ""}
                </li>
              ))}
            </ul>
          </details>
        )}
      </Card>

      <div className="grid gap-5 lg:grid-cols-2">
        <Card title="Money" subtitle="Every fee decision is made by code inside the approved maximum.">
          <div className="grid grid-cols-2 gap-2">
            <Stat label="Approved ceiling" value={formatInr(counts.ceiling)} hint="sum of max_fee for invited creators" />
            <Stat label="Committed" value={formatInr(counts.committed)} hint="sum of confirmed fees" tone="good" />
            <Stat label="Deals above approved max" value={counts.aboveMax} tone={counts.aboveMax ? "bad" : "good"} hint="enforced by code (baseline: ~1 in 4)" />
            <Stat label="At / above / below standard" value={`${counts.atStandard} / ${counts.aboveStandard} / ${counts.belowStandard}`} />
          </div>
        </Card>
        <Card title="Impact" subtitle="Baseline: about nine days to lock a campaign.">
          <div className="grid grid-cols-2 gap-2">
            <Stat label="Time since upload" value={humanDuration(now.getTime() - run.uploadedAt.getTime()).replace(" ago", "")} hint={run.mode === "sandbox" ? "run clock (sandbox)" : undefined} />
            <Stat label="Time to summary" value={elapsedEnd ? humanDuration(elapsedEnd.getTime() - run.uploadedAt.getTime()).replace(" ago", "") : "—"} hint="target ≤ 2 h" tone={elapsedEnd ? "good" : "default"} />
            <Stat label="Manager touches needed" value={counts.ESCALATED} hint="= escalations" />
            <Stat label="AI cost (this run)" value={`$${run.aiCostUsd.toFixed(4)}`} hint={run.aiCeilingHit ? "ceiling hit → rules-only" : `ceiling $${process.env.AI_COST_CEILING_USD ?? "0.50"}`} tone={run.aiCeilingHit ? "bad" : "default"} />
          </div>
        </Card>
      </div>

      <Card title="Invitations" subtitle="Each invitation is owned by the brand manager named in its row.">
        <InvitationTable runId={run.id} rows={view} offsetMs={offsetMs} />
      </Card>

      <Card
        title="Creator outreach summary"
        subtitle={summary.final ? `Sent — subject “Creator outreach summary”, one email per manager.` : "Preview — sent automatically once every invitation is confirmed or accounted for."}
        right={<Badge tone={summary.final ? "sent" : "queued"}>{summary.final ? "sent" : "not sent yet"}</Badge>}
      >
        <pre data-testid="summary-text" data-final={summary.final ? "true" : "false"} className="mono overflow-x-auto rounded-lg bg-stone-900 p-3 text-sm text-stone-100">
          {summary.lines.join("\n")}
        </pre>
        {summaryMsgs.length > 0 && (
          <ul className="mt-2 space-y-0.5 text-xs text-stone-600">
            {summaryMsgs.map((m) => (
              <li key={m.id}>
                To {m.toAddr}: <Badge tone={m.status}>{m.status}</Badge> {m.statusDetail && m.status !== "sent" ? `— ${m.statusDetail}` : ""} {formatIst(m.sentAt ?? m.createdAt)}
              </li>
            ))}
          </ul>
        )}
        <div className="mt-2 text-xs text-stone-500">
          API:{" "}
          <a className="link mono" href={`/api/runs/${run.id}/summary`}>
            /api/runs/{run.id}/summary
          </a>
        </div>
      </Card>

      {warnings.length > 0 && (
        <Card title={`${warnings.length} upload warning(s)`} subtitle="Auto-cleaned; nothing was blocked.">
          <details>
            <summary className="cursor-pointer text-sm text-stone-700">Show warnings</summary>
            <div className="mt-2">
              <IssueList issues={warnings} />
            </div>
          </details>
        </Card>
      )}
      {run.status === "COMPLETE" && <Banner tone="green">Every invitation is confirmed or accounted for. The summary has been sent.</Banner>}
    </div>
  );
}
