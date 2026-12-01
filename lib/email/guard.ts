// The outbound guard (build prompt §9b). Runs before EVERY send. Pure.
// Any failing check blocks the send; checks 8–9 decide simulate-vs-send, never block.

import { findMoneyMentions } from "../roster/money";
import { isReservedDomain } from "./reserved";
import { ADMIN_ALERT_SUBJECT_PREFIX, DIGEST_SUBJECT_PREFIX, escalationSubject, lateNoticeSubjectPrefix, REJECTION_SUBJECT, SUMMARY_SUBJECT } from "./subjects";

export type OutKind =
  | "invite" | "counter" | "clarification" | "reminder" | "confirmation" | "polite_no" | "thanks" | "holding"
  | "escalation" | "summary" | "rejection" | "admin_alert"
  /** V3 §6.3: the manager's one-tap reply to an escalated creator (approve / decline politely). */
  | "decision_reply"
  /** V3 §6.5: the optional morning digest (manager mail, off by default). */
  | "digest"
  /** V5 B (D69): one polite acknowledgement of a reply that arrived after the invitation closed. */
  | "late_ack"
  /** V5 B (D69): the manager's notice of that late reply. */
  | "late_notice";

export const CREATOR_KINDS: OutKind[] = ["invite", "counter", "clarification", "reminder", "confirmation", "polite_no", "thanks", "holding", "decision_reply", "late_ack"];
export const MAX_CREATOR_EMAILS = 6;

export interface GuardInput {
  kind: OutKind;
  to: string;
  subject: string;
  bodyText: string;
  runStatus: "REJECTED" | "ACTIVE" | "COMPLETE";
  runMode: "live" | "sandbox";
  liveSending: boolean;
  /** Manager emails named in the file (allowed recipients for manager mail). */
  managerEmails: string[];
  suppressed: boolean;
  invitation?: {
    inviteId: string;
    creatorEmail: string;
    /** State BEFORE the transition that produced this email. */
    stateBefore: string;
    standardFee: number;
    maxFee: number;
    agreedFee: number | null;
    currentOffer: number;
    counterAllowed: boolean;
    /** Creator emails already created for this invitation (excluding this one). */
    outboundCount: number;
    /** V5 B: a late reply on this invitation was already acknowledged. */
    lateAckSent?: boolean;
  };
}

export interface GuardCheck {
  id: number;
  name: string;
  pass: boolean;
  detail: string;
}

export interface GuardResult {
  ok: boolean;
  checks: GuardCheck[];
  simulate: boolean;
  simulateReason: string | null;
  blockedReason: string | null;
}

const TERMINAL = ["CONFIRMED", "DECLINED", "NO_RESPONSE", "ESCALATED"];
const HOLDING_FORBIDDEN = [
  /\bwe agree\b/i, /\bagreed\b/i, /\bapproved?\b/i, /\bwe accept\b/i, /\baccepted\b/i, /\byes,? (?:we|you) can\b/i,
  /\bthat'?s fine\b/i, /\bno problem\b/i, /\bwe can'?t\b/i, /\bwe cannot\b/i, /\bwe won'?t\b/i, /\bnot possible\b/i,
  /\bdeclined?\b/i, /\brefuse/i, /\bunfortunately\b/i, /\bwe can offer\b/i, /\bwe'?re happy to\b/i,
];

export function runGuard(g: GuardInput): GuardResult {
  const checks: GuardCheck[] = [];
  const isCreator = CREATOR_KINDS.includes(g.kind);
  const isManagerMail = g.kind === "escalation" || g.kind === "summary" || g.kind === "rejection" || g.kind === "admin_alert" || g.kind === "digest" || g.kind === "late_notice";

  // 1. Rejected runs may only send the rejection notice (to managers).
  checks.push({
    id: 1,
    name: "Run not rejected",
    pass: g.runStatus !== "REJECTED" || g.kind === "rejection",
    detail: g.runStatus === "REJECTED" ? (g.kind === "rejection" ? "rejected run: rejection notice to manager allowed" : "rejected run: only the rejection notice may be sent") : "run accepted",
  });

  // 2. Suppression (manager mail exempt). Manager mail must go to a manager named in the file.
  if (isManagerMail) {
    const okRecipient = g.managerEmails.includes(g.to.toLowerCase());
    checks.push({ id: 2, name: "Recipient allowed", pass: okRecipient, detail: okRecipient ? "manager named in the file" : `"${g.to}" is not a manager_email in this file` });
  } else {
    checks.push({ id: 2, name: "Recipient not suppressed", pass: !g.suppressed, detail: g.suppressed ? `${g.to} asked not to be emailed` : "not on the suppression list" });
  }

  // 3. Invitation not already terminal (closing emails are part of the transition).
  if (g.kind === "decision_reply") {
    // The manager's reply is only for an invitation that is waiting on her decision.
    const inv = g.invitation;
    const pass = !!inv && inv.stateBefore === "ESCALATED";
    checks.push({ id: 3, name: "Invitation waiting on the manager", pass, detail: inv ? `state: ${inv.stateBefore}` : "no invitation" });
  } else if (g.kind === "late_ack") {
    // V5 B: the one email allowed on a closed invitation — once.
    const inv = g.invitation;
    const pass = !!inv && TERMINAL.includes(inv.stateBefore) && !inv.lateAckSent;
    checks.push({ id: 3, name: "Late reply acknowledged once", pass, detail: !inv ? "no invitation" : !TERMINAL.includes(inv.stateBefore) ? `state ${inv.stateBefore}: the conversation is still open` : inv.lateAckSent ? "a late reply was already acknowledged" : `state ${inv.stateBefore}: first late reply` });
  } else if (isCreator) {
    const inv = g.invitation;
    const pass = !!inv && !TERMINAL.includes(inv.stateBefore);
    checks.push({ id: 3, name: "Invitation still open", pass, detail: inv ? `state before this email: ${inv.stateBefore}` : "no invitation" });
  } else checks.push({ id: 3, name: "Invitation still open", pass: true, detail: "not a creator email" });

  // 4. Subjects.
  let subjectOk = true;
  let subjectDetail = "";
  if (isCreator) {
    const prefix = `[${g.invitation?.inviteId ?? "?"}]`;
    subjectOk = g.subject.startsWith(prefix) && !/[\r\n]/.test(g.subject);
    subjectDetail = subjectOk ? `starts with ${prefix}` : `must start with ${prefix}`;
  } else if (g.kind === "escalation") {
    const want = escalationSubject(g.invitation?.inviteId ?? "?");
    subjectOk = g.subject === want;
    subjectDetail = subjectOk ? `exactly "${want}"` : `must be exactly "${want}"`;
  } else if (g.kind === "late_notice") {
    const want = lateNoticeSubjectPrefix(g.invitation?.inviteId ?? "?");
    subjectOk = g.subject.startsWith(want) && !/[\r\n]/.test(g.subject);
    subjectDetail = subjectOk ? `starts with "${want}"` : `must start with "${want}"`;
  } else if (g.kind === "summary") {
    subjectOk = g.subject === SUMMARY_SUBJECT;
    subjectDetail = subjectOk ? `exactly "${SUMMARY_SUBJECT}"` : `must be exactly "${SUMMARY_SUBJECT}"`;
  } else if (g.kind === "admin_alert") {
    subjectOk = g.subject.startsWith(ADMIN_ALERT_SUBJECT_PREFIX);
    subjectDetail = subjectOk ? "operator alert subject" : `must start with "${ADMIN_ALERT_SUBJECT_PREFIX}"`;
  } else if (g.kind === "digest") {
    subjectOk = g.subject.startsWith(DIGEST_SUBJECT_PREFIX) && !/[\r\n]/.test(g.subject);
    subjectDetail = subjectOk ? "morning digest subject" : `must start with "${DIGEST_SUBJECT_PREFIX}"`;
  } else if (g.kind === "rejection") {
    subjectOk = g.subject === REJECTION_SUBJECT;
    subjectDetail = subjectOk ? "rejection subject" : `must be "${REJECTION_SUBJECT}"`;
  }
  checks.push({ id: 4, name: "Subject format", pass: subjectOk, detail: subjectDetail });

  // 5. Money check (creator emails): currency-marked amounts must be in the allowed set;
  //    no amount of any kind above max_fee.
  if (isCreator && g.invitation) {
    const inv = g.invitation;
    const allowed = new Set<number>([inv.standardFee, inv.currentOffer]);
    if (inv.agreedFee !== null) allowed.add(inv.agreedFee);
    if (inv.counterAllowed) allowed.add(inv.maxFee);
    const problems: string[] = [];
    const managerWritten = g.kind === "decision_reply"; // the manager may name any fee up to max, never above
    for (const m of findMoneyMentions(g.bodyText)) {
      if (m.value > inv.maxFee) problems.push(`"${m.raw}" (${m.value}) is above max ${inv.maxFee}`);
      else if (!managerWritten && (m.currencyMarked || m.suffixed) && !allowed.has(m.value)) problems.push(`"${m.raw}" is not one of the allowed amounts`);
    }
    checks.push({ id: 5, name: "Money check", pass: problems.length === 0, detail: problems.length ? problems.join("; ") : `amounts within {${[...allowed].sort((a, b) => a - b).join(", ")}} and ≤ max ${inv.maxFee}` });
  } else checks.push({ id: 5, name: "Money check", pass: true, detail: "not a creator email" });

  // 6. Holding notes never agree or refuse.
  if (g.kind === "holding") {
    const hit = HOLDING_FORBIDDEN.find((re) => re.test(g.bodyText));
    checks.push({ id: 6, name: "Holding note neutral", pass: !hit, detail: hit ? `contains agree/refuse language (${hit.source})` : "neither agrees nor refuses" });
  } else checks.push({ id: 6, name: "Holding note neutral", pass: true, detail: "not a holding note" });

  // 7. Loop brake.
  if (isCreator) {
    const n = g.invitation?.outboundCount ?? 0;
    checks.push({ id: 7, name: "Per-invitation cap", pass: n < MAX_CREATOR_EMAILS, detail: `${n} creator email(s) before this; cap ${MAX_CREATOR_EMAILS}` });
  } else checks.push({ id: 7, name: "Per-invitation cap", pass: true, detail: "not a creator email" });

  // 8–9. Simulation (never blocks).
  const reserved = isReservedDomain(g.to);
  const sandbox = g.runMode === "sandbox" || !g.liveSending;
  checks.push({ id: 8, name: "Reserved test domain", pass: true, detail: reserved ? "reserved domain → simulated (D8)" : "real domain" });
  checks.push({ id: 9, name: "Live sending", pass: true, detail: sandbox ? (g.runMode === "sandbox" ? "sandbox run → simulated" : "live sending switched off → simulated") : "live" });

  const failed = checks.filter((c) => !c.pass);
  return {
    ok: failed.length === 0,
    checks,
    simulate: reserved || sandbox,
    simulateReason: reserved ? "simulated (reserved test domain)" : sandbox ? (g.runMode === "sandbox" ? "simulated (sandbox run)" : "simulated (live sending off)") : null,
    blockedReason: failed.length ? failed.map((c) => `Check ${c.id} ${c.name}: ${c.detail}`).join(" | ") : null,
  };
}
