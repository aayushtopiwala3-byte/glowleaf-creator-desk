// POST /api/inbound/resend — Resend webhooks (Svix-signed).
// email.received → fetch full email via the Receiving API → inbound pipeline.
// email.bounced / email.delivered → outbound delivery status (D16).

import { eq, like } from "drizzle-orm";
import { getDb } from "@/lib/db/client";
import { invitations, messages, systemEvents } from "@/lib/db/schema";
import { guarded, json } from "@/lib/http";
import { fetchReceivedEmail, verifyResendWebhook } from "@/lib/email/resend";
import { ingestInbound } from "@/lib/jobs/inbound";
import { newId } from "@/lib/ids";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

type Event = { type: string; data: { email_id?: string; bounce?: { message?: string; type?: string } } & Record<string, unknown> };

export const POST = guarded(async (req: Request) => {
  const raw = await req.text();
  const db = await getDb();
  let event: Event;
  try {
    event = (await verifyResendWebhook(raw, { id: req.headers.get("svix-id"), timestamp: req.headers.get("svix-timestamp"), signature: req.headers.get("svix-signature") })) as Event;
  } catch (e) {
    await db.insert(systemEvents).values({ id: newId(), kind: "webhook", ok: false, detail: { error: `signature check failed: ${(e as Error).message}` }, createdAt: new Date() });
    return json({ error: "invalid signature" }, 401);
  }
  const emailId = event.data?.email_id;
  if (event.type === "email.received" && emailId) {
    let email;
    try {
      email = await fetchReceivedEmail(emailId);
    } catch (e) {
      await db.insert(systemEvents).values({ id: newId(), kind: "webhook", ok: false, detail: { type: event.type, emailId, error: (e as Error).message }, createdAt: new Date() });
      return json({ error: "could not fetch the received email; Resend will retry" }, 502);
    }
    const res = await ingestInbound(db, email, { defer: true }); // V5 A1: store first; the tick reads it
    await db.insert(systemEvents).values({ id: newId(), kind: "webhook", ok: true, detail: { type: event.type, emailId, result: res.status }, createdAt: new Date() });
    return json({ ok: true, result: res.status });
  }
  if ((event.type === "email.bounced" || event.type === "email.delivered") && emailId) {
    const rows = await db.select().from(messages).where(like(messages.providerMessageId, `%:${emailId}`));
    for (const m of rows) {
      if (event.type === "email.bounced") {
        await db.update(messages).set({ status: "bounced", error: event.data.bounce?.message ?? "bounced" }).where(eq(messages.id, m.id));
        if (m.invitationId) await db.update(invitations).set({ bounced: true }).where(eq(invitations.id, m.invitationId));
      } else {
        await db.update(messages).set({ statusDetail: "delivered" }).where(eq(messages.id, m.id));
      }
    }
    await db.insert(systemEvents).values({ id: newId(), kind: "webhook", ok: event.type !== "email.bounced", detail: { type: event.type, emailId, matched: rows.length }, createdAt: new Date() });
    return json({ ok: true, matched: rows.length });
  }
  await db.insert(systemEvents).values({ id: newId(), kind: "webhook", ok: true, detail: { type: event.type, ignored: true }, createdAt: new Date() });
  return json({ ok: true, ignored: event.type });
});
