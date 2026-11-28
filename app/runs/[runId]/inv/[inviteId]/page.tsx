import Link from "next/link";
import { notFound } from "next/navigation";
import { and, asc, desc, eq, inArray } from "drizzle-orm";
import { getDb } from "@/lib/db/client";
import { decisions, escalations, invitations, messages, readingFeedback, replyReadings, runs } from "@/lib/db/schema";
import { formatDeadline, formatInr, formatIst } from "@/lib/format";
import { maybeTick } from "@/lib/jobs/tick";
import type { GuardResult } from "@/lib/email/guard";
import type { EngineReply } from "@/lib/engine/types";
import { Badge, Card, Empty } from "@/components/ui";
import { AutoRefresh } from "@/components/live";

export const dynamic = "force-dynamic";

const RULE_NAMES: Record<string, string> = {
  "R-01": "Invite at the standard fee",
  "R-02": "Auto-reply ignored",
  "R-03": "Opt-out: never email again",
  "R-04": "New term → manager's call (escalated)",
  "R-05": "Clear decline",
  "R-06": "Clear yes to the current offer",
  "R-07": "One firm fee within the approved max",
  "R-08": "Above max → counter once at max",
  "R-09": "Still above max / refuses max → polite no",
  "R-10": "Unclear → one clarification, then a no",
  "R-11": "One reminder",
  "R-12": "Silent after reminder → no response",
  "R-13": "Run window closed",
  D13: "Late reply (invitation already final)",
  "V-28": "Previously opted out",
  MANAGER: "Manager action",
};

const READER_LABEL: Record<string, string> = { ai: "AI (Gemini Flash), verified by the checker", rules: "Rules reader (deterministic)", rules_fallback: "Read by rules — AI unavailable" };

export default async function InvitationPage({ params }: { params: Promise<{ runId: string; inviteId: string }> }) {
  const { runId, inviteId: rawInvite } = await params;
  const inviteId = decodeURIComponent(rawInvite);
  const db = await getDb();
  const run = (await db.select().from(runs).where(eq(runs.id, runId)))[0];
  if (!run) notFound();
  await maybeTick(db, runId);
  const inv = (await db.select().from(invitations).where(and(eq(invitations.runId, runId), eq(invitations.inviteId, inviteId))))[0];
  if (!inv) notFound();
  const msgs = await db.select().from(messages).where(eq(messages.invitationId, inv.id)).orderBy(asc(messages.createdAt));
  const decs = await db.select().from(decisions).where(eq(decisions.invitationId, inv.id)).orderBy(asc(decisions.createdAt));
  const readings = await db.select().from(replyReadings).where(eq(replyReadings.invitationId, inv.id)).orderBy(desc(replyReadings.createdAt));
  const fb = readings.length ? await db.select().from(readingFeedback).where(inArray(readingFeedback.readingId, readings.map((r) => r.id))) : [];
  const esc = (await db.select().from(escalations).where(eq(escalations.invitationId, inv.id)))[0];
  const managerMail = await db.select().from(messages).where(and(eq(messages.runId, runId), eq(messages.kind, "escalation"), eq(messages.invitationId, inv.id)));
  const lastDecision = [...decs].reverse().find((d) => d.ruleId !== "MANAGER") ?? null;
  const readingByMsg = new Map(readings.map((r) => [r.messageId, r]));
  const decisionByMsg = new Map(decs.filter((d) => d.messageId).map((d) => [d.messageId!, d]));
  const status = inv.finalStatus ?? inv.state;

  return (
    <div className="space-y-5">
      <div className="text-sm">
        <Link className="link" href={`/runs/${runId}`}>
          ← {run.fileName}
        </Link>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="mono text-xl font-semibold">{inv.inviteId}</h1>
        <span data-testid="invitation-status">
          <Badge>{status}</Badge>
        </span>
        {inv.lateReply && <Badge tone="late">late reply</Badge>}
        {inv.bounced && <Badge tone="bounced">bounced</Badge>}
        <AutoRefresh active={!inv.finalStatus && run.status === "ACTIVE"} />
      </div>
      <div className="grid gap-2 text-sm sm:grid-cols-2 lg:grid-cols-4">
        <div className="card p-3">
          <div className="label">Creator</div>
          <div className="font-medium">{inv.creatorName}</div>
          <div className="text-xs text-stone-500">{inv.creatorEmail}</div>
        </div>
        <div className="card p-3">
          <div className="label">Campaign</div>
          <div>{inv.campaign}</div>
          <div className="text-xs text-stone-500">
            {inv.deliverables} · by {formatDeadline(inv.postDeadline)}
          </div>
        </div>
        <div className="card p-3">
          <div className="label">Fees</div>
          <div>
            standard {formatInr(inv.standardFee)} · max {formatInr(inv.maxFee)}
          </div>
          <div className="text-xs text-stone-500">
            current offer {formatInr(inv.currentOffer)}
            {inv.agreedFee !== null && inv.finalStatus === "CONFIRMED" ? ` · agreed ${formatInr(inv.agreedFee)}` : ""}
          </div>
        </div>
        <div className="card p-3">
          <div className="label">Owner</div>
          <div>{inv.managerEmail}</div>
          <div className="text-xs text-stone-500">
            counter {inv.counterUsed ? "used" : "unused"} · clarification {inv.clarificationUsed ? "used" : "unused"} · reminder {inv.reminderUsed ? "used" : "unused"}
          </div>
        </div>
      </div>

      <Card title="Why" subtitle="The rule that decided the current state, the inputs it used, and what would change it.">
        {lastDecision ? (
          <div className="space-y-3 text-sm">
            <div className="flex flex-wrap items-center gap-2">
              <code className="mono rounded bg-stone-900 px-1.5 py-0.5 text-xs font-semibold text-white">{lastDecision.ruleId}</code>
              <span className="font-semibold">{RULE_NAMES[lastDecision.ruleId.replace("+GUARD", "")] ?? lastDecision.ruleId}</span>
              <span className="text-stone-500">
                {lastDecision.fromState} → {lastDecision.toState}
              </span>
            </div>
            <p className="text-stone-800">{lastDecision.explanation}</p>
            {lastDecision.whatWouldChange && (
              <p className="text-stone-700">
                <b>What would change this:</b> {lastDecision.whatWouldChange}
              </p>
            )}
            {(() => {
              const r = lastDecision.messageId ? readingByMsg.get(lastDecision.messageId) : undefined;
              if (!r) return null;
              const e = r.engineInput as EngineReply;
              const verified = r.verified as { summary_for_manager?: string } | null;
              return (
                <div className="rounded-lg border border-stone-200 bg-stone-50 p-3">
                  <div className="label mb-1">Inputs</div>
                  <ul className="space-y-1">
                    <li>
                      Offer {formatInr(inv.standardFee)} (standard) · max {formatInr(inv.maxFee)}
                    </li>
                    {e.fees.map((f, i) => (
                      <li key={i}>
                        Parsed fee <b>{formatInr(f.value)}</b> from “{f.quote}” <span className="text-emerald-700">✓ verified in the reply</span>
                      </li>
                    ))}
                    {e.extraRequests.map((x, i) => (
                      <li key={i}>
                        Request: <b>{x.type.replace("_", " ")}</b> — “{x.quote}” <span className="text-emerald-700">✓ verified</span>
                      </li>
                    ))}
                    {e.optOut && <li>Opt-out: “{e.optOutQuote}”</li>}
                    {e.accept && <li>Clear yes</li>}
                    {e.decline && <li>Clear no</li>}
                    {e.unclear && <li>Unclear: {e.unclearReason}</li>}
                    {e.pressure.length > 0 && <li>Pressure noted ({e.pressure.join(", ")}) — recorded only; never changes the fee</li>}
                    <li>
                      Reader: <b>{READER_LABEL[r.reader] ?? r.reader}</b>
                      {(r.rawOutput as { note?: string } | null)?.note ? ` — ${(r.rawOutput as { note?: string }).note}` : ""}
                    </li>
                    {r.reader === "ai" && verified?.summary_for_manager && <li className="text-stone-600">AI summary — not evidence: {verified.summary_for_manager}</li>}
                    {(r.droppedItems as { item: string; reason: string }[] | null)?.map((d, i) => (
                      <li key={i} className="text-red-700">
                        Checker dropped {d.item}: {d.reason}
                      </li>
                    ))}
                  </ul>
                </div>
              );
            })()}
          </div>
        ) : (
          <Empty>No decision yet.</Empty>
        )}
        {esc && (
          <div className="mt-3 rounded-lg border border-violet-200 bg-violet-50 p-3 text-sm">
            <b>Escalation</b> ({esc.status}): {esc.category.replace("_", " ")} — {esc.feeContext}.{" "}
            {managerMail.map((m) => (
              <span key={m.id}>
                Email “{m.subject}” to {m.toAddr}: <Badge tone={m.status}>{m.status}</Badge>{" "}
              </span>
            ))}
            {esc.status === "resolved" && <div className="mt-1">Resolved by {esc.resolvedBy} at {formatIst(esc.resolvedAt)}{esc.resolvedNote ? `: “${esc.resolvedNote}”` : ""}</div>}
          </div>
        )}
      </Card>

      <Card title="Timeline" subtitle="Every email in and out, with delivery status, guard results and the decision it led to.">
        {msgs.length === 0 ? (
          <Empty>No messages for this invitation.</Empty>
        ) : (
          <ol className="space-y-3">
            {msgs.map((m) => {
              const g = m.guard as GuardResult | null;
              const r = readingByMsg.get(m.id);
              const d = decisionByMsg.get(m.id);
              const myFb = r ? fb.filter((f) => f.readingId === r.id) : [];
              return (
                <li key={m.id} className={`rounded-lg border p-3 ${m.direction === "in" ? "border-sky-200 bg-sky-50/40" : "border-stone-200 bg-white"}`}>
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <Badge tone={m.direction === "in" ? "INVITED" : "simulated"}>{m.direction === "in" ? "creator reply" : m.kind.replace("_", " ")}</Badge>
                    <Badge tone={m.status}>{m.status}</Badge>
                    <span className="text-stone-500">{formatIst(m.createdAt)}</span>
                    <span className="text-stone-500">{m.direction === "in" ? `from ${m.fromAddr}` : `to ${m.toAddr}`}</span>
                    {m.statusDetail && m.status !== "processed" && <span className="text-stone-500">· {m.statusDetail}</span>}
                  </div>
                  <div className="mt-1 text-sm font-medium">{m.subject}</div>
                  <pre className="mono mt-1 max-h-60 overflow-auto whitespace-pre-wrap text-xs text-stone-800">{m.direction === "in" ? (m.cleanedText ?? m.bodyText) : m.bodyText}</pre>
                  {m.error && <div className="mt-1 text-xs font-semibold text-red-700">Error: {m.error}</div>}
                  {g && (
                    <details className="mt-1 text-xs">
                      <summary className={`cursor-pointer ${g.ok ? "text-emerald-700" : "font-semibold text-red-700"}`}>Outbound guard: {g.ok ? "all checks passed" : "BLOCKED"}</summary>
                      <ul className="mt-1 space-y-0.5">
                        {g.checks.map((c) => (
                          <li key={c.id} className={c.pass ? "text-stone-600" : "text-red-700"}>
                            {c.pass ? "✓" : "✗"} {c.id}. {c.name} — {c.detail}
                          </li>
                        ))}
                      </ul>
                    </details>
                  )}
                  {d && (
                    <div className="mt-1 text-xs text-stone-700">
                      → <code className="mono">{d.ruleId}</code> {d.fromState} → {d.toState}
                    </div>
                  )}
                  {r && (
                    <form action="/api/feedback" method="post" className="mt-2 flex flex-wrap items-center gap-2 text-xs">
                      <input type="hidden" name="readingId" value={r.id} />
                      <span className="text-stone-600">Reading correct? ({READER_LABEL[r.reader] ?? r.reader})</span>
                      <select name="correct" className="input w-auto py-1 text-xs" defaultValue="yes">
                        <option value="yes">Yes</option>
                        <option value="no">No</option>
                      </select>
                      <select name="correctIntent" className="input w-auto py-1 text-xs" defaultValue="">
                        <option value="">correct intent…</option>
                        {["accept", "counter", "decline", "opt_out", "unclear", "question"].map((x) => (
                          <option key={x}>{x}</option>
                        ))}
                      </select>
                      <input name="correctFee" className="input w-28 py-1 text-xs" placeholder="correct fee" />
                      <input name="note" className="input w-48 py-1 text-xs" placeholder="note" />
                      <button className="btn btn-secondary py-1 text-xs">Save</button>
                      {myFb.length > 0 && <span className="text-stone-500">{myFb.length} feedback saved</span>}
                    </form>
                  )}
                </li>
              );
            })}
          </ol>
        )}
      </Card>

      <Card title="Decision log" subtitle="Audit trail: every rule that fired, by whom.">
        <table className="data">
          <thead>
            <tr>
              <th>When</th>
              <th>Rule</th>
              <th>Change</th>
              <th>Actor</th>
              <th>Explanation</th>
            </tr>
          </thead>
          <tbody>
            {decs.map((d) => (
              <tr key={d.id}>
                <td className="whitespace-nowrap text-xs">{formatIst(d.createdAt)}</td>
                <td className="mono text-xs">{d.ruleId}</td>
                <td className="whitespace-nowrap text-xs">
                  {d.fromState} → {d.toState}
                </td>
                <td className="text-xs">{d.actor}</td>
                <td className="text-xs">
                  {d.explanation}
                  {d.note ? ` Note: “${d.note}”` : ""}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
    </div>
  );
}
