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

/**
 * Parse a single money value: 10000, "10000", "10,000", "₹10,000", "Rs. 10000", "INR 10000",
 * "10k", "₹12k", "12 thousand", "1.2L", "1.2 lakh", "10000.0", "1,20,000".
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
  if (!m) return null;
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
  /(?:₹|\brs\.?|\binr\b)\s*\d[\d,]*(?:\.\d+)?(?:\s*(?:k|thousand|lakhs?|lacs?|l)\b)?|\b\d[\d,]*(?:\.\d+)?\s*(?:k|thousand|lakhs?|lacs?|l)\b|\b\d{1,3}(?:,\d{2,3})+(?:\.\d+)?\b(?:\s*(?:rupees|inr|\/-))?|\b\d{3,}(?:\.\d+)?\b(?:\s*(?:rupees|inr|\/-))?/gi;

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
      currencyMarked: /₹|\brs\.?|\binr\b|rupees|\/-/i.test(raw),
      suffixed: /\d\s*(?:k|thousand|lakhs?|lacs?|l)\b/i.test(raw),
    });
  }
  return out;
}
