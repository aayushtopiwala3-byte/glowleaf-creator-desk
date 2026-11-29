// V3 §5.6 Messages — conversations grouped by creator (latest first); each opens the creator drawer.
// Filters: Needs you · Unread replies · Failed to send. The raw log lives under Under the hood.

import Link from "next/link";
import { and, desc, eq, inArray } from "drizzle-orm";
import { getDb } from "@/lib/db/client";
import { escalationResolutions, escalations, invitations, messages, runs } from "@/lib/db/schema";
import { isReservedDomain } from "@/lib/email/reserved";
import { CREATOR_KINDS, type OutKind } from "@/lib/email/guard";
import { campaignName, initialsOf, istWhen } from "@/lib/ui/copy";
import { Empty } from "@/components/ui";
import { EnvelopeArt } from "@/components/icons";

export const dynamic = "force-dynamic";

const FILTERS = [
  { key: "all", label: "All" },
  { key: "needs", label: "Needs you" },
  { key: "unread", label: "Unread replies" },
  { key: "failed", label: "Failed to send" },
] as const;

export default async function Messages({ searchParams }: { searchParams: Promise<{ filter?: string; practice?: string }> }) {
  const sp = await searchParams;
  const filter = FILTERS.some((f) => f.key === sp.filter) ? sp.filter! : "all";
  const includePractice = sp.practice === "1";
  const db = await getDb();
  const rs = await db.select().from(runs).where(includePractice ? undefined : eq(runs.mode, "live")).orderBy(desc(runs.uploadedAt)).limit(300);
  const runById = new Map(rs.map((r) => [r.id, r]));
  const runIds = rs.map((r) => r.id);
  const msgs = runIds.length
    ? await db.select({ id: messages.id, inv: messages.invitationId, runId: messages.runId, dir: messages.direction, kind: messages.kind, status: messages.status, to: messages.toAddr, subject: messages.subject, body: messages.bodyText, cleaned: messages.cleanedText, readAt: messages.readAt, at: messages.createdAt }).from(messages).where(inArray(messages.runId, runIds)).orderBy(desc(messages.createdAt)).limit(2000)
    : [];
  const invIds = [...new Set(msgs.map((m) => m.inv).filter((x): x is string => !!x))];
  const invs = invIds.length ? await db.select().from(invitations).where(inArray(invitations.id, invIds)) : [];
  const invById = new Map(invs.map((i) => [i.id, i]));
  const openEsc = invIds.length ? await db.select({ inv: escalations.invitationId }).from(escalations).where(and(inArray(escalations.invitationId, invIds), eq(escalations.status, "open"))) : [];
  const resolved = new Set(openEsc.length ? (await db.select({ id: escalationResolutions.invitationId }).from(escalationResolutions).where(inArray(escalationResolutions.invitationId, openEsc.map((e) => e.inv)))).map((x) => x.id) : []);
  const needsInv = new Set(openEsc.map((e) => e.inv).filter((i) => !resolved.has(i)));
  const campaignsByRun = new Map<string, string[]>();
  for (const i of runIds.length ? await db.select({ runId: invitations.runId, c: invitations.campaign }).from(invitations).where(inArray(invitations.runId, runIds)) : []) campaignsByRun.set(i.runId, [...(campaignsByRun.get(i.runId) ?? []), i.c]);

  interface Convo {
    email: string;
    name: string;
    latest: (typeof msgs)[number];
    latestInv: (typeof invs)[number];
    unread: number;
    failed: number;
    needs: boolean;
    count: number;
  }
  const byEmail = new Map<string, Convo>();
  for (const m of msgs) {
    if (!m.inv) continue;
    const inv = invById.get(m.inv);
    if (!inv) continue;
    if (m.dir === "out" && !CREATOR_KINDS.includes(m.kind as OutKind)) continue;
    const key = inv.creatorEmail;
    const c = byEmail.get(key) ?? { email: key, name: inv.creatorName, latest: m, latestInv: inv, unread: 0, failed: 0, needs: false, count: 0 };
    c.count++;
    if (m.dir === "in" && !m.readAt && m.status !== "ignored") c.unread++;
    if (m.dir === "out" && (m.status === "failed" || (m.status === "blocked" && !isReservedDomain(m.to)))) c.failed++;
    if (needsInv.has(inv.id)) c.needs = true;
    byEmail.set(key, c);
  }
  let convos = [...byEmail.values()];
  if (filter === "needs") convos = convos.filter((c) => c.needs);
  if (filter === "unread") convos = convos.filter((c) => c.unread > 0);
  if (filter === "failed") convos = convos.filter((c) => c.failed > 0);
  const link = (f: string) => `/messages?filter=${f}${includePractice ? "&practice=1" : ""}`;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-3xl font-semibold">Messages</h1>
          <p className="mt-1 text-ink-soft">Every conversation with a creator, newest first.</p>
        </div>
        <Link href={includePractice ? `/messages?filter=${filter}` : `/messages?filter=${filter}&practice=1`} className="text-sm text-ink-soft underline-offset-4 hover:text-ink hover:underline" aria-pressed={includePractice}>
          {includePractice ? "Hide practice campaigns" : "Show practice campaigns"}
        </Link>
      </div>
      <nav aria-label="Filter messages" className="flex flex-wrap gap-1">
        {FILTERS.map((f) => (
          <Link key={f.key} href={link(f.key)} aria-current={filter === f.key ? "page" : undefined} className={`rounded-full px-3 py-1.5 text-sm font-medium ${filter === f.key ? "bg-ink text-white" : "bg-paper text-ink-soft ring-1 ring-line hover:text-ink"}`}>
            {f.label}
          </Link>
        ))}
      </nav>
      {convos.length === 0 ? (
        <Empty art={<EnvelopeArt className="h-14 w-20" />}>
          {filter === "needs" ? "Nothing needs you right now." : filter === "unread" ? "No unread replies — you're all caught up." : filter === "failed" ? "No failed emails. Everything went out." : "No conversations yet. They appear here as soon as a campaign sends its invites."}
        </Empty>
      ) : (
        <ul className="card divide-y divide-line p-0" data-testid="conversations">
          {convos.map((c) => {
            const run = runById.get(c.latestInv.runId)!;
            const theirs = c.latest.dir === "in";
            const snippet = (theirs ? c.latest.cleaned || c.latest.body : c.latest.body).replace(/\s+/g, " ").slice(0, 120);
            return (
              <li key={c.email}>
                <Link href={`/campaigns/${run.id}?creator=${encodeURIComponent(c.latestInv.inviteId)}`} className="flex items-start gap-3 px-5 py-4 hover:bg-cream/60" data-testid="conversation-row">
                  <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-leaf-soft font-display text-sm font-semibold text-leaf">{initialsOf(c.name)}</span>
                  <span className="min-w-0 flex-1">
                    <span className="flex flex-wrap items-center gap-2">
                      <span className={`font-semibold ${c.unread ? "text-ink" : "text-ink"}`}>{c.name}</span>
                      {c.needs && <span className="rounded-full bg-coral-bg px-2 py-0.5 text-[11px] font-semibold text-coral">Needs you</span>}
                      {c.unread > 0 && <span className="rounded-full bg-leaf px-2 py-0.5 text-[11px] font-semibold text-white">{c.unread} unread</span>}
                      {c.failed > 0 && <span className="rounded-full bg-coral-bg px-2 py-0.5 text-[11px] font-semibold text-coral">Failed to send</span>}
                      {run.mode === "sandbox" && <span className="rounded-full bg-apricot-soft px-2 py-0.5 text-[11px] font-semibold text-ink">Practice</span>}
                    </span>
                    <span className="mt-0.5 block truncate text-sm text-ink-soft">
                      {theirs ? "" : "You: "}
                      {snippet}
                    </span>
                    <span className="mt-0.5 block text-xs text-ink-soft">
                      {run.displayName ?? campaignName(campaignsByRun.get(run.id) ?? [])} · {c.count} message{c.count === 1 ? "" : "s"}
                    </span>
                  </span>
                  <span className="shrink-0 text-xs text-ink-soft">{istWhen(c.latest.at)}</span>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
      <p className="text-xs text-ink-soft">
        Looking for delivery details? <Link className="link" href="/outbox">All emails (raw)</Link> lives under Under the hood.
      </p>
    </div>
  );
}
