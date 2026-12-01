// V4 §2 "Why this happened" — the founder's version of the audit trail, in plain English: what we read
// in their email (quotes found in their own words), who read it, what decided it, what would change it,
// and every email with its safety checks folded to one line. No rule IDs, no engine states, no field names.
// The technical log (rule IDs, raw states, checker output) stays under Under the hood → How it decides.

import Link from "next/link";
import { asc, desc, eq, inArray } from "drizzle-orm";
import { getDb } from "@/lib/db/client";
import { decisions, messages, readingFeedback, replyReadings } from "@/lib/db/schema";
import { formatInr } from "@/lib/format";
import type { GuardResult } from "@/lib/email/guard";
import type { EngineReply } from "@/lib/engine/types";
import { isReservedDomain } from "@/lib/email/reserved";
import { AI_SUMMARY_LABEL, changeLine, deliveryTag, parseBlocked, QUOTE_FOUND, READER_WORDS, REQUEST_WORDS, ruleSentence, SAFETY_ALL_PASSED, SAFETY_STOPPED, safetyPass, safetyStop, TIMELINE_INTRO, whatWouldChange } from "@/lib/copy";
import { istWhen } from "@/lib/ui/copy";
import type { InvRow } from "@/lib/ui/data";
import { ReadingFeedback } from "./ReadingFeedback";

const KIND_WORDS: Record<string, string> = {
  invite: "Invite",
  reminder: "Nudge",
  counter: "Counter-offer at your max",
  confirmation: "Deal confirmation",
  thanks: "Thank-you",
  polite_no: "Polite no",
  clarification: "Clarifying question",
  holding: "Holding note (you'll reply personally)",
  decision_reply: "Your reply",
  escalation: "Email to you: needs your decision",
  late_ack: "Thank-you after it closed",
  late_notice: "Email to you: a late reply",
  summary: "Your summary",
};

export async function WhyThisHappened({ inv, practice, runId }: { inv: InvRow; practice: boolean; runId: string }) {
  const db = await getDb();
  const first = inv.creatorName.split(" ")[0];
  const [msgs, decs, readings] = await Promise.all([
    db.select().from(messages).where(eq(messages.invitationId, inv.id)).orderBy(asc(messages.createdAt)),
    db.select().from(decisions).where(eq(decisions.invitationId, inv.id)).orderBy(asc(decisions.createdAt)),
    db.select().from(replyReadings).where(eq(replyReadings.invitationId, inv.id)).orderBy(desc(replyReadings.createdAt)),
  ]);
  const fb = readings.length ? await db.select().from(readingFeedback).where(inArray(readingFeedback.readingId, readings.map((r) => r.id))) : [];
  const readingByMsg = new Map(readings.map((r) => [r.messageId, r]));
  const lastDecision = [...decs].reverse().find((d) => d.ruleId !== "MANAGER" && d.ruleId !== "NONE") ?? null;
  const lastReading = lastDecision?.messageId ? readingByMsg.get(lastDecision.messageId) : undefined;
  const e = lastReading?.engineInput as EngineReply | undefined;
  const verified = lastReading?.verified as { summary_for_manager?: string } | null | undefined;
  const change = whatWouldChange(inv.finalStatus ?? inv.state, first, inv);
  const ctx = { name: first, max: inv.maxFee };

  return (
    <div className="space-y-5 text-sm">
      <section>
        {lastDecision ? (
          <div className="space-y-2">
            <p className="font-semibold text-ink">{ruleSentence(lastDecision.ruleId, first) || "We updated this creator."}</p>
            {(() => {
              const line = changeLine(lastDecision.fromState, lastDecision.toState);
              return line ? <p className="text-ink-soft">{line}</p> : null;
            })()}
            {lastDecision.ruleId.includes("GUARD") && <p className="text-ink">{safetyStop(parseBlocked((lastDecision.inputs as { guard?: string } | null)?.guard ?? lastDecision.explanation).ids[0] ?? 0, { ...ctx, amount: parseBlocked((lastDecision.inputs as { guard?: string } | null)?.guard ?? lastDecision.explanation).amount })}.</p>}
            {e && (
              <div className="rounded-2xl bg-cream p-3">
                <div className="label mb-1">What we read in their email</div>
                <ul className="space-y-1 text-ink">
                  {e.fees.map((f, i) => (
                    <li key={`f${i}`}>
                      A fee of <b>{formatInr(f.value)}</b> — “{f.quote}” <span className="text-leaf">{QUOTE_FOUND}</span>
                    </li>
                  ))}
                  {e.extraRequests.map((x, i) => (
                    <li key={`x${i}`}>
                      A request about <b>{REQUEST_WORDS[x.type] ?? "something new"}</b> — “{x.quote}” <span className="text-leaf">{QUOTE_FOUND}</span>
                    </li>
                  ))}
                  {e.optOut && <li>Asked us to stop emailing{e.optOutQuote ? ` — “${e.optOutQuote}”` : ""}</li>}
                  {e.accept && <li>A clear yes</li>}
                  {e.decline && <li>A clear no</li>}
                  {e.unclear && <li>Not clear enough to act on</li>}
                  {e.pressure.length > 0 && <li>Mentions of followers or other offers — noted, but they never change the fee</li>}
                </ul>
                <p className="mt-2 text-xs text-ink-soft">{READER_WORDS[lastReading!.reader] ?? READER_WORDS.rules}</p>
                {lastReading!.reader === "ai" && verified?.summary_for_manager && (
                  <p className="mt-1 text-xs text-ink-soft">
                    {AI_SUMMARY_LABEL} {verified.summary_for_manager}
                  </p>
                )}
              </div>
            )}
            {change && (
              <p className="text-ink-soft">
                <b className="text-ink">What would change this:</b> {change}
              </p>
            )}
          </div>
        ) : (
          <p className="text-ink-soft">Nothing has happened yet.</p>
        )}
      </section>

      <section aria-label="Every email">
        <p className="mb-2 text-ink-soft">{TIMELINE_INTRO}</p>
        <ol className="space-y-2">
          {msgs.map((m) => {
            const g = m.guard as GuardResult | null;
            const r = readingByMsg.get(m.id);
            const tag = deliveryTag(m.status, { testAddress: isReservedDomain(m.direction === "out" ? m.toAddr : m.fromAddr), practice });
            return (
              <li key={m.id} className="rounded-2xl bg-paper p-3 ring-1 ring-line">
                <div className="flex flex-wrap items-center gap-x-2 text-xs text-ink-soft">
                  <b className="text-ink">{m.direction === "in" ? `${first} wrote` : (KIND_WORDS[m.kind] ?? "Email")}</b>
                  <span>{istWhen(m.createdAt)}</span>
                  <span>· {tag}</span>
                </div>
                {g && (
                  <details className="mt-1 text-xs">
                    <summary className={`cursor-pointer ${g.ok ? "text-leaf" : "font-semibold text-coral"}`}>{g.ok ? SAFETY_ALL_PASSED : SAFETY_STOPPED}</summary>
                    <ul className="mt-1 space-y-0.5">
                      {g.checks.map((c) => {
                        const p = parseBlocked(`Check ${c.id} ${c.name}: ${c.detail}`);
                        return (
                          <li key={c.id} className={c.pass ? "text-ink-soft" : "text-coral"}>
                            {c.pass ? "✓" : "✗"} {c.pass ? safetyPass(c.id, ctx, c.detail) : safetyStop(c.id, { ...ctx, amount: p.amount, count: p.count })}
                          </li>
                        );
                      })}
                    </ul>
                  </details>
                )}
                {r && <ReadingFeedback readingId={r.id} saved={fb.filter((f) => f.readingId === r.id).length} />}
              </li>
            );
          })}
        </ol>
      </section>

      <p className="text-xs text-ink-soft">
        For reviewers: <Link className="link" href={`/why/audit?run=${runId}&invite=${encodeURIComponent(inv.inviteId)}`}>the full technical log for {first}</Link> (Under the hood).
      </p>
    </div>
  );
}
