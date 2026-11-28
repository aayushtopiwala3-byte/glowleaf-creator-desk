// Deterministic reply signals. Runs on EVERY reply (as a backup that can only ADD opt-out,
// auto-reply and escalation signals) and is the whole reader when AI is off or unavailable.

import { findMoneyMentions } from "../roster/money";
import type { ExtraType } from "../engine/types";
import type { InboundHeaders, Reading, ReplyContext } from "./types";

export interface RuleSignals {
  optOut: boolean;
  optOutQuote: string | null;
  autoReply: boolean;
  extras: { type: ExtraType; quote: string }[];
  accept: boolean;
  decline: boolean;
  /** Distinct firm amounts proposed for this work. */
  fees: { value: number; quote: string }[];
  /** Tentative amounts ("maybe 12k?"). */
  tentative: { value: number; quote: string }[];
  range: boolean;
  pushback: boolean;
  pressure: ("audience_size" | "competing_offer" | "other")[];
  question: boolean;
}

function firstMatch(text: string, res: RegExp[]): string | null {
  for (const re of res) {
    const m = re.exec(text);
    if (m) return m[0].trim();
  }
  return null;
}

const OPT_OUT: RegExp[] = [
  /unsubscribe/i,
  /stop (?:emailing|e-mailing|mailing|sending|contacting|messaging)[^.!?\n]*/i,
  /(?:don'?t|do not|dont|never) (?:email|e-mail|mail|contact|message|write to) me[^.!?\n]*/i,
  /(?:don'?t|do not|dont) (?:send|email) (?:me )?(?:any ?more|again)[^.!?\n]*/i,
  /remove me[^.!?\n]*/i,
  /take me off[^.!?\n]*/i,
  /no more emails[^.!?\n]*/i,
  /opt(?:-| )?out/i,
  /^\s*stop\s*[.!]*\s*$/im,
];

const AUTO_SUBJECT_BODY: RegExp[] = [
  /out of (?:the )?office/i,
  /automatic reply/i,
  /auto-?reply/i,
  /autoreply/i,
  /i am (?:currently )?(?:away|on leave|on vacation|out)/i,
  /i'?m (?:currently )?(?:away|on leave|on vacation|travelling|traveling) (?:until|till|from)/i,
  /delivery status notification/i,
  /undeliverable/i,
  /mail delivery (?:failed|subsystem)/i,
];

const EXTRAS: { type: ExtraType; res: RegExp[] }[] = [
  { type: "exclusivity", res: [/[^.!?\n]*exclusiv[^.!?\n]*/i] },
  {
    type: "usage_rights",
    res: [
      /[^.!?\n]*usage rights?[^.!?\n]*/i,
      /[^.!?\n]*whitelist[^.!?\n]*/i,
      /[^.!?\n]*paid (?:ads?|media|promotion|partnership)[^.!?\n]*/i,
      /[^.!?\n]*\bboost(?:ed|ing)?\b[^.!?\n]*/i,
      /[^.!?\n]*repurpos[^.!?\n]*/i,
      /[^.!?\n]*\b(?:reuse|re-use|run|use|using|running)\b[^.!?\n]{0,60}\bas (?:an? )?ads?\b[^.!?\n]*/i,
      /[^.!?\n]*\b(?:reuse|re-use|repost)\b[^.!?\n]{0,60}\bads?\b[^.!?\n]*/i,
      /[^.!?\n]*\bin (?:your )?ads\b[^.!?\n]*/i,
      /[^.!?\n]*\bad (?:rights|usage)\b[^.!?\n]*/i,
    ],
  },
  {
    type: "deadline_change",
    res: [
      /[^.!?\n]*\b(?:extend|extension|push (?:back )?the (?:deadline|date)|later date|move the (?:deadline|date)|reschedule|more time)\b[^.!?\n]*/i,
      /[^.!?\n]*\b(?:post|posting|deliver|publish|go live)\b[^.!?\n]{0,40}\binstead\b[^.!?\n]*/i,
      /[^.!?\n]*\b(?:deadline|date)\b[^.!?\n]{0,40}\b(?:instead|change|different)\b[^.!?\n]*/i,
    ],
  },
  {
    type: "deliverable_change",
    res: [
      /[^.!?\n]*\b(?:instead of (?:the |a |an )?(?:reel|story|stories|post)|only (?:do )?(?:a |one )?(?:story|stories|reel|post)|(?:fewer|less|more|extra|additional) (?:stories|reels|posts)|swap the|change the deliverables?)\b[^.!?\n]*/i,
    ],
  },
  { type: "payment_terms", res: [/[^.!?\n]*\b(?:advance|upfront|up-front|in advance|payment terms|net ?\d+|50%|half now)\b[^.!?\n]*/i] },
];

const YES: RegExp[] = [
  /\byes\b/i, /\byep\b/i, /\byeah\b/i, /\byup\b/i, /\bsure\b/i, /\bok(?:ay)?\b/i, /\bhappy to\b/i,
  /\bsounds good\b/i, /\bdeal\b/i, /\bdone\b/i, /\bconfirm(?:ed)?\b/i, /\bcount me in\b/i, /\bworks for me\b/i,
  /\bworks\b/i, /\bi'?m in\b/i, /\bagreed?\b/i, /\blet'?s do (?:it|this)\b/i, /\bfine\b/i, /\bgo ahead\b/i,
  /\bhaan\b/i, /\bhaa\b/i, /\bha ji\b/i, /\bji haan\b/i, /\btheek hai\b/i, /\bthik hai\b/i, /\bchalega\b/i,
  /\bkar (?:dungi|dunga|denge|lungi|lunga)\b/i, /\bpakka\b/i, /👍/, /✅/, /\bwould love to\b/i, /\bi accept\b/i,
];

const NO: RegExp[] = [
  /\bno thanks?\b/i, /\bno,? thank you\b/i, /\bnot interested\b/i, /\bnot this time\b/i, /\bcan'?t take (?:this|it) (?:up|on)\b/i,
  /\bcannot take (?:this|it) (?:up|on)\b/i, /\bi'?ll pass\b/i, /\bpass on this\b/i, /\bhave to pass\b/i, /\bdecline\b/i,
  /\bnot for me\b/i, /\bnahi\b/i, /\bnahin\b/i, /\bwon'?t be able\b/i, /\bunable to\b/i, /\bnot able to\b/i,
  /\bnot available\b/i, /\bnot doing\b/i, /\bi'?m out\b/i, /^\s*no\s*[.!]*\s*$/im, /\bno,? sorry\b/i,
];

const TENTATIVE = /\b(?:maybe|perhaps|possibly|probably|around|approx(?:imately)?|roughly|about|could you do|would you do|can you do|how about|what about|would .{0,20} work|thinking|might|or so|ish)\b|\?/i;
const PUSHBACK = /\btoo low\b|\bnot enough\b|\blow for me\b|\bcan'?t go below\b|\bcannot go below\b|\bneed more\b|\bmore than that\b|\bdo better\b|\bhigher\b|\bbump (?:it|that) up\b|\bincrease\b|\bmy rate is higher\b|\bless than my\b|\bunderpaid\b|\bworth more\b/i;
const AUDIENCE = /\b(?:followers|subscribers|audience|reach|engagement|views|fans|community)\b/i;
const COMPETING = /\b(?:another|other|different) (?:brands?|offers?|compan(?:y|ies)|clients?)\b|\boffered me\b|\bothers? (?:pay|paid|are paying)\b|\bpaid me\b|\bgetting paid\b/i;
const NON_FEE_AFTER = /^\s*(?:followers|subscribers|views|likes|fans|people|users|reach|impressions|audience|members|plays|downloads|\+? ?followers)/i;
const COMPETING_BEFORE = /(?:offered|offering|offer of|another brand|other brand|others? pay|paid me|get paid|getting|brands? pay)\s*(?:me\s*)?(?:₹|rs\.?|inr)?\s*$/i;
const RANGE = /\d[\d,.]*\s*(?:k|l)?\s*(?:-|–|—|to)\s*(?:₹|rs\.?)?\s*\d[\d,.]*\s*(?:k|l|lakh|thousand)?\b|\bbetween\b[^.?!\n]{0,30}\band\b/i;

export function headerSaysAuto(headers: InboundHeaders | undefined): boolean {
  if (!headers) return false;
  const h: Record<string, string> = {};
  for (const [k, v] of Object.entries(headers)) if (v !== undefined) h[k.toLowerCase()] = String(v);
  const autoSubmitted = h["auto-submitted"];
  if (autoSubmitted && autoSubmitted.trim().toLowerCase() !== "no") return true;
  if (h["x-autoreply"] || h["x-autorespond"] || h["x-auto-response-suppress"]?.toLowerCase().includes("all")) return true;
  if (/^(auto_reply|bulk|junk)$/i.test((h["precedence"] ?? "").trim())) return true;
  return false;
}

export function readSignals(text: string, subject: string, headers: InboundHeaders | undefined, ctx: ReplyContext): RuleSignals {
  const t = text.trim();
  const optOutQuote = firstMatch(t, OPT_OUT);
  const autoReply = headerSaysAuto(headers) || AUTO_SUBJECT_BODY.some((re) => re.test(subject) || re.test(t));

  const extras: RuleSignals["extras"] = [];
  for (const e of EXTRAS) {
    const q = firstMatch(t, e.res);
    if (q) extras.push({ type: e.type, quote: q });
  }

  const pushback = PUSHBACK.test(t);
  const pressure: RuleSignals["pressure"] = [];
  if (AUDIENCE.test(t)) pressure.push("audience_size");
  if (COMPETING.test(t)) pressure.push("competing_offer");

  // Money: keep amounts that are proposals for this work.
  const fees: RuleSignals["fees"] = [];
  const tentative: RuleSignals["tentative"] = [];
  for (const m of findMoneyMentions(t)) {
    const after = t.slice(m.index + m.raw.length, m.index + m.raw.length + 20);
    const before = t.slice(Math.max(0, m.index - 30), m.index);
    if (NON_FEE_AFTER.test(after)) continue; // "500k followers"
    if (COMPETING_BEFORE.test(before)) continue; // "another brand offered 25k"
    if (!m.currencyMarked && !m.suffixed && m.value < 1000) continue;
    if (pushback && m.value === ctx.currentOffer) continue; // "10k is too low" refers to our offer
    // Sentence containing the amount decides firmness.
    const sentStart = Math.max(t.lastIndexOf(".", m.index), t.lastIndexOf("!", m.index), t.lastIndexOf("\n", m.index)) + 1;
    const ends = [t.indexOf(".", m.index + m.raw.length), t.indexOf("!", m.index + m.raw.length), t.indexOf("\n", m.index + m.raw.length)].filter((i) => i >= 0);
    const sentEnd = ends.length ? Math.min(...ends) + 1 : t.length;
    const sentence = t.slice(sentStart, sentEnd);
    const target = TENTATIVE.test(sentence) ? tentative : fees;
    if (!target.some((f) => f.value === m.value)) target.push({ value: m.value, quote: m.raw });
  }

  const range = RANGE.test(t) && fees.length + tentative.length >= 1;
  const forYes = t.replace(/\bnot (?:so )?sure\b|\bunsure\b|\bno problem\b|\bnot ok(?:ay)?\b|\bnot fine\b/gi, " ");
  const yes = YES.some((re) => re.test(forYes));
  const no = NO.some((re) => re.test(t));
  return {
    optOut: optOutQuote !== null,
    optOutQuote,
    autoReply,
    extras,
    accept: yes && !no && !pushback,
    decline: no && !yes,
    fees,
    tentative,
    range,
    pushback,
    pressure,
    question: /\?/.test(t),
  };
}

/** Rules-only reader: turn signals into the same Reading shape the AI produces. */
export function rulesReading(sig: RuleSignals): Reading {
  const amounts = [
    ...sig.fees.map((f) => ({ value: f.value, quote: f.quote, firm: !sig.range })),
    ...sig.tentative.map((f) => ({ value: f.value, quote: f.quote, firm: false })),
  ];
  let intent: Reading["intent"] = "unclear";
  if (sig.optOut) intent = "opt_out";
  else if (amounts.length > 0) intent = "counter";
  else if (sig.decline) intent = "decline";
  else if (sig.accept) intent = "accept";
  else if (sig.pushback) intent = "counter";
  else if (sig.question) intent = "question";
  const clear = sig.optOut || sig.autoReply || sig.extras.length > 0 || (amounts.length === 1 && amounts[0].firm) || (amounts.length === 0 && (sig.accept || sig.decline));
  return {
    intent,
    accepts_current_offer: sig.accept && amounts.length === 0,
    fee_amounts: amounts,
    extra_requests: sig.extras,
    opt_out_quote: sig.optOutQuote,
    is_auto_reply: sig.autoReply,
    pressure: sig.pressure,
    language: "unknown",
    summary_for_manager: "Read by rules (no AI summary).",
    confidence: clear ? 0.9 : 0.5,
  };
}
