// Email transport adapter, chosen by EMAIL_PROVIDER (build prompt §7.3).

import { getEnv } from "../env";

export interface OutboundEmail {
  to: string;
  from: string;
  replyTo: string | null;
  subject: string;
  text: string;
  html: string;
  headers: Record<string, string>;
  ourMessageId: string;
}

export interface SendResult {
  ok: boolean;
  providerId?: string;
  /** RFC Message-ID the provider actually used, if known. */
  messageId?: string;
  error?: string;
  retryable?: boolean;
}

export interface InboundEmail {
  providerMessageId: string;
  from: string;
  to: string[];
  subject: string;
  text: string;
  html: string | null;
  headers: Record<string, string>;
  messageId: string | null;
  inReplyTo: string | null;
  references: string[];
  receivedAt: Date;
}

export interface Transport {
  name: "resend" | "gmail";
  send(e: OutboundEmail): Promise<SendResult>;
}

export function providerName(): "resend" | "gmail" {
  return getEnv().EMAIL_PROVIDER;
}

/** Sender address (From) and a domain for our own Message-IDs. */
export function senderIdentity(brandSenderName: string): { from: string; domain: string } {
  const e = getEnv();
  if (e.EMAIL_PROVIDER === "gmail") {
    const user = e.GMAIL_USER ?? "unset@gmail.com";
    return { from: `"${brandSenderName.replace(/"/g, "")}" <${user}>`, domain: user.split("@")[1] ?? "gmail.com" };
  }
  const from = e.EMAIL_FROM ?? `${brandSenderName} <outreach@${e.INBOUND_DOMAIN ?? "example.invalid"}>`;
  const m = /@([^>\s]+)/.exec(from);
  return { from, domain: m?.[1] ?? e.INBOUND_DOMAIN ?? "glowleaf.local" };
}

/** Reply-To address that routes a reply back to one invitation even if the subject is edited. */
export function replyAddress(token: string): string | null {
  const e = getEnv();
  if (e.EMAIL_PROVIDER === "gmail") {
    if (!e.GMAIL_USER) return null;
    const [local, domain] = e.GMAIL_USER.split("@");
    return `${local}+${token}@${domain}`;
  }
  return e.INBOUND_DOMAIN ? `${token}@${e.INBOUND_DOMAIN}` : null;
}

/** Extract an invitation token (inv-xxx.yyyyyy) from any of the recipient addresses. */
export function tokenFromAddresses(addrs: string[]): string | null {
  for (const a of addrs) {
    const m = /(?:^|[+<\s"])(inv-[a-z0-9-]+\.[a-z0-9]{4,10})@/i.exec(a);
    if (m) return m[1].toLowerCase();
  }
  return null;
}

export async function getTransport(): Promise<Transport> {
  if (providerName() === "gmail") {
    const { gmailTransport } = await import("./gmail");
    return gmailTransport;
  }
  const { resendTransport } = await import("./resend");
  return resendTransport;
}
