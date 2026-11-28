// Strip quoted history, signatures and disclaimers from a creator reply so the reader only sees
// what the creator actually wrote this time ("send less").

import EmailReplyParser from "email-reply-parser";

const CUT_MARKERS: RegExp[] = [
  /^\s*On\s.+wrote:\s*$/im, // Gmail / Apple: "On Mon, 1 Dec 2026 at 10:00, X <x@y> wrote:"
  /^\s*On\s.+\n.+wrote:\s*$/im, // wrapped over two lines
  /^\s*-{2,}\s*Original Message\s*-{2,}/im,
  /^\s*-{2,}\s*Forwarded message\s*-{2,}/im,
  /^\s*_{5,}\s*$/m, // Outlook separator line
  /^\s*From:\s.+$/im, // Outlook header block
  /^\s*Sent from my (iPhone|iPad|Android|phone|mobile|Samsung|Galaxy).*$/im,
  /^\s*Get Outlook for .*$/im,
  /^\s*(?:Disclaimer|CONFIDENTIALITY NOTICE|This email and any attachments)[:\s].*$/im,
  /^\s*--\s*$/m, // signature delimiter
];

export function cleanReply(raw: string): string {
  if (!raw) return "";
  let text = raw.replace(/\r\n?/g, "\n");

  // Library pass (GitHub's email_reply_parser port): keeps visible, non-quoted fragments.
  try {
    const visible = new EmailReplyParser().parseReply(text).trim();
    if (visible) text = visible;
  } catch {
    // fall through to our own rules
  }

  // Our own rules: cut at the first quote marker.
  let cut = text.length;
  for (const re of CUT_MARKERS) {
    const m = re.exec(text);
    if (m && m.index < cut && m.index > 0) cut = m.index;
    else if (m && m.index === 0 && re.source.includes("wrote")) cut = 0;
  }
  text = text.slice(0, cut);

  // Drop lines that are quoted with ">".
  text = text
    .split("\n")
    .filter((l) => !/^\s*>/.test(l))
    .join("\n");

  return text.replace(/\n{3,}/g, "\n\n").trim();
}

/** HTML → plain text fallback for replies that arrive without a text part. */
export function htmlToText(html: string): string {
  return html
    .replace(/<blockquote[\s\S]*?<\/blockquote>/gi, "\n")
    .replace(/<div class="gmail_quote[\s\S]*$/i, "\n")
    .replace(/<(br|\/p|\/div|\/li|\/tr)\s*\/?>/gi, "\n")
    .replace(/<style[\s\S]*?<\/style>/gi, "")
    .replace(/<script[\s\S]*?<\/script>/gi, "")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&#8377;|&#x20b9;/gi, "₹")
    .replace(/[ \t]+/g, " ")
    .replace(/\n\s*\n\s*\n+/g, "\n\n")
    .trim();
}

/** Whitespace/case-insensitive containment, used by the checker to verify AI quotes. */
export function normForQuote(s: string): string {
  return s
    .toLowerCase()
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/\s+/g, " ")
    .trim();
}

export function quoteAppears(quote: string, text: string): boolean {
  const q = normForQuote(quote);
  if (!q) return false;
  return normForQuote(text).includes(q);
}
