// Deterministic email templates (build prompt §6.4). No AI writes outbound email (§6.3).
// Roster text is data: escaped in HTML, header-safe in subjects, never interpreted.

import { escapeHtml, formatDeadline, formatInr, formatIst } from "../format";
import type { ExtraType, LastAsked } from "../engine/types";
import type { Issue } from "../roster/types";
import { describeIssue } from "../roster/parse";
import { escalationSubject, followUpSubject, inviteSubject, lateNoticeSubject, REJECTION_SUBJECT, SUMMARY_SUBJECT } from "./subjects";

export interface Brand {
  name: string;
  senderName: string;
  signature: string;
}

export interface InvCtx {
  inviteId: string;
  creatorName: string;
  creatorEmail: string;
  campaign: string;
  deliverables: string;
  postDeadline: string;
  standardFee: number;
  maxFee: number;
}

export interface Rendered {
  subject: string;
  text: string;
  html: string;
}

function firstName(name: string): string {
  const n = name.trim().split(/\s+/)[0];
  return n || "there";
}

export function textToHtml(text: string): string {
  const paras = text.split(/\n{2,}/).map((p) => `<p style="margin:0 0 12px">${escapeHtml(p).replace(/\n/g, "<br>")}</p>`);
  return `<div style="font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.5;color:#1f2937">${paras.join("")}</div>`;
}

function render(subject: string, text: string): Rendered {
  return { subject, text, html: textToHtml(text) };
}

function sig(b: Brand): string {
  return b.signature || `${b.senderName}\n${b.name}`;
}

const STOP_FOOTER = "If you'd rather not hear from us, reply STOP.";

export function inviteEmail(b: Brand, i: InvCtx): Rendered {
  const text = [
    `Hi ${firstName(i.creatorName)},`,
    `${b.senderName} from ${b.name} here. We'd love to work with you on our campaign "${i.campaign}".`,
    `What we're asking for: ${i.deliverables}\nPosting deadline: ${formatDeadline(i.postDeadline)}\nFee: ${formatInr(i.standardFee)}`,
    `Reply YES to confirm, or reply with any questions.`,
    sig(b),
    STOP_FOOTER,
  ].join("\n\n");
  return render(inviteSubject(i.inviteId, i.campaign), text);
}

export function counterEmail(b: Brand, i: InvCtx): Rendered {
  const text = [
    `Hi ${firstName(i.creatorName)},`,
    `Thanks for getting back to us. We can't meet the fee you asked for, but we can offer ${formatInr(i.maxFee)} for ${i.deliverables}, posting by ${formatDeadline(i.postDeadline)}. This is the most we can offer for this campaign.`,
    `Reply YES to confirm.`,
    sig(b),
    STOP_FOOTER,
  ].join("\n\n");
  return render(followUpSubject(i.inviteId, i.campaign), text);
}

export function clarificationEmail(b: Brand, i: InvCtx, offer: number, ask: "fee" | "confirm"): Rendered {
  const question =
    ask === "fee"
      ? `To make sure we get this right: what fee did you have in mind for ${i.deliverables}, posting by ${formatDeadline(i.postDeadline)}? Please reply with one amount. Our current offer is ${formatInr(offer)}, and you can also reply YES to confirm it.`
      : `Could you confirm whether you'd like to go ahead at ${formatInr(offer)} for ${i.deliverables}, posting by ${formatDeadline(i.postDeadline)}? Reply YES to confirm, or NO if it's not for you.`;
  const text = [`Hi ${firstName(i.creatorName)},`, `Thanks for your reply. ${question}`, sig(b), STOP_FOOTER].join("\n\n");
  return render(followUpSubject(i.inviteId, i.campaign), text);
}

export function reminderEmail(b: Brand, i: InvCtx, offer: number, waitingOn: LastAsked): Rendered {
  let line: string;
  if (waitingOn === "counter") line = `Just checking whether ${formatInr(offer)} for ${i.deliverables}, posting by ${formatDeadline(i.postDeadline)}, works for you. Reply YES to confirm.`;
  else if (waitingOn === "clarification") line = `Just following up on our question: would you like to go ahead at ${formatInr(offer)} for ${i.deliverables}, posting by ${formatDeadline(i.postDeadline)}? Reply YES to confirm, or reply with the one fee you have in mind.`;
  else line = `Just checking in on our invitation for "${i.campaign}": ${formatInr(offer)} for ${i.deliverables}, posting by ${formatDeadline(i.postDeadline)}. Reply YES to confirm, or reply with any questions.`;
  const text = [`Hi ${firstName(i.creatorName)},`, line, sig(b), STOP_FOOTER].join("\n\n");
  return render(followUpSubject(i.inviteId, i.campaign), text);
}

export function confirmationEmail(b: Brand, i: InvCtx, agreedFee: number): Rendered {
  const text = [
    `Hi ${firstName(i.creatorName)},`,
    `Confirmed: ${formatInr(agreedFee)} for ${i.deliverables}, posting by ${formatDeadline(i.postDeadline)}.`,
    `Thank you — we're excited to work with you on "${i.campaign}". Our team will follow up with the product and brief.`,
    sig(b),
  ].join("\n\n");
  return render(followUpSubject(i.inviteId, i.campaign), text);
}

export function politeNoEmail(b: Brand, i: InvCtx): Rendered {
  const text = [
    `Hi ${firstName(i.creatorName)},`,
    `Thank you for considering this. Unfortunately our offer is the most we can do for this campaign, so we'll leave it here this time.`,
    `We'd love to work together on a future campaign.`,
    sig(b),
  ].join("\n\n");
  return render(followUpSubject(i.inviteId, i.campaign), text);
}

export function thanksEmail(b: Brand, i: InvCtx, variant: "decline" | "unclear"): Rendered {
  const line =
    variant === "decline"
      ? `Thanks for letting us know. We hope to work together another time.`
      : `Thanks for getting back to us. As we couldn't confirm the details, we'll leave this one for now. We hope to work together on a future campaign.`;
  const text = [`Hi ${firstName(i.creatorName)},`, line, sig(b)].join("\n\n");
  return render(followUpSubject(i.inviteId, i.campaign), text);
}

export const HOLDING_TOPIC: Record<ExtraType, string> = {
  exclusivity: "exclusivity",
  usage_rights: "using your content in ads",
  deliverable_change: "changing the deliverables",
  deadline_change: "the posting date",
  payment_terms: "payment terms",
  other: "your request",
};

export function holdingEmail(b: Brand, i: InvCtx, topic: ExtraType): Rendered {
  const text = [
    `Hi ${firstName(i.creatorName)},`,
    `Thanks — I've passed your question about ${HOLDING_TOPIC[topic]} to our brand manager, who will reply to you directly.`,
    sig(b),
  ].join("\n\n");
  return render(followUpSubject(i.inviteId, i.campaign), text);
}

/**
 * V5 B (D69): the one acknowledgement of a reply that arrived after the invitation closed. Written here,
 * never by AI. Only the CONFIRMED version names an amount (the agreed fee, ≤ max by construction); none
 * agrees to or refuses anything new.
 */
export function lateAckEmail(b: Brand, i: InvCtx, state: string, agreedFee: number | null): Rendered {
  const hi = `Hi ${firstName(i.creatorName)},`;
  let line: string;
  if (state === "CONFIRMED" && agreedFee !== null) {
    line = `Thanks for your note. Your collaboration on "${i.campaign}" is confirmed at ${formatInr(agreedFee)} for ${i.deliverables}, posting by ${formatDeadline(i.postDeadline)}. I've passed your message to our brand manager, who will reply to you directly.`;
  } else if (state === "ESCALATED") {
    line = `Thanks. Your message is with our brand manager, who is looking at your request and will reply to you directly.`;
  } else {
    line = `Thanks for getting back to us. Outreach for "${i.campaign}" has now closed, so I can't change anything from here, but I've passed your message to our brand manager, who will get back to you if there's a way to work together.`;
  }
  return render(followUpSubject(i.inviteId, i.campaign), [hi, line, sig(b)].join("\n\n"));
}

export const LATE_STATUS_WORD: Record<string, string> = { CONFIRMED: "Locked", DECLINED: "Passed", NO_RESPONSE: "No reply", ESCALATED: "Needs you" };

/** V5 B (D69): the manager's notice of a late reply. */
export function lateNoticeEmail(i: InvCtx, n: { state: string; agreedFee: number | null; words: string; readLine: string; ackSent: boolean; link: string }): Rendered {
  const word = LATE_STATUS_WORD[n.state] ?? n.state;
  const words = n.words.trim().replace(/\s+/g, " ");
  const quoted = words.length > 600 ? `${words.slice(0, 599)}…` : words;
  const status = n.state === "CONFIRMED" && n.agreedFee !== null ? `${word} at ${formatInr(n.agreedFee)} (${n.state})` : `${word} (${n.state})`;
  const text = [
    `${i.creatorName} replied after this invitation was closed.`,
    `Their words: "${quoted || "(empty reply)"}"`,
    `What we read: ${n.readLine}\nCurrent status: ${status}`,
    n.ackSent ? `We sent ${firstName(i.creatorName)} one short note saying their message is with you. Nothing else was agreed or refused.` : "",
    `The campaign summary is unchanged. Reply to ${i.creatorEmail} directly if you want to reopen this.`,
    `Open the invitation: ${n.link}`,
  ].filter(Boolean);
  return render(lateNoticeSubject(i.inviteId, i.creatorName, word), text.join("\n\n"));
}

export interface EscalationCtx {
  category: ExtraType;
  quote: string;
  feeContext: string;
  aiSummary: string | null;
  reader: string;
  holdingNoteSent: boolean;
  link: string;
  /** Set when the escalation was caused by the outbound guard rather than a creator ask. */
  guardReason?: string;
}

const CATEGORY_LABEL: Record<ExtraType, string> = {
  exclusivity: "Exclusivity",
  usage_rights: "Usage rights (reuse of content in ads / paid media)",
  deliverable_change: "Change to deliverables",
  deadline_change: "Change to posting deadline",
  payment_terms: "Payment terms",
  other: "Other new term",
};

export function escalationEmail(i: InvCtx, e: EscalationCtx): Rendered {
  const lines = [
    e.guardReason
      ? `An invitation needs your attention: the system's safety guard blocked an email to this creator, so automation has stopped for this invitation.`
      : `An invitation needs your decision. The system has neither agreed to nor turned down this request — it's your call.`,
    [
      `Invite: ${i.inviteId}`,
      `Creator: ${i.creatorName} <${i.creatorEmail}>`,
      `Campaign: ${i.campaign}`,
      `Deliverables: ${i.deliverables}`,
      `Posting deadline: ${formatDeadline(i.postDeadline)}`,
      `Offered fee: ${formatInr(i.standardFee)} (standard) · Approved max: ${formatInr(i.maxFee)}`,
      `Fee situation: ${e.feeContext}`,
      e.guardReason ? `Guard result: ${e.guardReason}` : `Request type: ${CATEGORY_LABEL[e.category]}`,
    ].join("\n"),
    e.guardReason ? "" : `Creator's words (verbatim): "${e.quote}"`,
    e.aiSummary && !e.guardReason ? `AI summary (not evidence): ${e.aiSummary}` : "",
    `What the system did: marked this invitation ESCALATED and stopped automated emails to the creator${e.holdingNoteSent ? "; sent the creator a neutral holding note saying you will reply directly" : ""}. It will appear as ESCALATED in the outreach summary.`,
    `Open the invitation: ${e.link}`,
  ].filter(Boolean);
  return render(escalationSubject(i.inviteId), lines.join("\n\n"));
}

/** Summary body: ONLY the lines, `\n`-separated. HTML: the same lines in a <pre> and nothing else. */
export function summaryEmail(lines: string[]): Rendered {
  const text = lines.join("\n");
  return { subject: SUMMARY_SUBJECT, text, html: `<pre>${escapeHtml(text)}</pre>` };
}

export function rejectionEmail(fileName: string, uploadedAt: Date, errors: Issue[]): Rendered {
  const text = [
    `Your roster upload was rejected. Nothing was sent to creators.`,
    `File: ${fileName}\nUploaded: ${formatIst(uploadedAt)}`,
    `Problems found (${errors.length}):\n${errors.map((e, n) => `${n + 1}. ${describeIssue(e)}`).join("\n")}`,
    `Fix the file and upload it again.`,
  ].join("\n\n");
  return render(REJECTION_SUBJECT, text);
}

/** V3 §6.3: drafted manager replies (editable before sending). Never states a fee above max. */
export function decisionDraft(b: Brand, i: InvCtx, decision: "approved" | "declined", topic: string): Rendered {
  const first = firstName(i.creatorName);
  const body =
    decision === "approved"
      ? [`Hi ${first},`, `Thanks for your patience. Good news — we're happy to go ahead with ${topic} for "${i.campaign}". We'll confirm the details with you in a follow-up email.`, sig(b)]
      : [`Hi ${first},`, `Thanks for asking about ${topic}. We're not able to include that in this campaign, but we'd still love to work with you on the original brief: ${i.deliverables}, posting by ${formatDeadline(i.postDeadline)}. If that works for you, just reply and we'll confirm.`, sig(b)];
  return render(followUpSubject(i.inviteId, i.campaign), body.join("\n\n"));
}
