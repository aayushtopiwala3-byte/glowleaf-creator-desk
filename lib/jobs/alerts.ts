// Operator alerts (D38). Go through the same guarded outbox as every other email.

import type { DB } from "../db/client";
import { systemEvents } from "../db/schema";
import { getSettings } from "../settings";
import { formatIst } from "../format";
import { siteUrl } from "../env";
import { newId } from "../ids";
import { ADMIN_ALERT_SUBJECT_PREFIX } from "../email/subjects";
import { textToHtml } from "../email/templates";
import { activeBrand } from "./context";
import { createOutbound, dispatch } from "./outbox";

export async function sendAdminAlert(db: DB, to: string, info: { staleMin: number | null; lastBySource: Record<string, Date | null> }): Promise<void> {
  const s = await getSettings(db);
  const brand = await activeBrand(db);
  const lines = Object.entries(info.lastBySource).map(([src, at]) => `- ${src}: ${at ? formatIst(at) : "never"}`);
  const text = [
    `The Creator Desk scheduler has not ticked ${info.staleMin === null ? "since it was set up" : `for ${info.staleMin} minutes`}.`,
    `While it is stale, reminders, no-response marking, the deadline sweep and summary emails only happen when someone opens the app.`,
    `Last tick by source:\n${lines.join("\n")}`,
    `Check the cron-job.org job and the QStash schedule, then open ${siteUrl()}/health.`,
    `You will get at most one of these alerts per hour.`,
  ].join("\n\n");
  const subject = `${ADMIN_ALERT_SUBJECT_PREFIX} scheduler stale${info.staleMin === null ? "" : ` for ${info.staleMin} min`}`;
  const ids: string[] = [];
  await db.transaction(async (tx) => {
    const res = await createOutbound(tx, { run: { id: "", status: "ACTIVE", mode: "live" }, liveSending: s.live_sending, senderName: brand.senderName, kind: "admin_alert", to, rendered: { subject, text, html: textToHtml(text) }, managerEmails: [to] });
    ids.push(res.messageId);
  });
  await db.insert(systemEvents).values({ id: newId(), kind: "admin_alert", ok: true, detail: { to, staleMin: info.staleMin }, createdAt: new Date() });
  await dispatch(db, { ids, budgetMs: 15000 });
}
