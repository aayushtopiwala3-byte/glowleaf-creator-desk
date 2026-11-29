// V3 §3 — say it like a founder. The UI's single dictionary from engine states to founder words.
// Emails, the summary and the API keep the brief's exact statuses; only the UI uses these words.

import { formatInr } from "../format";

export type FounderKey = "waiting" | "talking" | "needs" | "locked" | "passed" | "noreply" | "handled";
export type BoardColumn = "waiting" | "talking" | "needs" | "locked" | "out";

export const COLUMN_TITLES: Record<BoardColumn, string> = { waiting: "Waiting", talking: "Talking", needs: "Needs you", locked: "Locked", out: "Out" };
export const COLUMN_HINTS: Record<BoardColumn, string> = {
  waiting: "Invited, no reply yet",
  talking: "Mid-conversation",
  needs: "Your call",
  locked: "Deal agreed",
  out: "Passed, no reply, or handled by you",
};

export interface InvLike {
  state: string;
  finalStatus: string | null;
  finalReason: string | null;
  agreedFee: number | null;
  currentOffer: number;
  maxFee: number;
  standardFee: number;
  reminderUsed: boolean;
  escalationReason?: string | null;
}

export interface Resolution {
  decision: string;
  decidedAt: Date;
  note?: string | null;
}

export interface FounderStatus {
  key: FounderKey;
  label: string;
  sub: string;
  column: BoardColumn;
}

const PASSED_SUB: Record<string, string> = {
  "asked not to be emailed": "Opted out",
  "previously asked not to be emailed": "Opted out earlier",
  "wants more than the approved max": "Wanted above your max",
  "refused the max": "Wanted above your max",
  declined: "Said no",
  "still unclear after clarification": "Unclear twice — treated as a no",
};

const DECISION_WORD: Record<string, string> = { approved: "approved", declined: "declined", self: "replying yourself" };

export function topicFromReason(reason: string | null | undefined): string {
  const r = (reason ?? "").replace(/^asked for /, "");
  if (/system guard/.test(r)) return "a safety check stopped an email";
  if (/exclusiv/.test(r)) return "exclusivity";
  if (/usage rights|ads/.test(r)) return "using their content in ads";
  if (/deadline/.test(r)) return "a different posting date";
  if (/deliverables/.test(r)) return "different deliverables";
  if (/payment/.test(r)) return "payment terms";
  return r || "something new";
}

export function founderStatus(inv: InvLike, resolution?: Resolution | null): FounderStatus {
  const s = inv.finalStatus ?? inv.state;
  switch (s) {
    case "INVITED":
      return { key: "waiting", label: "Waiting", sub: inv.reminderUsed ? "Nudged — waiting for a reply" : "Waiting for first reply", column: "waiting" };
    case "COUNTERED":
      return { key: "talking", label: "Talking", sub: `Offered your max, ${formatInr(inv.currentOffer)}`, column: "talking" };
    case "CLARIFYING":
      return { key: "talking", label: "Talking", sub: "Asked them to clarify", column: "talking" };
    case "CONFIRMED":
      return { key: "locked", label: "Locked", sub: `${formatInr(inv.agreedFee)} agreed`, column: "locked" };
    case "ESCALATED":
      if (resolution) {
        return { key: "handled", label: "Handled", sub: `Resolved — ${DECISION_WORD[resolution.decision] ?? resolution.decision} ${topicFromReason(inv.escalationReason ?? inv.finalReason)}`, column: "out" };
      }
      return { key: "needs", label: "Needs you", sub: `Asked about ${topicFromReason(inv.escalationReason ?? inv.finalReason)}`, column: "needs" };
    case "DECLINED":
      return { key: "passed", label: "Passed", sub: PASSED_SUB[inv.finalReason ?? ""] ?? "Passed", column: "out" };
    case "NO_RESPONSE":
      return { key: "noreply", label: "No reply", sub: inv.finalReason === "window closed" ? "Campaign window closed" : "No reply after a nudge", column: "out" };
    default:
      return { key: "waiting", label: "Waiting", sub: "", column: "waiting" };
  }
}

/** Fee chip text on a creator card. */
export function feeChip(inv: InvLike, askedFee: number | null): string {
  const s = inv.finalStatus ?? inv.state;
  if (s === "CONFIRMED") return `${formatInr(inv.agreedFee)} locked`;
  if (s === "COUNTERED") return `Offered ${formatInr(inv.currentOffer)}`;
  if (askedFee !== null && s !== "DECLINED" && s !== "NO_RESPONSE") return `Asked ${askedFee > inv.maxFee ? "above max" : formatInr(askedFee)}`;
  return `Offered ${formatInr(inv.currentOffer)}`;
}

// ---- Time, always IST -------------------------------------------------------------------------
const istTimeFmt = new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", hour: "numeric", minute: "2-digit", hour12: true });
const istDayFmt = new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short" });
const istHourFmt = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Kolkata", hour: "2-digit", hour12: false });

/** "7:45 PM" */
export function istTime(d: Date): string {
  return istTimeFmt.format(d).replace("am", "AM").replace("pm", "PM");
}

/** "29 Nov, 7:12 PM" (drops the day when it's today) */
export function istWhen(d: Date, now = new Date()): string {
  const sameDay = istDayFmt.format(d) === istDayFmt.format(now);
  return sameDay ? istTime(d) : `${istDayFmt.format(d)}, ${istTime(d)}`;
}

/** "in 1 h 52 min" / "4 min ago" */
export function relative(target: Date, now = new Date()): string {
  const ms = target.getTime() - now.getTime();
  const abs = Math.abs(ms);
  const min = Math.round(abs / 60000);
  let t: string;
  if (abs < 45000) t = "a moment";
  else if (min < 60) t = `${min} min`;
  else if (min < 48 * 60) t = `${Math.floor(min / 60)} h${min % 60 ? ` ${min % 60} min` : ""}`;
  else t = `${Math.round(min / 1440)} days`;
  if (t === "a moment") return ms >= 0 ? "in a moment" : "just now";
  return ms >= 0 ? `in ${t}` : `${t} ago`;
}

export function greeting(now = new Date()): string {
  const h = Number(istHourFmt.format(now));
  return h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening";
}

/** Human campaign name: most common `campaign` value; "Glow Serum Launch + 1 more" if several. */
export function campaignName(values: string[], fallback = "Untitled campaign"): string {
  const counts = new Map<string, number>();
  for (const v of values.map((x) => x.trim()).filter(Boolean)) counts.set(v, (counts.get(v) ?? 0) + 1);
  if (!counts.size) return fallback;
  const sorted = [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  return sorted.length > 1 ? `${sorted[0][0]} + ${sorted.length - 1} more` : sorted[0][0];
}

export function initialsOf(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  return ((parts[0]?.[0] ?? "?") + (parts.length > 1 ? parts[parts.length - 1][0] : "")).toUpperCase();
}

export function plural(n: number, one: string, many = `${one}s`): string {
  return `${n} ${n === 1 ? one : many}`;
}
