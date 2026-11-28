// Cell-level normalisation shared by the roster parser.

/** Header key: lowercase with spaces, underscores and hyphens removed ("Creator ID" → "creatorid"). */
export function headerKey(v: unknown): string {
  return cellText(v).toLowerCase().replace(/[\s_\-]+/g, "");
}

export function sheetKey(name: string): string {
  return name.trim().replace(/\s+/g, " ").toLowerCase();
}

/** Any cell → trimmed string with internal whitespace collapsed. */
export function cellText(v: unknown): string {
  if (v === null || v === undefined) return "";
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? "" : v.toISOString().slice(0, 10);
  if (typeof v === "number") return Number.isFinite(v) ? String(v) : "";
  if (typeof v === "boolean") return v ? "TRUE" : "FALSE";
  return String(v).replace(/[  -​  　]/g, " ").replace(/\s+/g, " ").trim();
}

export function isBlankRow(row: unknown[]): boolean {
  return row.every((c) => cellText(c) === "");
}

// Strict but practical: local@domain.tld with a 2+ letter TLD.
const EMAIL_RE =
  /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)*\.[a-z]{2,}$/;

export interface EmailNormalised {
  email: string;
  valid: boolean;
  notes: string[];
}

export function normaliseEmail(raw: unknown): EmailNormalised {
  const original = cellText(raw);
  const notes: string[] = [];
  let s = original;
  const angle = /<\s*([^<>\s]+@[^<>\s]+)\s*>/.exec(s);
  if (angle) {
    s = angle[1];
    notes.push(`extracted the address from "${original}"`);
  }
  if (/^mailto:/i.test(s)) {
    s = s.replace(/^mailto:/i, "");
    notes.push(`removed "mailto:"`);
  }
  s = s.trim();
  const lower = s.toLowerCase();
  if (lower !== s) notes.push(`lowercased "${s}"`);
  const valid = EMAIL_RE.test(lower) && !lower.includes("..");
  return { email: lower, valid, notes };
}

export function isValidEmail(s: string): boolean {
  return EMAIL_RE.test(s) && !s.includes("..");
}
