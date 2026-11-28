// post_deadline parsing → ISO date (YYYY-MM-DD). Indian convention: DD/MM/YYYY.

const MONTHS: Record<string, number> = {
  jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12,
};

export interface DateParse {
  iso: string | null;
  /** Set when the value was understood but needed interpretation (serial, DD/MM ambiguity…). */
  note?: string;
  ambiguous?: boolean;
}

function pad(n: number): string {
  return String(n).padStart(2, "0");
}

function valid(y: number, m: number, d: number): string | null {
  if (!Number.isInteger(y) || !Number.isInteger(m) || !Number.isInteger(d)) return null;
  if (y < 1900 || y > 2200 || m < 1 || m > 12 || d < 1 || d > 31) return null;
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return null;
  return `${y}-${pad(m)}-${pad(d)}`;
}

/** Excel serial (1900 date system, with the Lotus leap-year bug) → ISO. */
export function excelSerialToIso(serial: number): string | null {
  if (!Number.isFinite(serial) || serial < 1 || serial > 120000) return null;
  const ms = Math.round((serial - 25569) * 86400 * 1000);
  const dt = new Date(ms);
  return valid(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate());
}

export function parseDeadline(raw: unknown): DateParse {
  if (raw === null || raw === undefined) return { iso: null };
  if (raw instanceof Date) {
    if (Number.isNaN(raw.getTime())) return { iso: null };
    // SheetJS gives local-midnight dates for date cells; read the calendar day in UTC after
    // rounding to the nearest day so timezone offsets never shift it.
    const rounded = new Date(Math.round(raw.getTime() / 86400000) * 86400000);
    return { iso: valid(rounded.getUTCFullYear(), rounded.getUTCMonth() + 1, rounded.getUTCDate()), note: "read from an Excel date cell" };
  }
  if (typeof raw === "number") {
    const iso = excelSerialToIso(raw);
    return { iso, note: iso ? `Excel date serial ${raw} read as ${iso}` : undefined };
  }
  const s = String(raw).trim().replace(/\s+/g, " ");
  if (!s) return { iso: null };

  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T ].*)?$/.exec(s);
  if (m) return { iso: valid(+m[1], +m[2], +m[3]) };

  m = /^(\d{4})\/(\d{1,2})\/(\d{1,2})$/.exec(s);
  if (m) return { iso: valid(+m[1], +m[2], +m[3]), note: `"${s}" read as YYYY/MM/DD` };

  m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4}|\d{2})$/.exec(s);
  if (m) {
    const d = +m[1];
    const mo = +m[2];
    const y = m[3].length === 2 ? 2000 + +m[3] : +m[3];
    const iso = valid(y, mo, d);
    const ambiguous = d <= 12 && mo <= 12 && d !== mo;
    return {
      iso,
      ambiguous,
      note: iso ? `"${s}" read as DD/MM/YYYY → ${iso}${ambiguous ? " (day and month both ≤ 12; assumed DD/MM)" : ""}` : undefined,
    };
  }

  m = /^(\d{1,2})(?:st|nd|rd|th)?[ -]([A-Za-z]{3,9})\.?,?[ -](\d{4})$/.exec(s);
  if (m) {
    const mo = MONTHS[m[2].slice(0, 4).toLowerCase()] ?? MONTHS[m[2].slice(0, 3).toLowerCase()];
    if (mo) {
      const iso = valid(+m[3], mo, +m[1]);
      return { iso, note: iso ? `"${s}" read as ${iso}` : undefined };
    }
  }

  m = /^([A-Za-z]{3,9})\.? (\d{1,2})(?:st|nd|rd|th)?,? (\d{4})$/.exec(s);
  if (m) {
    const mo = MONTHS[m[1].slice(0, 4).toLowerCase()] ?? MONTHS[m[1].slice(0, 3).toLowerCase()];
    if (mo) {
      const iso = valid(+m[3], mo, +m[2]);
      return { iso, note: iso ? `"${s}" read as ${iso}` : undefined };
    }
  }

  // A numeric string that is an Excel serial (e.g. "46371").
  if (/^\d{5}(?:\.0+)?$/.test(s)) {
    const iso = excelSerialToIso(Number(s));
    return { iso, note: iso ? `Excel date serial ${s} read as ${iso}` : undefined };
  }

  return { iso: null };
}

/** Today's date in IST as ISO, for the "deadline already passed" warning. */
export function todayIstIso(now: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
  return parts; // en-CA formats as YYYY-MM-DD
}
