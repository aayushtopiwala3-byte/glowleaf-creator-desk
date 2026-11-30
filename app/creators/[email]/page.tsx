// V3 §6.1 Creator profile: every campaign with outcome and fee, the full conversation history, notes,
// tags, and a code-computed fee insight (labelled as a suggestion).

import Link from "next/link";
import { notFound } from "next/navigation";
import { getDb } from "@/lib/db/client";
import { creatorMessages, creatorSummaries, feeInsight, replyTimeLabel } from "@/lib/ui/creators";
import { founderStatus, initialsOf, istWhen } from "@/lib/ui/copy";
import { formatInr } from "@/lib/format";
import { CREATOR_KINDS, type OutKind } from "@/lib/email/guard";
import { Card, Stat, StatusPill } from "@/components/ui";
import { CreatorNotesForm } from "@/components/CreatorNotesForm";

export const dynamic = "force-dynamic";

export default async function CreatorProfile({ params }: { params: Promise<{ email: string }> }) {
  const email = decodeURIComponent((await params).email).toLowerCase();
  const db = await getDb();
  const c = (await creatorSummaries(db, { includePractice: true, email }))[0];
  if (!c) notFound();
  const msgs = await creatorMessages(db, c.deals.map((d) => d.inv.id));
  const campaignOf = new Map(c.deals.map((d) => [d.inv.id, d]));
  const practiceOnly = c.deals.every((d) => d.run.mode === "sandbox");
  return (
    <div className="space-y-6">
      <Link href="/creators" className="text-sm text-ink-soft hover:text-ink">← Creators</Link>
      <header className="flex flex-wrap items-center gap-4">
        <span className="grid h-16 w-16 place-items-center rounded-full bg-leaf-soft font-display text-xl font-semibold text-leaf">{initialsOf(c.name)}</span>
        <div>
          <h1 className="font-display text-3xl font-semibold">{c.name}</h1>
          <p className="text-sm text-ink-soft">
            {c.email}
            {c.niche ? ` · ${c.niche}` : ""} · {c.optedOut ? "Opted out — we never email them" : "Active"}
            {practiceOnly ? " · practice creator" : ""}
          </p>
        </div>
      </header>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Stat label="Campaigns" value={c.campaigns} />
        <Stat label="Says yes" value={c.acceptanceRate === null ? "—" : `${Math.round(c.acceptanceRate * 100)}%`} hint={c.settled ? `${c.settledYes} of ${c.settled} in finished campaigns` : "after their first finished campaign"} />
        <Stat label="Usually settles" value={c.avgVsStandardPct === null ? "—" : `${c.avgVsStandardPct >= 0 ? "+" : "−"}${Math.round(Math.abs(c.avgVsStandardPct))}%`} hint="vs standard fee" />
        <Stat label="Typical reply" value={replyTimeLabel(c.typicalReplyMin)} />
      </div>
      <section className="rounded-[20px] bg-apricot-soft p-5" data-testid="fee-insight">
        <div className="label">Fee insight · a suggestion, computed from past deals</div>
        <p className="mt-1 text-[15px] text-ink">{feeInsight(c)}</p>
      </section>
      <div className="grid gap-5 lg:grid-cols-[1.4fr_1fr]">
        <Card title="Campaigns">
          <ul className="divide-y divide-line">
            {c.deals.map((d) => {
              const s = founderStatus(d.inv);
              return (
                <li key={d.inv.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
                  <div>
                    <Link className="font-semibold text-ink hover:text-leaf" href={`/campaigns/${d.run.id}?creator=${encodeURIComponent(d.inv.inviteId)}`}>
                      {d.campaign}
                    </Link>
                    <div className="text-xs text-ink-soft">
                      {istWhen(d.inv.createdAt)} · {d.inv.inviteId} · standard {formatInr(d.inv.standardFee)}, max {formatInr(d.inv.maxFee)}
                      {d.run.mode === "sandbox" ? " · practice" : ""}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    {d.inv.finalStatus === "CONFIRMED" && <span className="tabular text-sm font-semibold">{formatInr(d.inv.agreedFee)}</span>}
                    <StatusPill status={s.key} label={s.label} />
                  </div>
                </li>
              );
            })}
          </ul>
        </Card>
        <Card title="Notes" subtitle="Only you see these.">
          <CreatorNotesForm email={c.email} notes={c.notes ?? ""} tags={c.tags} />
        </Card>
      </div>
      <Card title="Conversation history" subtitle="Every email with this creator, across campaigns.">
        {msgs.length === 0 ? (
          <p className="text-sm text-ink-soft">No emails yet.</p>
        ) : (
          <ol className="space-y-3">
            {msgs
              .filter((m) => m.direction === "in" || CREATOR_KINDS.includes(m.kind as OutKind))
              .map((m) => {
                const d = campaignOf.get(m.invitationId ?? "");
                const theirs = m.direction === "in";
                return (
                  <li key={m.id} className={`flex ${theirs ? "justify-start" : "justify-end"}`}>
                    <div className={`max-w-[85%] rounded-[18px] px-4 py-3 ${theirs ? "rounded-bl-md bg-cream ring-1 ring-line" : "rounded-br-md bg-leaf-soft"}`}>
                      <div className="text-[11px] font-semibold text-ink-soft">
                        {theirs ? c.name.split(" ")[0] : "Us"} · {d?.campaign} · {istWhen(m.createdAt)}
                      </div>
                      {!theirs && <div className="mt-1 text-xs font-semibold text-ink">{m.subject}</div>}
                      <p className="mt-1 whitespace-pre-wrap text-sm text-ink">{theirs ? m.cleanedText || m.bodyText : m.bodyText}</p>
                    </div>
                  </li>
                );
              })}
          </ol>
        )}
      </Card>
    </div>
  );
}
