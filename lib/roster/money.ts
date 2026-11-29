// Deterministic money parsing. Used for roster fees, for checking AI-extracted amounts, for the
// rules-only reply reader and for the outbound guard. Amounts are Indian rupees.

const CURRENCY_PREFIX = /^(?:₹|rs\.?|inr|rupees?)\s*/i;
const CURRENCY_SUFFIX = /\s*(?:\/-|\/=|rupees?|inr|rs\.?)$/i;

function multiplierFor(suffix: string | undefined): number {
  if (!suffix) return 1;
  const s = suffix.toLowerCase();
  if (s === "k" || s === "thousand") return 1000;
  if (s === "l" || s === "lakh" || s === "lakhs" || s === "lac" || s === "lacs") return 100000;
  return NaN;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

// ---- Number words (D35 §1.4): "twelve thousand", "fifteen k", "one lakh", "ek lakh", "twelve thousand five hundred".
const UNIT_WORDS: Record<string, number> = {
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19,
  // Hindi / Hinglish, common before "lakh" / "hazaar"
  ek: 1, do: 2, teen: 3, char: 4, chaar: 4, paanch: 5, panch: 5, das: 10, dedh: 1.5, dhai: 2.5, dhaai: 2.5,
};
const TENS_WORDS: Record<string, number> = { twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90 };
const UNIT_ALT = Object.keys(UNIT_WORDS).sort((a, b) => b.length - a.length).join("|");
const TENS_ALT = Object.keys(TENS_WORDS).join("|");
/** One number word up to 99: "twelve", "twenty five", "twenty-five", "forty", "ek". */
const NUM_WORD = `(?:(?:${TENS_ALT})(?:[\\s-](?:one|two|three|four|five|six|seven|eight|nine))?|${UNIT_ALT})`;
const WORD_MULT = `(?:thousand|hazaar|hazar|k|lakhs?|lacs?)`;
/** "<n> thousand|k|lakh [and <n> hundred]" */
export const WORD_MONEY_SOURCE = `\\b${NUM_WORD}(?:\\s+hundred)?\\s*${WORD_MULT}(?:\\s+(?:and\\s+)?${NUM_WORD}\\s+hundred)?\\b`;

function wordValue(w: string): number | null {
  const parts = w.toLowerCase().split(/[\s-]+/).filter(Boolean);
  let v = 0;
  for (const p of parts) {
    if (p in TENS_WORDS) v += TENS_WORDS[p];
    else if (p in UNIT_WORDS) v += UNIT_WORDS[p];
    else return null;
  }
  return v || null;
}

/** Parse a number-words amount ("twelve thousand five hundred", "ek lakh"); null if it isn't one. */
export function parseMoneyWords(raw: string): number | null {
  const s = raw.toLowerCase().replace(/[₹,]/g, " ").replace(/\b(?:rs\.?|inr|rupees?)\b/g, " ").replace(/\s+/g, " ").trim();
  const m = new RegExp(`^(${NUM_WORD})(\\s+hundred)?\\s*(${WORD_MULT})(?:\\s+(?:and\\s+)?(${NUM_WORD})\\s+hundred)?$`, "i").exec(s);
  if (!m) return null;
  let base = wordValue(m[1]);
  if (base === null) return null;
  if (m[2]) base *= 100;
  const mult = /^(?:thousand|hazaa?r|k)$/.test(m[3]) ? 1000 : 100000;
  let value = base * mult;
  if (m[4]) {
    const h = wordValue(m[4]);
    if (h === null) return null;
    value += h * 100;
  }
  return round2(value);
}

/**
 * Parse a single money value: 10000, "10000", "10,000", "₹10,000", "Rs. 10000", "INR 10000",
 * "10k", "₹12k", "12 thousand", "1.2L", "1.2 lakh", "10000.0", "1,20,000", "INR12500", "Rs.12.5k",
 * "₹ 12,500/-", and number words: "twelve thousand", "fifteen k", "one lakh", "ek lakh".
 * Returns null for anything else (including blank, "TBD").
 */
export function parseMoney(raw: unknown): number | null {
  if (raw === null || raw === undefined) return null;
  if (typeof raw === "number") return Number.isFinite(raw) ? round2(raw) : null;
  let s = String(raw).trim();
  if (!s) return null;
  s = s.replace(CURRENCY_PREFIX, "").replace(CURRENCY_SUFFIX, "").trim();
  s = s.replace(/,/g, "").replace(/\s+/g, " ").trim();
  const m = /^(-?\d+(?:\.\d+)?)\s*(k|thousand|l|lakh|lakhs|lac|lacs)?\.?$/i.exec(s);
  if (!m) return parseMoneyWords(s);
  const mult = multiplierFor(m[2]);
  if (Number.isNaN(mult)) return null;
  const value = parseFloat(m[1]) * mult;
  return Number.isFinite(value) ? round2(value) : null;
}

/** True if the raw cell needed normalising to become a plain number (used for warnings). */
export function moneyNeedsNormalising(raw: unknown): boolean {
  if (typeof raw === "number") return false;
  const s = String(raw ?? "").trim();
  return !/^\d+$/.test(s);
}

export interface MoneyMention {
  value: number;
  raw: string;
  index: number;
  /** ₹ / Rs / INR / rupees marker present. */
  currencyMarked: boolean;
  /** k / thousand / lakh suffix present. */
  suffixed: boolean;
}

// One alternation, longest forms first. Bare numbers are 3+ digits so "2 Stories" is ignored.
const MENTION_RE =
  /(?:₹|\brs\.?|\binr)\s*\d[\d,]*(?:\.\d+)?(?:\s*(?:k|thousand|lakhs?|lacs?|l)\b)?|\b\d[\d,]*(?:\.\d+)?\s*(?:k|thousand|lakhs?|lacs?|l)\b|\b\d{1,3}(?:,\d{2,3})+(?:\.\d+)?\b(?:\s*(?:rupees|inr|\/-))?|\b\d{3,}(?:\.\d+)?\b(?:\s*(?:rupees|inr|\/-))?/gi;

// Date-like spans are removed before scanning so "15/12/2026" or "20 Dec" never read as money.
const DATE_SPANS = [
  /\+?\d(?:[ -]?\d){9,}/g, // phone numbers (10+ digits)
  /\b\d{4}-\d{2}-\d{2}\b/g,
  /\b\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4}\b/g,
  /\b\d{1,2}(?:st|nd|rd|th)?\s+(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\.?(?:,?\s+\d{4})?/gi,
  /\b(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\.?\s+\d{1,2}(?:st|nd|rd|th)?(?:,?\s+\d{4})?/gi,
];

export function maskDates(text: string): string {
  let out = text;
  for (const re of DATE_SPANS) out = out.replace(re, (m) => " ".repeat(m.length));
  return out;
}

/** Find every money-like amount in free text (dates masked first). */
export function findMoneyMentions(text: string): MoneyMention[] {
  const masked = maskDates(text);
  const out: MoneyMention[] = [];
  for (const m of masked.matchAll(MENTION_RE)) {
    const raw = text.slice(m.index!, m.index! + m[0].length).trim();
    const value = parseMoney(raw);
    if (value === null) continue;
    out.push({
      value,
      raw,
      index: m.index!,
      currencyMarked: /₹|\brs\.?|\binr|rupees|\/-/i.test(raw),
      suffixed: /\d\s*(?:k|thousand|lakhs?|lacs?|l)\b/i.test(raw),
    });
  }
  // Number words ("twelve thousand", "ek lakh") — skip spans already read as digits.
  for (const m of masked.matchAll(new RegExp(WORD_MONEY_SOURCE, "gi"))) {
    const start = m.index!;
    const end = start + m[0].length;
    if (out.some((o) => start < o.index + o.raw.length && o.index < end)) continue;
    const raw = text.slice(start, end).trim();
    const value = parseMoneyWords(raw);
    if (value === null) continue;
    out.push({ value, raw, index: start, currencyMarked: false, suffixed: true });
  }
  out.sort((a, b) => a.index - b.index);
  return out;
}
