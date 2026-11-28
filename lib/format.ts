// Shared display helpers. All money is Indian rupees, formatted en-IN. All times shown in IST.

const inr = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 2 });

export function formatInr(n: number | null | undefined): string {
  if (n === null || n === undefined || Number.isNaN(n)) return "—";
  return `₹${inr.format(n)}`;
}

/** Summary-line fee: plain number, no ₹, no commas, decimals only if the fee has them. */
export function plainFee(n: number): string {
  if (Number.isInteger(n)) return String(n);
  return String(Math.round(n * 100) / 100);
}

const istDateTime = new Intl.DateTimeFormat("en-IN", {
  timeZone: "Asia/Kolkata",
  day: "2-digit",
  month: "short",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});

export function formatIst(d: Date | string | null | undefined): string {
  if (!d) return "—";
  const date = typeof d === "string" ? new Date(d) : d;
  if (Number.isNaN(date.getTime())) return "—";
  return `${istDateTime.format(date)} IST`;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** ISO date (YYYY-MM-DD) → "15 Dec 2026". */
export function formatDeadline(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!m) return iso;
  return `${Number(m[3])} ${MONTHS[Number(m[2]) - 1]} ${m[1]}`;
}

export function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/** Remove CR/LF and control characters so roster text can never inject email headers. */
export function headerSafe(s: string): string {
  return s.replace(/[\r\n\t\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim();
}

export function minutesBetween(a: Date, b: Date): number {
  return (b.getTime() - a.getTime()) / 60000;
}

export function humanDuration(ms: number): string {
  const neg = ms < 0;
  const abs = Math.abs(ms);
  const totalMin = Math.round(abs / 60000);
  let out: string;
  if (abs < 60000) out = `${Math.max(0, Math.round(abs / 1000))} s`;
  else if (totalMin < 60) out = `${totalMin} min`;
  else {
    const h = Math.floor(totalMin / 60);
    const m = totalMin % 60;
    out = m ? `${h} h ${m} min` : `${h} h`;
  }
  return neg ? `${out} ago` : out;
}
