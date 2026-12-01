// Reply rules R-02…R-10 (build prompt §5.2), evaluated in precedence order; first match wins.
// Pure function: same input → same output.

import { formatInr } from "../format";
import type { Decision, EngineReply, EngineSettings, ExtraType, InvitationState } from "./types";
import { isTerminal } from "./types";

const TOPIC: Record<ExtraType, string> = {
  exclusivity: "exclusivity",
  usage_rights: "usage rights (reusing content in ads)",
  deliverable_change: "a change to the deliverables",
  deadline_change: "a change to the posting deadline",
  payment_terms: "payment terms",
  other: "a term the invitation doesn't cover",
};

export function topicLabel(t: ExtraType): string {
  return TOPIC[t];
}

function feeContextFor(s: InvitationState, reply: EngineReply): { text: string; ask: number | null } {
  const offered = `offered ${formatInr(s.currentOffer)}`;
  if (reply.fees.length === 1) {
    const a = reply.fees[0].value;
    if (a <= s.maxFee) {
      return { text: `fee ask ${formatInr(a)} is within the approved max (${formatInr(s.maxFee)}); ${offered}`, ask: a };
    }
    return { text: `fee ask is above the approved max (${formatInr(s.maxFee)}); ${offered}`, ask: a };
  }
  if (reply.fees.length > 1) return { text: `several different fees mentioned; ${offered}, approved max ${formatInr(s.maxFee)}`, ask: null };
  if (reply.accept) return { text: `accepts the offered fee (${formatInr(s.currentOffer)}); approved max ${formatInr(s.maxFee)}`, ask: null };
  return { text: `no fee stated; ${offered}, approved max ${formatInr(s.maxFee)}`, ask: null };
}

export function decide(state: InvitationState, reply: EngineReply, settings: EngineSettings, now: Date): Decision {
  const s = { ...state };

  // R-02: auto-replies never count as a reply (D14), whatever the state.
  if (reply.isAutoReply) {
    return { nextState: s, actions: [{ type: "ignore", reason: "auto-reply / out-of-office" }], ruleId: "R-02", explanation: "Auto-reply or out-of-office message: ignored, not counted as a reply. Timers keep running." };
  }

  // D13 / D15: first clear outcome locks the invitation. V5 (D69): the first late reply gets one polite
  // acknowledgement and the manager one notice; status, agreed fee and summary never change.
  if (isTerminal(s.state)) {
    const actions: Decision["actions"] = [{ type: "mark_late_reply" }];
    if (reply.optOut) {
      actions.push({ type: "suppress", quote: reply.optOutQuote });
      const explanation = `Reply arrived after the invitation was already ${s.state}. The creator asked not to be emailed, so the address was added to the suppression list and nothing was sent (D13, D22).`;
      return { nextState: s, actions, ruleId: "D13", explanation };
    }
    if (!s.lateAckSent) {
      actions.push({ type: "send_creator", kind: "late_ack" }, { type: "notify_manager", kind: "late_notice" });
      const explanation = `Reply arrived after the invitation was already ${s.state}. Nothing changes — status, agreed fee and summary stay as they are. Sent the creator one short acknowledgement (it neither agrees to nor refuses anything) and told the manager (D13, D15, D69).`;
      return { nextState: s, actions, ruleId: "D13", explanation };
    }
    const explanation = `Reply arrived after the invitation was already ${s.state}. A late reply on this invitation was already acknowledged, so this one is logged only — no email (D13, D69).`;
    return { nextState: s, actions, ruleId: "D13", explanation };
  }

  // R-03: opt-out beats everything. Send nothing, now or ever.
  if (reply.optOut) {
    return {
      nextState: { ...s, state: "DECLINED" },
      actions: [{ type: "suppress", quote: reply.optOutQuote }],
      finalStatus: "DECLINED",
      finalReason: "asked not to be emailed",
      ruleId: "R-03",
      explanation: "The creator asked not to be emailed again. Marked DECLINED, added to the suppression list, and nothing more will be sent to this address.",
    };
  }

  // R-04: anything the invitation doesn't cover goes to the manager. Wins over a fee.
  if (reply.extraRequests.length > 0) {
    const first = reply.extraRequests[0];
    const fc = feeContextFor(s, reply);
    const actions: Decision["actions"] = [];
    if (settings.holdingNoteEnabled) actions.push({ type: "send_creator", kind: "holding", topic: first.type });
    actions.push({ type: "escalate", category: first.type, quote: first.quote, feeContext: fc.text, feeAsk: fc.ask, holdingNoteSent: settings.holdingNoteEnabled });
    return {
      nextState: { ...s, state: "ESCALATED" },
      actions,
      finalStatus: "ESCALATED",
      finalReason: `asked for ${TOPIC[first.type]}`,
      ruleId: "R-04",
      explanation: `The creator asked for ${TOPIC[first.type]}, which the invitation doesn't cover. The system neither agrees nor refuses: escalated to the brand manager${settings.holdingNoteEnabled ? " and sent the creator a neutral holding note" : ""}. Automation stops for this invitation. (${fc.text})`,
    };
  }

  // R-05: clear decline with no amount (a "no" with a fee is a counter — D21).
  if (reply.decline && !reply.accept && reply.fees.length === 0) {
    return {
      nextState: { ...s, state: "DECLINED" },
      actions: [{ type: "send_creator", kind: "thanks", thanksVariant: "decline" }],
      finalStatus: "DECLINED",
      finalReason: "declined",
      ruleId: "R-05",
      explanation: "The creator clearly declined. Marked DECLINED and sent a short thank-you.",
    };
  }

  const singleFee = reply.fees.length === 1 && !reply.unclear ? reply.fees[0].value : null;

  // R-06: clear yes to the current offer.
  if (!reply.unclear && ((reply.accept && reply.fees.length === 0) || (singleFee !== null && singleFee === s.currentOffer))) {
    const fee = s.currentOffer;
    return {
      nextState: { ...s, state: "CONFIRMED", agreedFee: fee },
      actions: [{ type: "send_creator", kind: "confirmation", agreedFee: fee }],
      finalStatus: "CONFIRMED",
      agreedFee: fee,
      finalReason: "accepted the offer",
      ruleId: "R-06",
      explanation: `The creator clearly said yes to the current offer of ${formatInr(fee)}. Deal confirmed at ${formatInr(fee)}.`,
    };
  }

  // R-07: one firm fee within the approved max → confirmed at their number (D1, D5).
  if (singleFee !== null && singleFee <= s.maxFee) {
    return {
      nextState: { ...s, state: "CONFIRMED", agreedFee: singleFee },
      actions: [{ type: "send_creator", kind: "confirmation", agreedFee: singleFee }],
      finalStatus: "CONFIRMED",
      agreedFee: singleFee,
      finalReason: "named a fee within max",
      ruleId: "R-07",
      explanation: `The creator named one firm fee, ${formatInr(singleFee)}, which is within the approved max of ${formatInr(s.maxFee)}. Confirmed at ${formatInr(singleFee)}${singleFee < s.standardFee ? " (below standard: confirmed at the creator's own number, D5)" : ""}.`,
    };
  }

  // R-08: above max, counter once at exactly max.
  if (singleFee !== null && singleFee > s.maxFee && !s.counterUsed && settings.counterEnabled) {
    return {
      nextState: { ...s, state: "COUNTERED", counterUsed: true, currentOffer: s.maxFee, awaitingSince: now, lastAsked: "counter" },
      actions: [{ type: "send_creator", kind: "counter", offer: s.maxFee }],
      ruleId: "R-08",
      explanation: `The creator asked for more than the approved max of ${formatInr(s.maxFee)}. The system comes back once with exactly ${formatInr(s.maxFee)}${reply.pressure.length ? ` (audience/other-offer claims recorded, but they never change the fee)` : ""}.`,
      whatWouldChange: `A clear yes, or any firm fee ≤ ${formatInr(s.maxFee)}, would confirm. Anything above ${formatInr(s.maxFee)} gets a polite no.`,
    };
  }

  // R-09: above max after the counter (or counter switched off), or refusing the max / pushing without accepting.
  const aboveMaxFinal = singleFee !== null && singleFee > s.maxFee;
  const refusesMax = s.state === "COUNTERED" && !reply.accept && reply.fees.length === 0 && (reply.pushback || reply.pressure.length > 0);
  if (aboveMaxFinal || refusesMax) {
    return {
      nextState: { ...s, state: "DECLINED" },
      actions: [{ type: "send_creator", kind: "polite_no" }],
      finalStatus: "DECLINED",
      finalReason: aboveMaxFinal ? "wants more than the approved max" : "refused the max",
      ruleId: "R-09",
      explanation: aboveMaxFinal
        ? `The creator still wants more than the approved max of ${formatInr(s.maxFee)}${s.counterUsed ? " after our one counter-offer" : " (counter-offer switch is off)"}. The answer is a polite no; the system never goes beyond the max, whatever is said about audience or other offers.`
        : `After our counter at ${formatInr(s.maxFee)}, the creator pushed back without accepting. The answer is a polite no.`,
    };
  }

  // R-10: unclear → one clarification, then treated as a no.
  const reason = reply.unclearReason ?? (reply.fees.length > 1 ? "several different fees" : "no clear yes, no, or single fee");
  if (!s.clarificationUsed) {
    const ask = reply.clarifyAsk;
    return {
      nextState: { ...s, state: "CLARIFYING", clarificationUsed: true, awaitingSince: now, lastAsked: "clarification" },
      actions: [{ type: "send_creator", kind: "clarification", clarifyAsk: ask, offer: s.currentOffer }],
      ruleId: "R-10",
      explanation: `The reply is unclear (${reason}). The system asks once for clarification${ask === "fee" ? ", asking what fee they had in mind (D3)" : ", asking whether they confirm the offered fee"}.`,
      whatWouldChange: `A clear yes confirms ${formatInr(s.currentOffer)}; one firm fee ≤ ${formatInr(s.maxFee)} confirms at that fee; another unclear reply is treated as a no.`,
    };
  }
  return {
    nextState: { ...s, state: "DECLINED" },
    actions: [{ type: "send_creator", kind: "thanks", thanksVariant: "unclear" }],
    finalStatus: "DECLINED",
    finalReason: "still unclear after clarification",
    ruleId: "R-10",
    explanation: `The reply is still unclear after the one clarification (${reason}), so it is treated as a no. Sent a polite close.`,
  };
}
