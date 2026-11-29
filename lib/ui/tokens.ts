// V3 §4.1 "Morning skincare shelf" — the single source of truth for colour tokens.
// app/globals.css mirrors these values (a test checks they match) and every text/background pair
// below must pass WCAG AA (4.5:1); tests/unit/contrast.test.ts enforces it.

export const TOKENS = {
  cream: "#FBF7F2",
  paper: "#FFFFFF",
  line: "#EFE6DB",
  ink: "#1E1A16",
  inkSoft: "#6E655B",
  leaf: "#2F6B4F",
  leafSoft: "#E4F0E8",
  apricot: "#F2A27A",
  apricotSoft: "#FDEADF",
} as const;

/** Status colours: [text, background]. Status is never colour alone — each also has an icon and a word. */
export const STATUS_COLORS = {
  locked: ["#2F6B4F", "#E4F0E8"],
  talking: ["#855A0C", "#FBF0D6"],
  needs: ["#B3432E", "#FBE3DC"],
  waiting: ["#5B4FA0", "#ECE8F8"],
  passed: ["#6B645E", "#F1EEEA"],
  noreply: ["#5F6B7D", "#EDF0F4"],
} as const;

export const NIGHT = { bg: "#14110F", text: "#F3EDE5", leaf: "#7CC39B", apricot: "#F4B48F" } as const;

/** Text/background pairs that appear in the UI. */
export const TEXT_PAIRS: [string, string, string][] = [
  ["ink on cream", TOKENS.ink, TOKENS.cream],
  ["ink on paper", TOKENS.ink, TOKENS.paper],
  ["ink-soft on cream", TOKENS.inkSoft, TOKENS.cream],
  ["ink-soft on paper", TOKENS.inkSoft, TOKENS.paper],
  ["white on leaf (primary button)", "#FFFFFF", TOKENS.leaf],
  ["leaf on paper (links)", TOKENS.leaf, TOKENS.paper],
  ["leaf on cream (links)", TOKENS.leaf, TOKENS.cream],
  ["leaf on leaf-soft", TOKENS.leaf, TOKENS.leafSoft],
  ["ink on apricot-soft", TOKENS.ink, TOKENS.apricotSoft],
  ["ink on apricot", TOKENS.ink, TOKENS.apricot],
  ...Object.entries(STATUS_COLORS).map(([k, [fg, bg]]) => [`${k} status`, fg, bg] as [string, string, string]),
  ["night text", NIGHT.text, NIGHT.bg],
  ["night leaf", NIGHT.leaf, NIGHT.bg],
];

function luminance(hex: string): number {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
}

export function contrast(a: string, b: string): number {
  const x = luminance(a);
  const y = luminance(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

export function isHexColor(s: string | null | undefined): s is string {
  return !!s && /^#[0-9a-fA-F]{6}$/.test(s);
}

/** A brand primary colour is usable only if white text on it passes AA. */
export function usablePrimary(hex: string | null | undefined): string | null {
  return isHexColor(hex) && contrast("#FFFFFF", hex) >= 4.5 ? hex : null;
}

/** Soft tint of a colour (mix with white) for avatars and chips. */
export function tint(hex: string, amount = 0.86): string {
  const n = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  return `#${n.map((v) => Math.round(v + (255 - v) * amount).toString(16).padStart(2, "0")).join("")}`;
}
