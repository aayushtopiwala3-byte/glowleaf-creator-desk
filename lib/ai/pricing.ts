// Gemini Flash token pricing, USD per 1M tokens (paid tier, standard, text).
// Source: https://aistudio.google.com/docs/pricing (redirected from ai.google.dev/gemini-api/docs/pricing),
// looked up 2026-11-29. Output price includes thinking tokens.
//   gemini-3.8-flash / gemini-3.6-flash: $0.75 in / $3.75 out through 2026-12-31; $1.50 / $7.50 from 2027-01-01.
//   gemini-3-flash-preview: $0.50 in / $3.00 out.

interface Price {
  input: number;
  output: number;
}

// OpenRouter (fallback), from https://openrouter.ai/api/v1/models on 2026-11-29:
//   google/gemini-3.8-flash: $0.825 in / $4.125 out per 1M tokens.
const TABLE: { match: RegExp; price: (d: Date) => Price }[] = [
  { match: /^google\/gemini-3\.8-flash$/, price: () => ({ input: 0.825, output: 4.125 }) },
  {
    match: /gemini-3\.(8|6)-flash(?!-lite)/,
    price: (d) => (d.getTime() >= Date.UTC(2027, 0, 1) ? { input: 1.5, output: 7.5 } : { input: 0.75, output: 3.75 }),
  },
  { match: /gemini-3-flash/, price: () => ({ input: 0.5, output: 3.0 }) },
];

export function priceFor(model: string, at: Date = new Date()): Price | null {
  const row = TABLE.find((r) => r.match.test(model));
  return row ? row.price(at) : null;
}

export function costUsd(model: string, tokensIn: number, tokensOut: number, at: Date = new Date()): number {
  const p = priceFor(model, at);
  if (!p) return 0;
  return (tokensIn * p.input + tokensOut * p.output) / 1_000_000;
}
