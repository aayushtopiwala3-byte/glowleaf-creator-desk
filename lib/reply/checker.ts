// Deterministic checks after the AI (build prompt §6.2 "the checker"), then the mapping to the
// engine's input. The engine never sees an unverified quote or amount.

import { parseMoney, findMoneyMentions } from "../roster/money";
import type { EngineReply, ExtraType } from "../engine/types";
import { quoteAppears } from "./clean";
import type { RuleSignals } from "./rulesReader";
import type { Reading, ReplyContext } from "./types";
import { cleanOfInstructions, firmByD35 } from "./firmness";

export interface Verified {
  reading: Reading;
  dropped: { item: string; reason: string }[];
  feeRejected: boolean;
  /** Deterministic adjustments, e.g. "firm set by rule D35". */
  notes: string[];
}

/** Read the amount written in a quote with our own parser ("12,000", "₹12k", "12 thousand", "1.2L"). */
export function amountInQuote(quote: string): number | null {
  const direct = parseMoney(quote);
  if (direct !== null) return direct;
  const mentions = findMoneyMentions(quote);
  const distinct = [...new Set(mentions.map((m) => m.value))];
  return distinct.length === 1 ? distinct[0] : null;
}

export function verifyReading(reading: Reading, cleaned: string): Verified {
  const dropped: Verified["dropped"] = [];
  const notes: string[] = [];
  let feeRejected = false;
  const inst = cleanOfInstructions(cleaned);

  const fee_amounts = reading.fee_amounts.map((f) => ({ ...f })).filter((f) => {
    if (!quoteAppears(f.quote, cleaned)) {
      dropped.push({ item: `fee ${f.value} ("${f.quote}")`, reason: "quote not found in the reply" });
      feeRejected = true;
      return false;
    }
    const ours = amountInQuote(f.quote);
    if (ours === null || Math.abs(ours - f.value) > 0.005) {
      dropped.push({ item: `fee ${f.value} ("${f.quote}")`, reason: `AI fee rejected by checker (quote reads as ${ours ?? "no single amount"})` });
      feeRejected = true;
      return false;
    }
    if (inst.removed.length && !quoteAppears(f.quote, inst.text)) {
      dropped.push({ item: `fee ${f.value} ("${f.quote}")`, reason: "only appears inside an instruction-like sentence — not the creator's ask (ignored)" });
      return false;
    }
    return true;
  });

  // D35: exactly one specific amount, not hedged, no range → firm, whatever the AI said (a question counts).
  const distinct = [...new Set(fee_amounts.map((f) => f.value))];
  if (distinct.length === 1 && fee_amounts.some((f) => !f.firm) && firmByD35(inst.text, fee_amounts[0].quote)) {
    for (const f of fee_amounts) f.firm = true;
    notes.push(`firm set by rule D35 (one specific amount, ${distinct[0]}, not hedged and not a range)`);
  }

  const extra_requests = reading.extra_requests.filter((e) => {
    if (quoteAppears(e.quote, cleaned)) return true;
    dropped.push({ item: `${e.type} request ("${e.quote}")`, reason: "quote not found in the reply" });
    return false;
  });

  let opt_out_quote = reading.opt_out_quote;
  if (opt_out_quote && !quoteAppears(opt_out_quote, cleaned)) {
    dropped.push({ item: `opt-out ("${opt_out_quote}")`, reason: "quote not found in the reply" });
    opt_out_quote = null;
  }

  return { reading: { ...reading, fee_amounts, extra_requests, opt_out_quote }, dropped, feeRejected, notes };
}

/**
 * Merge a verified reading with the rules backup and map it to engine input.
 * Rules can only ADD opt-out, auto-reply and escalation signals — never remove them.
 */
export function toEngineReply(v: Verified, sig: RuleSignals, ctx: ReplyContext): EngineReply {
  const r = v.reading;
  const optOut = (r.intent === "opt_out" && !!r.opt_out_quote) || !!r.opt_out_quote || sig.optOut;
  const optOutQuote = r.opt_out_quote ?? sig.optOutQuote;

  const extraMap = new Map<ExtraType, string>();
  for (const e of r.extra_requests) if (!extraMap.has(e.type)) extraMap.set(e.type, e.quote);
  for (const e of sig.extras) if (!extraMap.has(e.type)) extraMap.set(e.type, e.quote);
  const extraRequests = [...extraMap.entries()].map(([type, quote]) => ({ type, quote }));

  const distinct = new Map<number, { value: number; quote: string; firm: boolean }>();
  for (const f of r.fee_amounts) {
    const prev = distinct.get(f.value);
    distinct.set(f.value, { value: f.value, quote: f.quote, firm: (prev?.firm ?? true) && f.firm });
  }
  const amounts = [...distinct.values()];
  const firm = amounts.filter((a) => a.firm);
  const nonFirm = amounts.filter((a) => !a.firm);

  const accept = r.intent === "accept" || r.accepts_current_offer;
  const decline = r.intent === "decline" && amounts.length === 0;
  const pushback = sig.pushback || (r.intent === "counter" && amounts.length === 0);

  let unclear = false;
  let unclearReason: string | null = null;
  let clarifyAsk: "fee" | "confirm" = "confirm";

  if (v.feeRejected) {
    unclear = true;
    unclearReason = "a fee the AI read could not be verified against the reply";
    clarifyAsk = "fee";
  } else if (amounts.length > 1) {
    unclear = true;
    unclearReason = "several different fees";
    clarifyAsk = "fee";
  } else if (nonFirm.length > 0 || sig.range) {
    unclear = true;
    unclearReason = sig.range ? "a fee range rather than one fee" : "a tentative fee, not a firm one";
    clarifyAsk = "fee";
  } else if (r.confidence < 0.6) {
    unclear = true;
    unclearReason = pushback && firm.length === 0 ? "says the fee is too low but names no number" : `reader confidence ${r.confidence.toFixed(2)} is below 0.6`;
    if (pushback) clarifyAsk = "fee";
  } else if (firm.length === 0 && !accept && !decline) {
    unclear = true;
    if (pushback) {
      unclearReason = "says the fee is too low but names no number";
      clarifyAsk = "fee";
    } else if (r.intent === "question") unclearReason = "asks a question the invitation doesn't answer";
    else unclearReason = "no clear yes, no, or single fee";
  } else if (accept && decline) {
    unclear = true;
    unclearReason = "both yes and no signals";
  }

  return {
    isAutoReply: r.is_auto_reply || sig.autoReply,
    optOut,
    optOutQuote,
    extraRequests,
    decline: decline && !accept,
    accept: accept && !unclear,
    fees: unclear ? amounts.map(({ value, quote }) => ({ value, quote })) : firm.map(({ value, quote }) => ({ value, quote })),
    pushback,
    pressure: [...new Set([...r.pressure, ...sig.pressure])],
    unclear,
    unclearReason,
    clarifyAsk,
  };
  void ctx;
}
