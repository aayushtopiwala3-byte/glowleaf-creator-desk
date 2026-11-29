// Gmail fallback adapter: SMTP send (app password) + IMAP polling on each tick.
// Privacy: only messages addressed to our plus-addresses (+inv-…) or whose [subject token] is an open
// invite ID are downloaded and marked seen; the rest of the inbox is never touched.

import nodemailer from "nodemailer";
import { getEnv } from "../env";
import type { InboundEmail, OutboundEmail, SendResult, Transport } from "./transport";

function creds() {
  const e = getEnv();
  if (!e.GMAIL_USER || !e.GMAIL_APP_PASSWORD) throw new Error("GMAIL_USER / GMAIL_APP_PASSWORD not set");
  return { user: e.GMAIL_USER, pass: e.GMAIL_APP_PASSWORD.replace(/\s+/g, "") };
}

let transporter: ReturnType<typeof nodemailer.createTransport> | null = null;

export const gmailTransport: Transport = {
  name: "gmail",
  async send(e: OutboundEmail): Promise<SendResult> {
    try {
      const c = creds();
      transporter ??= nodemailer.createTransport({ host: "smtp.gmail.com", port: 465, secure: true, auth: { user: c.user, pass: c.pass } });
      const info = await transporter.sendMail({
        from: e.from,
        to: e.to,
        subject: e.subject,
        text: e.text,
        html: e.html,
        replyTo: e.replyTo ?? undefined,
        messageId: e.ourMessageId,
        headers: e.headers,
      });
      return { ok: true, providerId: info.messageId, messageId: info.messageId ?? e.ourMessageId };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      const auth = /auth|credentials|535|534/i.test(msg);
      return { ok: false, error: msg.slice(0, 400), retryable: !auth };
    }
  },
};

export interface PolledEmail extends InboundEmail {
  uid: number;
}

/** Fetch unseen messages for this app. Caller marks them seen after committing. */
/**
 * Fetch unseen messages meant for this app: addressed to one of our plus-addresses (+inv-…), or
 * with a bracketed subject token that is one of `openInviteIds`. Nothing else is downloaded or marked read.
 */
export async function pollGmail(openInviteIds: string[] = []): Promise<{ emails: PolledEmail[]; markSeen: (uids: number[]) => Promise<void>; close: () => Promise<void> }> {
  const c = creds();
  const { ImapFlow } = await import("imapflow");
  const { simpleParser } = await import("mailparser");
  const client = new ImapFlow({ host: "imap.gmail.com", port: 993, secure: true, auth: { user: c.user, pass: c.pass }, logger: false });
  const step = async <T>(name: string, fn: () => Promise<T>): Promise<T> => {
    try {
      return await fn();
    } catch (e) {
      const x = e as { message?: string; responseText?: string; serverResponseCode?: string; authenticationFailed?: boolean; responseStatus?: string };
      const why = x.authenticationFailed ? "Gmail rejected the login (check GMAIL_USER and the 16-character app password; IMAP must be allowed)" : [x.responseStatus, x.serverResponseCode, x.responseText].filter(Boolean).join(" ") || x.message;
      throw new Error(`Gmail IMAP ${name} failed: ${why}`);
    }
  };
  await step("login", () => client.connect());
  const lock = await step("open INBOX", () => client.getMailboxLock("INBOX"));
  const emails: PolledEmail[] = [];
  try {
    const since = new Date(Date.now() - 2 * 86400000);
    const uids = (await step("search", () => client.search({ seen: false, since }, { uid: true }))) || [];
    const wanted: number[] = [];
    if (uids.length) {
      for await (const msg of client.fetch(uids.slice(-50), { envelope: true, uid: true }, { uid: true })) {
        const env = msg.envelope;
        const addrs = [...(env?.to ?? []), ...(env?.cc ?? [])].map((a) => a.address ?? "");
        const subject = env?.subject ?? "";
        const ids = new Set(openInviteIds.map((x) => x.toLowerCase()));
        const tokens = [...subject.matchAll(/\[([^\]\s]+)\]/g)].map((m) => m[1].toLowerCase());
        if (addrs.some((a) => /\+inv-[a-z0-9-]+\.[a-z0-9]+@/i.test(a)) || tokens.some((t) => ids.has(t))) wanted.push(msg.uid);
      }
    }
    for (const uid of wanted) {
      const m = await step("fetch", () => client.fetchOne(String(uid), { source: true, uid: true }, { uid: true }));
      if (!m || !m.source) continue;
      const parsed = await simpleParser(m.source);
      const headers: Record<string, string> = {};
      for (const [k, v] of parsed.headers) headers[k.toLowerCase()] = typeof v === "string" ? v : JSON.stringify(v);
      const toList = ([] as string[]).concat(
        ...[parsed.to, parsed.cc].flatMap((x) => (x ? (Array.isArray(x) ? x : [x]) : [])).map((a) => a.value.map((v) => v.address ?? "")),
      );
      const refs = Array.isArray(parsed.references) ? parsed.references : parsed.references ? [parsed.references] : [];
      emails.push({
        uid,
        providerMessageId: `gmail:${parsed.messageId ?? `uid-${uid}`}`,
        from: parsed.from?.value[0]?.address ?? "",
        to: toList,
        subject: parsed.subject ?? "",
        text: parsed.text ?? "",
        html: typeof parsed.html === "string" ? parsed.html : null,
        headers,
        messageId: parsed.messageId ?? null,
        inReplyTo: parsed.inReplyTo ?? null,
        references: refs,
        receivedAt: parsed.date ?? new Date(),
      });
    }
  } finally {
    lock.release();
  }
  return {
    emails,
    markSeen: async (uids: number[]) => {
      if (uids.length) await client.messageFlagsAdd(uids.map(String).join(","), ["\\Seen"], { uid: true });
    },
    close: async () => {
      await client.logout().catch(() => undefined);
    },
  };
}
