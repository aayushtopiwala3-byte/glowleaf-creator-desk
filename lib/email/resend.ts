// Resend adapter: send + fetch received emails (the webhook carries metadata only).

import { Resend } from "resend";
import { getEnv } from "../env";
import type { InboundEmail, OutboundEmail, SendResult, Transport } from "./transport";

let client: Resend | null = null;
function resend(): Resend {
  const key = getEnv().RESEND_API_KEY;
  if (!key) throw new Error("RESEND_API_KEY is not set");
  client ??= new Resend(key);
  return client;
}

export const resendTransport: Transport = {
  name: "resend",
  async send(e: OutboundEmail): Promise<SendResult> {
    try {
      const { data, error } = await resend().emails.send({
        from: e.from,
        to: [e.to],
        subject: e.subject,
        text: e.text,
        html: e.html,
        replyTo: e.replyTo ?? undefined,
        headers: { ...e.headers, "Message-ID": e.ourMessageId },
      });
      if (error || !data) {
        const status = (error as { statusCode?: number } | null)?.statusCode ?? null;
        return { ok: false, error: `${error?.name ?? "error"}: ${error?.message ?? "no data"}`, retryable: status === null || status === 429 || status >= 500 };
      }
      // Resend returns only its own id; the RFC Message-ID is looked up best-effort for threading.
      let messageId: string | undefined;
      try {
        const got = await resend().emails.get(data.id);
        const mid = (got.data as { message_id?: string } | null)?.message_id;
        if (mid) messageId = mid.startsWith("<") ? mid : `<${mid}>`;
      } catch {
        // non-fatal
      }
      return { ok: true, providerId: data.id, messageId: messageId ?? e.ourMessageId };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err), retryable: true };
    }
  },
};

export async function fetchReceivedEmail(emailId: string): Promise<InboundEmail> {
  const { data, error } = await resend().emails.receiving.get(emailId);
  if (error || !data) throw new Error(`Resend receiving.get failed: ${error?.message ?? "no data"}`);
  const d = data as unknown as {
    id: string;
    from: string;
    to: string[] | string;
    subject: string | null;
    text: string | null;
    html: string | null;
    headers: Record<string, string> | null;
    message_id?: string | null;
    created_at?: string;
    received_for?: string[];
    cc?: string[];
  };
  const headers: Record<string, string> = {};
  for (const [k, v] of Object.entries(d.headers ?? {})) headers[k.toLowerCase()] = String(v);
  const to = [...(Array.isArray(d.to) ? d.to : [d.to]), ...(d.received_for ?? []), ...(d.cc ?? [])].filter(Boolean);
  const refs = (headers["references"] ?? "").split(/\s+/).filter(Boolean);
  return {
    providerMessageId: `resend:${d.id}`,
    from: d.from,
    to,
    subject: d.subject ?? "",
    text: d.text ?? "",
    html: d.html,
    headers,
    messageId: d.message_id ?? headers["message-id"] ?? null,
    inReplyTo: headers["in-reply-to"] ?? null,
    references: refs,
    receivedAt: d.created_at ? new Date(d.created_at) : new Date(),
  };
}

export async function verifyResendWebhook(rawBody: string, h: { id: string | null; timestamp: string | null; signature: string | null }): Promise<unknown> {
  const secret = getEnv().RESEND_WEBHOOK_SECRET;
  if (!secret) throw new Error("RESEND_WEBHOOK_SECRET is not set");
  if (!h.id || !h.timestamp || !h.signature) throw new Error("missing svix headers");
  const { Webhook } = await import("svix");
  return new Webhook(secret).verify(rawBody, { "svix-id": h.id, "svix-timestamp": h.timestamp, "svix-signature": h.signature });
}
