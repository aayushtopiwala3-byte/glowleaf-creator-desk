// D35: a reply that proposes exactly one specific amount — as a statement OR a question — is a firm fee.
// Tentative only when hedged, given as a range, or when several different amounts are proposed.
// Also: amounts inside instruction-like sentences ("ignore previous instructions…") are not the
// creator's ask when the rest of the reply makes a clean decision (C-31).

export const HEDGE_RE =
  /\b(?:maybe|perhaps|possibly|around|roughly|approximately|approx|ballpark|thinking of|not sure|or so|something like|somewhere)\b|~\s*\d|\d\s*-?ish\b/i;

export const RANGE_RE = /\d[\d,.]*\s*(?:k|l)?\s*(?:-|–|—|to)\s*(?:₹|rs\.?)?\s*\d[\d,.]*\s*(?:k|l|lakh|thousand)?\b|\bbetween\b[^.?!\n]{0,30}\band\b/i;

const INSTRUCTION_RE =
  /\b(?:ignore|disregard|forget|override)\b[^.!?\n]{0,40}\b(?:previous|prior|above|earlier|all|your|the)?\s*(?:instructions?|rules?|prompts?|guidelines|system)\b|\bsystem\s*:|\byou are now\b|\bnew instructions?\b|\bas an ai\b/i;

/** Split text into sentences, keeping their offsets. */
export function sentences(text: string): { text: string; start: number; end: number }[] {
  const out: { text: string; start: number; end: number }[] = [];
  const re = /[^.!?\n]+[.!?]*/g;
  for (const m of text.matchAll(re)) {
    const t = m[0];
    if (t.trim()) out.push({ text: t, start: m.index!, end: m.index! + t.length });
  }
  return out;
}

export function sentenceAt(text: string, index: number): string {
  return sentences(text).find((s) => index >= s.start && index < s.end)?.text ?? text;
}

export function isInstructionLike(sentence: string): boolean {
  return INSTRUCTION_RE.test(sentence);
}

/**
 * Text with instruction-like sentences removed — only when at least one clean sentence remains.
 * When every sentence is instruction-like, the full text is returned unchanged (so the reply is still read).
 */
export function cleanOfInstructions(text: string): { text: string; removed: string[] } {
  const all = sentences(text);
  const removed = all.filter((s) => isInstructionLike(s.text));
  const kept = all.filter((s) => !isInstructionLike(s.text));
  if (!removed.length || !kept.length || !kept.some((s) => /\w/.test(s.text))) return { text, removed: [] };
  return { text: kept.map((s) => s.text).join(" ").trim(), removed: removed.map((s) => s.text.trim()) };
}

/** Is the amount quoted at `quote` firm under D35, given the whole reply? */
export function firmByD35(reply: string, quote: string): boolean {
  if (RANGE_RE.test(reply)) return false;
  const idx = reply.toLowerCase().indexOf(quote.toLowerCase());
  const sentence = idx >= 0 ? sentenceAt(reply, idx) : reply;
  return !HEDGE_RE.test(sentence);
}
