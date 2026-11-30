// V3 §6.5 Morning digest (stretch, OFF by default). One email a day, after 9:00 AM IST, to the
// manager addresses named in recent live campaigns: yesterday's locks, who needs you, overdue posts,
// ₹ committed this week. Pure code, no AI. Goes through the same guarded outbox as every email.
// Practice (sandbox) campaigns are never counted. Turning it on needs the admin unlock (D37).

import { and, desc, eq, gte, inArray, lt } from "drizzle-orm";
import type { DB } from "../db/client";
import { decisions, escalationResolutions, escalations, invitations, postDeal, runs, settings as settingsTable, systemEvents } from "../db/schema";
import { getSettings } from "../settings";
import { formatInr } from "../format";
import { siteUrl } from "../env";
import { newId } from "../ids";
import { DIGEST_SUBJECT_PREFIX } from "../email/subjects";
import { textToHtml } from "../email/templates";
import { activeBrand } from "./context";
import { createOutbound, dispatch } from "./outbox";

const IST_OFFSET_MS = 330 * 60000;
export const DIGEST_HOUR_IST = 9;

/** Midnight IST of the IST calendar day containing `d`, as a UTC instant. */
export function istMidnight(d: Date): Date {
  const ist = new Date(d.getTime() + IST_OFFSET_MS);
  return new Date(Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate()) - IST_OFFSET_MS);
}

/** Monday 00:00 IST of the IST week containing `d`. */
export function istWeekStart(d: Date): Date {
  const mid = istMidnight(d);
  const dow = new Date(mid.getTime() + IST_OFFSET_MS).getUTCDay(); // 0 = Sunday
  return new Date(mid.getTime() - ((dow + 6) % 7) * 86400000);
}

export function istDateLabel(d: Date): string {
  return new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", weekday: "short", day: "numeric", month: "short" }).format(d);
}

export interface Digest {
  recipients: string[];
  subject: string;
  text: string;
  counts: { lockedYesterday: number; needsYou: number; overdue: number; committedWeek: number };
}

export async function buildDigest(db: DB, now = new Date()): Promise<Digest> {
  const today = istMidnight(now);
  const yesterday = new Date(today.getTime() - 86400000);
  const week = istWeekStart(now);
  const since = new Date(now.getTime() - 60 * 86400000);

  const liveRuns = await db.select({ id: runs.id, name: runs.displayName }).from(runs).where(and(eq(runs.mode, "live"), eq(runs.source, "user"), gte(runs.uploadedAt, since))).orderBy(desc(runs.uploadedAt)).limit(200);
  const runIds = liveRuns.map((r) => r.id);
  const runName = new Map(liveRuns.map((r) => [r.id, r.name ?? "Campaign"]));
  const invs = runIds.length ? await db.select().from(invitations).where(inArray(invitations.runId, runIds)) : [];
  const invById = new Map(invs.map((i) => [i.id, i]));
  const recipients = [...new Set(invs.map((i) => i.managerEmail.trim().toLowerCase()).filter(Boolean))].sort();

  // Locks: the moment an invitation became CONFIRMED (decision log), not its last update.
  const confirms = runIds.length
    ? await db.select({ inv: decisions.invitationId, at: decisions.createdAt }).from(decisions).where(and(inArray(decisions.runId, runIds), eq(decisions.toState, "CONFIRMED"), gte(decisions.createdAt, week < yesterday ? week : yesterday)))
    : [];
  const firstConfirm = new Map<string, Date>();
  for (const c of confirms) {
    const prev = firstConfirm.get(c.inv);
    if (!prev || c.at < prev) firstConfirm.set(c.inv, c.at);
  }
  const lockedYesterday = [...firstConfirm.entries()].filter(([, at]) => at >= yesterday && at < today).map(([id]) => invById.get(id)).filter((i): i is NonNullable<typeof i> => !!i && i.finalStatus === "CONFIRMED");
  const committedWeek = [...firstConfirm.entries()].filter(([, at]) => at >= week && at <= now).reduce((sum, [id]) => {
    const i = invById.get(id);
    return sum + (i && i.finalStatus === "CONFIRMED" ? i.agreedFee ?? 0 : 0);
  }, 0);

  // Needs you: open escalations without a one-tap decision.
  const open = runIds.length ? await db.select({ inv: escalations.invitationId, category: escalations.category }).from(escalations).where(and(inArray(escalations.runId, runIds), eq(escalations.status, "open"))) : [];
  const resolved = new Set(open.length ? (await db.select({ id: escalationResolutions.invitationId }).from(escalationResolutions).where(inArray(escalationResolutions.invitationId, open.map((o) => o.inv)))).map((r) => r.id) : []);
  const needsYou = open.filter((o) => !resolved.has(o.inv)).map((o) => ({ inv: invById.get(o.inv), category: o.category })).filter((x) => !!x.inv);

  // Overdue posts: locked, not marked posted, posting deadline (end of day IST) has passed.
  const locked = invs.filter((i) => i.finalStatus === "CONFIRMED");
  const posts = locked.length ? await db.select({ inv: postDeal.invitationId, postedAt: postDeal.postedAt }).from(postDeal).where(inArray(postDeal.invitationId, locked.map((i) => i.id))) : [];
  const posted = new Set(posts.filter((p) => p.postedAt).map((p) => p.inv));
  const overdue = locked.filter((i) => !posted.has(i.id) && now.getTime() > new Date(`${i.postDeadline}T23:59:59+05:30`).getTime());

  const base = siteUrl();
  const line = (i: (typeof invs)[number], extra: string) => `- ${i.creatorName} (${i.inviteId}, ${runName.get(i.runId)})${extra}`;
  const sections = [
    `Locked yesterday (${istDateLabel(yesterday)}): ${lockedYesterday.length}`,
    ...lockedYesterday.map((i) => line(i, ` — ${formatInr(i.agreedFee)}`)),
    "",
    `Needs you: ${needsYou.length}`,
    ...needsYou.map((x) => line(x.inv!, ` — ${x.category.replace(/_/g, " ")}`)),
    "",
    `Overdue posts: ${overdue.length}`,
    ...overdue.map((i) => line(i, ` — was due ${i.postDeadline}`)),
    "",
    `Committed this week (since Monday): ${formatInr(committedWeek)}`,
    "",
    `Open Creator Desk: ${base}/`,
    "",
    "Practice campaigns are not counted. You get this because the morning digest is switched on in Settings → Notifications.",
  ];
  return {
    recipients,
    subject: `${DIGEST_SUBJECT_PREFIX} ${istDateLabel(now)}`,
    text: sections.join("\n"),
    counts: { lockedYesterday: lockedYesterday.length, needsYou: needsYou.length, overdue: overdue.length, committedWeek },
  };
}

/** Called from every tick. Sends at most once per IST day, only when switched on and after 9:00 AM IST. */
export async function maybeSendDigest(db: DB, now = new Date()): Promise<{ sent: number; reason: string }> {
  const s = await getSettings(db);
  if (!s.digest_enabled) return { sent: 0, reason: "off" };
  const sendFrom = new Date(istMidnight(now).getTime() + DIGEST_HOUR_IST * 3600000);
  if (now < sendFrom) return { sent: 0, reason: "before 9:00 AM IST" };
  // Claim today's digest across instances: the row's updatedAt must be from before today's 9:00 AM.
  const claim = await db
    .insert(settingsTable)
    .values({ key: "_digest_at", value: now.getTime(), updatedAt: now })
    .onConflictDoUpdate({ target: settingsTable.key, set: { value: now.getTime(), updatedAt: now }, setWhere: lt(settingsTable.updatedAt, sendFrom) })
    .returning({ key: settingsTable.key });
  if (!claim.length) return { sent: 0, reason: "already sent today" };

  const d = await buildDigest(db, now);
  if (!d.recipients.length) {
    await db.insert(systemEvents).values({ id: newId(), kind: "digest", ok: true, detail: { recipients: 0, ...d.counts }, createdAt: now });
    return { sent: 0, reason: "no live campaigns" };
  }
  const brand = await activeBrand(db);
  const ids: string[] = [];
  await db.transaction(async (tx) => {
    for (const to of d.recipients) {
      const res = await createOutbound(tx, { run: { id: "", status: "ACTIVE", mode: "live" }, liveSending: s.live_sending, senderName: brand.senderName, kind: "digest", to, rendered: { subject: d.subject, text: d.text, html: textToHtml(d.text) }, managerEmails: d.recipients });
      ids.push(res.messageId);
    }
  });
  await db.insert(systemEvents).values({ id: newId(), kind: "digest", ok: true, detail: { recipients: d.recipients.length, ...d.counts }, createdAt: now });
  await dispatch(db, { ids, budgetMs: 15000 });
  return { sent: ids.length, reason: "sent" };
}

/** For the Settings page: when the last digest went out. */
export async function lastDigestAt(db: DB): Promise<Date | null> {
  const r = await db.select({ at: systemEvents.createdAt }).from(systemEvents).where(eq(systemEvents.kind, "digest")).orderBy(desc(systemEvents.createdAt)).limit(1);
  return r[0]?.at ?? null;
}
