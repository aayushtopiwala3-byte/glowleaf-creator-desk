import { headerSafe } from "../format";

export const SUMMARY_SUBJECT = "Creator outreach summary";
export const REJECTION_SUBJECT = "Roster upload rejected — nothing was sent to creators";
/** Operator alerts cover the whole app, not one invitation (like the rejection notice). */
export const ADMIN_ALERT_SUBJECT_PREFIX = "Creator Desk alert —";
/** V3 §6.5: the optional morning digest to the brand's managers. */
export const DIGEST_SUBJECT_PREFIX = "Creator Desk morning digest —";

export function inviteSubject(inviteId: string, campaign: string): string {
  return `[${headerSafe(inviteId)}] Collaboration invite: ${headerSafe(campaign)}`;
}

/** Every later creator email (D17): never starts with "Re:". */
export function followUpSubject(inviteId: string, campaign: string): string {
  return `[${headerSafe(inviteId)}] Re: Collaboration invite: ${headerSafe(campaign)}`;
}

export function escalationSubject(inviteId: string): string {
  return `ESCALATION [${headerSafe(inviteId)}]`;
}

/** V5 B: "[INV-001] Late reply from Riya Kapoor (Locked)". */
export function lateNoticeSubjectPrefix(inviteId: string): string {
  return `[${headerSafe(inviteId)}] Late reply from `;
}
export function lateNoticeSubject(inviteId: string, creatorName: string, statusWord: string): string {
  return `${lateNoticeSubjectPrefix(inviteId)}${headerSafe(creatorName)} (${headerSafe(statusWord)})`;
}
