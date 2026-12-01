// V4 §2 — every on-screen string a founder reads, in one place, in plain English. No codes, no system
// words, no raw field names. (Status words live in lib/ui/copy.ts and are re-exported here.)
// Emails, the summary lines and the API are NOT built from this file — they keep the brief's exact text.

import { formatInr } from "./format";

export * from "./ui/copy";

// ---- Field names --------------------------------------------------------------------------------------
export const FIELD_WORDS: Record<string, string> = {
  creator_id: "creator ID",
  manager_email: "manager's email",
  post_deadline: "posting date",
  standard_fee: "standard fee",
  max_fee: "max fee",
  invite_id: "invite code",
};

/** Replace raw column names in a sentence with the words a founder uses. */
export function plainFields(text: string): string {
  let t = text;
  for (const [k, v] of Object.entries(FIELD_WORDS)) t = t.replace(new RegExp(`\\b${k}\\b`, "g"), v);
  return t;
}

const isoDate = (iso: string): string => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!m) return iso;
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  return `${Number(m[3])} ${months[Number(m[2]) - 1]} ${m[1]}`;
};

// ---- Upload: problems and tidy-ups --------------------------------------------------------------------
export interface IssueLike {
  code: string;
  level: string;
  sheet: string | null;
  row: number | null;
  field: string | null;
  value: unknown;
  message: string;
  fix: string;
}

/** A problem the founder must fix: the sentence and the "How to fix" line, without codes or field names. */
export function plainProblem(i: IssueLike): { message: string; fix: string } {
  return { message: plainFields(i.message).replace(/\s*\(D\d+\)/g, ""), fix: plainFields(i.fix).replace(/\s*\(D\d+\)/g, "") };
}

const cell = (v: unknown) => (v === null || v === undefined ? "" : String(v));

/** One tidy-up in plain words (no codes). Null = not a tidy-up (a real warning the founder should read). */
function tidyLine(i: IssueLike): string | null {
  const v = cell(i.value);
  switch (i.code) {
    case "N-01":
      return `Sheet "${v}" matched`;
    case "N-02":
      return `Column "${v}" matched`;
    case "N-03":
      return `Email "${v.trim()}" tidied (capitals and spaces ignored)`;
    case "N-04": {
      const n = /read as (\d+(?:\.\d+)?)/.exec(i.message)?.[1];
      return `"${v}" read as ${n ? formatInr(Number(n)) : "a number"}`;
    }
    case "N-05": {
      const iso = /(\d{4}-\d{2}-\d{2})/.exec(i.message)?.[1];
      return `"${v}" read as ${iso ? isoDate(iso) : "a date"}`;
    }
    case "N-06":
      return `Extra column "${v}" ignored`;
    case "N-07":
      return `Sheet "${v}" ignored`;
    case "N-08":
      return `Creator ID "${v}" matched (letter case ignored)`;
    case "V-15":
      return `Duplicate creator row removed`;
    default:
      return null;
  }
}

const GROUP_LABEL: Record<string, (n: number) => string> = {
  "N-02": (n) => `Column headings matched — ${n} columns`,
  "N-03": (n) => `Email addresses tidied (capitals and spaces ignored) — ${n} rows`,
  "N-04": (n) => `Fees written like "₹10,000" or "14k" read correctly — ${n} cells`,
  "N-05": (n) => `Dates in DD/MM format read correctly — ${n} rows`,
  "N-06": (n) => `Extra columns ignored — ${n}`,
  "N-07": (n) => `Extra sheets ignored — ${n}`,
  "N-08": (n) => `Creator IDs matched with different capitals — ${n} rows`,
  "V-15": (n) => `Duplicate creator rows removed — ${n}`,
};

export interface TidyUps {
  count: number;
  headline: string;
  lines: string[];
  /** Warnings worth reading (past dates, shared emails, …) — shown as plain sentences. */
  notes: string[];
}

export function tidyUps(warnings: IssueLike[]): TidyUps {
  const byCode = new Map<string, IssueLike[]>();
  const notes: string[] = [];
  for (const w of warnings) {
    if (w.level === "INFO") {
      notes.push(plainProblem(w).message);
      continue;
    }
    if (tidyLine(w) === null) {
      notes.push(plainProblem(w).message);
      continue;
    }
    byCode.set(w.code, [...(byCode.get(w.code) ?? []), w]);
  }
  const lines: string[] = [];
  let count = 0;
  for (const [code, list] of byCode) {
    count += list.length;
    if (list.length >= 3 && code === "N-05" && !list.every((w) => /DD\/MM/.test(w.message))) lines.push(`Dates read correctly — ${list.length} rows`);
    else if (list.length >= 3 && GROUP_LABEL[code]) lines.push(GROUP_LABEL[code](list.length));
    else for (const w of list) lines.push(tidyLine(w)!);
  }
  return { count, headline: count ? `We tidied ${count} small thing${count === 1 ? "" : "s"} in your file — nothing for you to fix.` : "", lines, notes };
}

// ---- Engine states → founder words --------------------------------------------------------------------
const STATE_WORD: Record<string, string> = {
  INVITED: "Waiting for reply",
  COUNTERED: "Talking",
  CLARIFYING: "Talking",
  ESCALATED: "Needs you",
  CONFIRMED: "Locked",
  DECLINED: "Passed",
  NO_RESPONSE: "No reply",
};

export function stateWord(state: string | null | undefined): string {
  return STATE_WORD[state ?? ""] ?? "";
}

/** "Waiting for reply → Needs you", "Invite sent", or null for lines that say nothing (no change / internal). */
export function changeLine(from: string, to: string): string | null {
  if (from === "NEW" && to === "INVITED") return "Invite sent";
  if (from === "INVITED_PENDING" || to === "INVITED_PENDING") return null;
  if (from === to) return null;
  const a = from === "NEW" ? "" : stateWord(from);
  const b = stateWord(to);
  if (!b) return null;
  return a ? `${a} → ${b}` : b;
}

// ---- Why this happened (drawer) -----------------------------------------------------------------------
export const WHY_TITLE = "Why this happened";
export const TIMELINE_INTRO = "Every email between you and this creator.";
export const AI_SUMMARY_LABEL = "AI's summary (for context — decisions use their exact words):";
export const QUOTE_FOUND = "✓ found in their email";
export const SAFETY_ALL_PASSED = "Safety checks: all passed ✓";
export const SAFETY_STOPPED = "Safety checks: we held this email";

export const READER_WORDS: Record<string, string> = {
  ai: "Read by AI, double-checked against their exact words",
  rules: "Read by our fixed rules (no AI)",
  rules_fallback: "Read by our fixed rules — AI was unavailable",
};

/** What a decision means, in one plain sentence (no rule IDs). */
export function ruleSentence(ruleId: string, first: string): string {
  const r = ruleId.replace("+GUARD", "");
  const s: Record<string, string> = {
    "R-01": `We invited ${first} at your standard fee.`,
    "R-02": `${first}'s auto-reply was ignored.`,
    "R-03": `${first} asked not to be emailed again, so we never will.`,
    "R-04": `${first} asked for something new — that's your call, so we paused.`,
    "R-05": `${first} said no, so we thanked them.`,
    "R-06": `${first} said yes to our offer.`,
    "R-07": `${first} named one fee within your max, so we agreed it.`,
    "R-08": `${first} asked above your max, so we offered your max once.`,
    "R-09": `${first} still wanted more than your max, so we closed it politely.`,
    "R-10": `${first}'s reply wasn't clear, so we asked once (a second unclear reply counts as a no).`,
    "R-11": `No reply, so we sent one friendly nudge.`,
    "R-12": `Still no reply after the nudge, so we stopped.`,
    "R-13": `The campaign window closed before ${first} finished.`,
    D13: `${first} wrote again after it was settled. Nothing changed; the first time, we thanked them once and told you.`,
    "V-28": `${first} opted out earlier, so we didn't email them.`,
    MANAGER: `Your decision.`,
  };
  return s[r] ?? "";
}

/** What would change the outcome, in plain words (or null). */
export function whatWouldChange(state: string, first: string, inv: { currentOffer: number; maxFee: number }): string | null {
  switch (state) {
    case "INVITED":
      return `A yes locks ${first} at ${formatInr(inv.currentOffer)}; one fee up to ${formatInr(inv.maxFee)} locks that fee; silence gets one nudge.`;
    case "COUNTERED":
      return `A yes locks ${first} at ${formatInr(inv.currentOffer)}; asking above it again closes it politely.`;
    case "CLARIFYING":
      return `A clear yes, or one fee up to ${formatInr(inv.maxFee)}, settles it; another unclear reply counts as a no.`;
    default:
      return null;
  }
}

export const INTENT_OPTIONS: { value: string; label: string }[] = [
  { value: "accept", label: "Said yes" },
  { value: "counter", label: "Asked for a different fee" },
  { value: "decline", label: "Said no" },
  { value: "opt_out", label: "Asked us to stop emailing" },
  { value: "unclear", label: "Wasn't clear" },
  { value: "question", label: "Asked a question" },
];

export const REQUEST_WORDS: Record<string, string> = {
  exclusivity: "exclusivity",
  usage_rights: "using their content in ads",
  deadline: "a different posting date",
  deliverables: "different deliverables",
  payment_terms: "payment terms",
  other: "something new",
};

// ---- Safety checks (§2.1) -----------------------------------------------------------------------------
export interface SafetyCtx {
  name: string;
  max: number;
  /** the amount that tripped the money check, if any */
  amount?: number | null;
  count?: number | null;
}

export function safetyPass(id: number, c: SafetyCtx, detail = ""): string {
  switch (id) {
    case 1:
      return "Your file was valid";
    case 2:
      return /manager/.test(detail) ? "Sent only to a manager named in your file" : "They haven't asked us to stop emailing";
    case 3:
      return "This conversation is still open";
    case 4:
      return "Subject starts with the invite code (INV-…)";
    case 5:
      return /not a creator email/.test(detail) ? "No fee in a creator email to check" : `No fee above the approved max (${formatInr(c.max)})`;
    case 6:
      return "The note neither agrees nor refuses";
    case 7:
      return `Not too many emails to ${c.name}`;
    case 8:
      return /reserved/.test(detail) ? "Test address — shown here, not sent" : "A real address";
    case 9:
      return /sandbox|simulated/.test(detail) ? "Practice campaign — shown here, not sent" : "Real email";
    default:
      return "";
  }
}

export function safetyStop(id: number, c: SafetyCtx): string {
  switch (id) {
    case 1:
      return "Your file had problems, so nothing goes to creators";
    case 2:
      return `${c.name} asked us not to email them, so we didn't`;
    case 3:
      return "This conversation was already closed, so we didn't email again";
    case 4:
      return "The subject didn't start with the invite code, so we held it";
    case 5:
      return c.amount ? `This email mentioned ${formatInr(c.amount)}, above ${c.name}'s approved max of ${formatInr(c.max)}, so we didn't send it` : `This email mentioned an amount that isn't one we offered, so we didn't send it`;
    case 6:
      return "The note sounded like a yes or a no, so we held it for you";
    case 7:
      return `We've already emailed ${c.name} ${c.count ?? 6} times, so we stopped`;
    default:
      return "A safety check held this email";
  }
}

/** Parse "Check 5 Money check: "50000" (50000) is above max 14000 | Check 7 …" into failing check ids + amount. */
export function parseBlocked(reason: string | null | undefined): { ids: number[]; amount: number | null; count: number | null } {
  const r = reason ?? "";
  const ids = [...r.matchAll(/Check (\d+)/g)].map((m) => Number(m[1]));
  const amount = /\((\d+(?:\.\d+)?)\) is above max/.exec(r)?.[1];
  const count = /(\d+) creator email\(s\) before this/.exec(r)?.[1];
  return { ids, amount: amount ? Number(amount) : null, count: count ? Number(count) : null };
}

/** One plain sentence for a Needs-you card or drawer when a safety check stopped an email. */
export function blockedSentence(reason: string | null | undefined, c: { name: string; max: number }): string {
  const p = parseBlocked(reason);
  const id = p.ids[0] ?? 0;
  const first = c.name.split(" ")[0];
  if (id === 5 && p.amount) return `We didn't send this email because it mentioned ${formatInr(p.amount)}, which is above ${first}'s approved maximum of ${formatInr(c.max)}.`;
  return `${safetyStop(id, { name: first, max: c.max, amount: p.amount, count: p.count })}.`;
}

/** §3: the invite itself was stopped because the file's own text mentions a fee above max. */
export function inviteBlockedSentence(reason: string | null | undefined, c: { name: string; max: number; pronoun?: string }): string {
  const p = parseBlocked(reason);
  const first = c.name.split(" ")[0];
  if (p.ids[0] === 5 && p.amount) {
    return `We didn't send ${first}'s invite: your file's deliverables mention ${formatInr(p.amount)}, above ${first}'s approved max of ${formatInr(c.max)}. Fix that row and upload again, or reply to ${first} yourself.`;
  }
  return `We didn't send ${first}'s invite — ${safetyStop(p.ids[0] ?? 0, { name: first, max: c.max, amount: p.amount, count: p.count }).replace(/^./, (x) => x.toLowerCase())}. Fix that row and upload again, or reply to ${first} yourself.`;
}

// ---- Delivery ------------------------------------------------------------------------------------------
export function deliveryTag(status: string, opts: { testAddress: boolean; practice: boolean }): string {
  if (status === "simulated") return opts.practice || !opts.testAddress ? "Practice — not actually sent" : "Test address — shown here, not actually sent";
  const m: Record<string, string> = { sent: "Sent", queued: "Sending…", sending: "Sending…", failed: "Couldn't send", blocked: "Held back by a safety check", bounced: "Bounced", processed: "Received", ignored: "Auto-reply, ignored", late: "Arrived after it closed", received: "Received" };
  return m[status] ?? "Received";
}

// ---- Replies waiting to be read (V5 A9) ----------------------------------------------------------------
export const REPLY_WAITING = ["received", "to_read", "queued_for_ai", "reading"];
export const READING_REPLY = "Reading this reply. We'll answer within a few minutes.";
export const STALE_REPLY = "This reply came in while the app was down for more than two hours, so we didn't answer it. Reply to them yourself if needed.";
export const READING_THEIR_REPLY = "Reading their reply…";
/** V5 B (D69): a reply that arrived after the invitation closed. */
export const LATE_REPLY_ACKED = "Replied after the campaign closed. We thanked them and told your manager.";
export const LATE_REPLY = "Replied after the campaign closed.";

// ---- Resolutions ---------------------------------------------------------------------------------------
export function resolutionNote(decision: string, first: string, topic: string, summarySent: boolean): string {
  const did = decision === "approved" ? `You approved ${topic} and replied to ${first}.` : decision === "declined" ? `You declined ${topic} politely and replied to ${first}.` : decision === "dismissed" ? `You dismissed this for ${first}.` : `You chose to reply to ${first} yourself.`;
  return `${did} ${summarySent ? `Your summary email (sent earlier) still lists ${first} under "needs you".` : `Your summary email will list ${first} under "needs you".`}`;
}

// ---- Summary block -------------------------------------------------------------------------------------
export const SUMMARY_LEGEND = "CONFIRMED = Locked · DECLINED = Passed · NO_RESPONSE = No reply · ESCALATED = Needs you";
/** On screen only: the running preview says "Still talking" where the API says PENDING. */
export function previewLine(line: string): string {
  return line.replace(/\|\s*PENDING\s*\|/, "| Still talking |");
}

// ---- Upload confirmation -------------------------------------------------------------------------------
export function invitesHeadline(n: number): string {
  return n === 0 ? "Nobody to invite" : `${n} invite${n === 1 ? "" : "s"} on ${n === 1 ? "its" : "their"} way`;
}
export const TEST_ADDRESS_NOTE = "It's a test address (example.com), so we show it here instead of sending it.";
export const TEST_ADDRESSES_NOTE = "They're test addresses (example.com), so we show them here instead of sending them.";
export const PRACTICE_NOTE = "Practice campaign — nothing is emailed; replies are played on screen.";

// ---- Practice ------------------------------------------------------------------------------------------
export const PRACTICE_UPLOAD = "Practice with this file (nothing is emailed)";
export const PRACTICE_TOOLS = "Practice tools";
export const SKIP_AHEAD = "Skip ahead 5 minutes";
export const CHECK_NOW = "Check for replies now";
export const REPLY_AS = "Reply as this creator";

export function quickReplies(c: { standardFee: number; maxFee: number }): { label: string; body: string }[] {
  const within = Math.round((c.standardFee + c.maxFee) / 2 / 500) * 500;
  const above = Math.round((c.maxFee * 1.4) / 500) * 500;
  return [
    { label: "Accept", body: "Sounds great, I'm in at that fee!" },
    { label: "Ask for more (within max)", body: `Could we do ₹${new Intl.NumberFormat("en-IN").format(within)}?` },
    { label: "Ask above max", body: `My rate for this is ₹${new Intl.NumberFormat("en-IN").format(above)}.` },
    { label: "Exclusivity", body: "Happy to do it — would this need to be exclusive? I work with other skincare brands." },
    { label: "Ad rights", body: "Will you be using my content in paid ads? That's priced separately." },
    { label: "Unclear", body: "Hmm, let me think about it." },
    { label: "Stop emailing", body: "Please don't email me again." },
    { label: "Out of office", body: "Auto-reply: I'm out of office until next week with limited access to email." },
  ];
}

// ---- Onboarding (§6) -----------------------------------------------------------------------------------
export const ONBOARDING = [
  { title: "Upload your roster", body: "One Excel file: who to invite, their standard fee and the most you'll pay." },
  { title: "We negotiate inside your limits", body: "We email every creator, nudge the quiet ones, and never go above the max you approved." },
  { title: "You decide only what needs you", body: "Exclusivity, ad rights or anything new comes to you — with a one-tap answer ready." },
];
