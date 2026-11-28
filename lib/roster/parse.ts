// Roster parsing + validation (build prompt §4). Pure: buffer in, RosterResult out.
// Tolerant of cosmetic mess (warnings), strict on anything that would make outreach wrong (errors).
// Collects ALL problems in one pass; never throws for user input.

import * as XLSX from "xlsx";
import { parseMoney, moneyNeedsNormalising } from "./money";
import { parseDeadline, todayIstIso } from "./dates";
import { cellText, headerKey, isBlankRow, normaliseEmail, sheetKey } from "./normalise";
import {
  CREATOR_COLUMNS,
  INVITATION_COLUMNS,
  MAX_FILE_BYTES,
  MAX_INVITATIONS,
  type CreatorRow,
  type InvitationRow,
  type Issue,
  type RosterResult,
} from "./types";

type SheetName = "Creators" | "Invitations";

interface Ctx {
  errors: Issue[];
  warnings: Issue[];
}

function add(ctx: Ctx, i: Omit<Issue, "value"> & { value?: unknown }) {
  const issue: Issue = { ...i, value: i.value === undefined || i.value === null ? null : cellText(i.value) || String(i.value) };
  if (issue.level === "ERROR") ctx.errors.push(issue);
  else ctx.warnings.push(issue);
}

function fileError(ctx: Ctx, code: string, message: string, fix: string) {
  add(ctx, { code, level: "ERROR", sheet: "File", row: null, field: null, message, fix });
}

/** Detect the container format from magic bytes. */
function sniff(buf: Uint8Array): "xlsx" | "ole" | "unknown" {
  if (buf.length >= 4 && buf[0] === 0x50 && buf[1] === 0x4b && buf[2] === 0x03 && buf[3] === 0x04) return "xlsx";
  if (buf.length >= 8 && buf[0] === 0xd0 && buf[1] === 0xcf && buf[2] === 0x11 && buf[3] === 0xe0) return "ole";
  return "unknown";
}

interface SheetTable {
  /** Excel row number of the header row. */
  headerRow: number;
  /** Column index per required key (undefined = missing). */
  cols: Record<string, number | undefined>;
  /** Data rows: Excel row number + raw cells. */
  rows: { row: number; cells: unknown[] }[];
}

function readTable(ctx: Ctx, ws: XLSX.WorkSheet, sheet: SheetName, required: readonly string[]): SheetTable {
  const ref = ws["!ref"];
  const range = ref ? XLSX.utils.decode_range(ref) : { s: { r: 0, c: 0 }, e: { r: 0, c: 0 } };
  const aoa = ref
    ? (XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: null, blankrows: true }) as unknown[][])
    : [];
  const firstRow = range.s.r + 1;
  const firstCol = range.s.c;
  const wanted = required.map((k) => headerKey(k));

  // Header = first row (of the first 5) containing every required header; else the best partial match.
  let best = { idx: -1, score: 0 };
  for (let i = 0; i < Math.min(5, aoa.length); i++) {
    const keys = (aoa[i] ?? []).map(headerKey);
    const score = wanted.filter((w) => keys.includes(w)).length;
    if (score === wanted.length) {
      best = { idx: i, score };
      break;
    }
    if (score > best.score) best = { idx: i, score };
  }
  const headerIdx = best.idx === -1 ? 0 : best.idx;
  const headerCells = aoa[headerIdx] ?? [];
  const headerRow = firstRow + headerIdx;
  const cols: Record<string, number | undefined> = {};
  const used = new Set<number>();
  for (const key of required) {
    const idx = headerCells.findIndex((c) => headerKey(c) === headerKey(key));
    if (idx === -1) {
      cols[key] = undefined;
      add(ctx, {
        code: "V-04",
        level: "ERROR",
        sheet,
        row: headerRow,
        field: key,
        message: `The ${sheet} sheet has no "${key}" column.`,
        fix: `Add a column headed "${key}" to the ${sheet} sheet (headers must be in one of the first 5 rows).`,
      });
    } else {
      cols[key] = idx;
      used.add(idx);
      const raw = cellText(headerCells[idx]);
      if (raw !== key) {
        add(ctx, {
          code: "N-02",
          level: "WARNING",
          sheet,
          row: headerRow,
          field: key,
          value: raw,
          message: `Header "${raw}" read as "${key}".`,
          fix: `Optional: rename the header to "${key}".`,
        });
      }
    }
  }
  headerCells.forEach((c, idx) => {
    const t = cellText(c);
    if (t && !used.has(idx)) {
      add(ctx, {
        code: "N-06",
        level: "WARNING",
        sheet,
        row: headerRow,
        field: t,
        value: t,
        message: `Extra column "${t}" in ${sheet} was ignored.`,
        fix: "No action needed; extra columns are ignored.",
      });
    }
  });

  const rows: { row: number; cells: unknown[] }[] = [];
  for (let i = headerIdx + 1; i < aoa.length; i++) {
    const cells = aoa[i] ?? [];
    if (isBlankRow(cells)) continue;
    rows.push({ row: firstRow + i, cells });
  }
  void firstCol;
  return { headerRow, cols, rows };
}

function get(t: SheetTable, cells: unknown[], key: string): unknown {
  const idx = t.cols[key];
  return idx === undefined ? undefined : cells[idx];
}

export interface ParseOptions {
  fileName?: string;
  /** Emails on the suppression list (already lowercased). Used only for info, not errors. */
  now?: Date;
}

export function parseRoster(input: ArrayBuffer | Uint8Array, opts: ParseOptions = {}): RosterResult {
  const ctx: Ctx = { errors: [], warnings: [] };
  const buf = input instanceof Uint8Array ? input : new Uint8Array(input);
  const empty: RosterResult = { ok: false, errors: ctx.errors, warnings: ctx.warnings, creators: [], invitations: [], managerEmails: [] };

  if (buf.length === 0) {
    fileError(ctx, "V-01", "The file is empty.", "Upload the roster saved as an Excel workbook (.xlsx).");
    return empty;
  }
  if (buf.length > MAX_FILE_BYTES) {
    fileError(ctx, "V-30", `The file is ${(buf.length / 1024 / 1024).toFixed(1)} MB; the limit is 5 MB.`, "Split the roster or remove unused sheets and images, then upload again.");
    return empty;
  }
  const kind = sniff(buf);
  if (kind === "unknown") {
    const name = opts.fileName ?? "the file";
    fileError(
      ctx,
      "V-01",
      `${name} is not an Excel workbook (it looks like ${/\.csv$/i.test(name) ? "a CSV file" : "text or another format"}).`,
      "Download the official template, fill it in, and upload it as .xlsx.",
    );
    return empty;
  }

  let wb: XLSX.WorkBook;
  try {
    wb = XLSX.read(buf, { type: "array", cellDates: true, dense: false, WTF: false });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    const pw = /password|encrypt/i.test(msg);
    fileError(
      ctx,
      "V-01",
      pw ? "The workbook is password-protected, so it cannot be read." : `The file could not be read as an Excel workbook (${msg.slice(0, 120)}).`,
      pw ? "Remove the password (File → Info → Protect Workbook) and upload again." : "Re-save the roster from Excel as .xlsx and upload again.",
    );
    return empty;
  }
  if (!wb.SheetNames || wb.SheetNames.length === 0) {
    fileError(ctx, "V-01", "The workbook has no sheets.", "Use the official template.");
    return empty;
  }

  // Sheet matching: case-insensitive after trimming.
  const found: Partial<Record<SheetName, string>> = {};
  for (const name of wb.SheetNames) {
    const k = sheetKey(name);
    if (k === "creators" && !found.Creators) found.Creators = name;
    else if (k === "invitations" && !found.Invitations) found.Invitations = name;
    else {
      add(ctx, {
        code: "N-07",
        level: "WARNING",
        sheet: "File",
        row: null,
        field: null,
        value: name,
        message: `Extra sheet "${name}" was ignored.`,
        fix: "No action needed; only Creators and Invitations are read.",
      });
    }
  }
  for (const s of ["Creators", "Invitations"] as SheetName[]) {
    const actual = found[s];
    if (!actual) {
      add(ctx, {
        code: s === "Creators" ? "V-02" : "V-03",
        level: "ERROR",
        sheet: s,
        row: null,
        field: null,
        message: `The workbook has no "${s}" sheet.`,
        fix: `Add a sheet named "${s}" with the columns ${(s === "Creators" ? CREATOR_COLUMNS : INVITATION_COLUMNS).join(", ")}.`,
      });
    } else if (actual !== s) {
      add(ctx, {
        code: "N-01",
        level: "WARNING",
        sheet: s,
        row: null,
        field: null,
        value: actual,
        message: `Sheet "${actual}" read as "${s}".`,
        fix: `Optional: rename the sheet to "${s}".`,
      });
    }
  }

  // ---------- Creators ----------
  const creators: CreatorRow[] = [];
  const creatorById = new Map<string, CreatorRow>();
  let creatorsAvailable = false;
  if (found.Creators) {
    const t = readTable(ctx, wb.Sheets[found.Creators], "Creators", CREATOR_COLUMNS);
    if (t.rows.length === 0) {
      add(ctx, {
        code: "V-05",
        level: "ERROR",
        sheet: "Creators",
        row: null,
        field: null,
        message: "The Creators sheet has no data rows.",
        fix: "Add one row per creator under the header row.",
      });
    } else creatorsAvailable = t.cols["creator_id"] !== undefined;

    const emailOwners = new Map<string, string>();
    for (const { row, cells } of t.rows) {
      const creatorId = cellText(get(t, cells, "creator_id"));
      const name = cellText(get(t, cells, "name"));
      const niche = cellText(get(t, cells, "niche"));
      const rawEmail = get(t, cells, "email");
      const rawStd = get(t, cells, "standard_fee");
      const rawMax = get(t, cells, "max_fee");
      let rowOk = true;

      if (t.cols["creator_id"] !== undefined && !creatorId) {
        rowOk = false;
        add(ctx, { code: "V-10", level: "ERROR", sheet: "Creators", row, field: "creator_id", message: `Row ${row} has no creator_id.`, fix: "Give every creator a unique ID (e.g. C001)." });
      }

      let email = "";
      if (t.cols["email"] !== undefined) {
        const e = normaliseEmail(rawEmail);
        if (!cellText(rawEmail)) {
          rowOk = false;
          add(ctx, {
            code: "V-11",
            level: "ERROR",
            sheet: "Creators",
            row,
            field: "email",
            message: `Creator ${creatorId || `on row ${row}`}${name ? ` (${name})` : ""} has no email address.`,
            fix: "Add the creator's email address. Creators are reachable by email only.",
          });
        } else if (!e.valid) {
          rowOk = false;
          add(ctx, {
            code: "V-12",
            level: "ERROR",
            sheet: "Creators",
            row,
            field: "email",
            value: rawEmail,
            message: `Creator ${creatorId || `on row ${row}`} has an invalid email address "${cellText(rawEmail)}".`,
            fix: "Use a full address like name@domain.com.",
          });
        } else {
          email = e.email;
          for (const note of e.notes) {
            add(ctx, { code: "N-03", level: "WARNING", sheet: "Creators", row, field: "email", value: rawEmail, message: `Email ${note} → ${e.email}.`, fix: "No action needed." });
          }
        }
      }

      const fees: Record<"standard_fee" | "max_fee", number | null> = { standard_fee: null, max_fee: null };
      for (const [key, raw] of [["standard_fee", rawStd], ["max_fee", rawMax]] as const) {
        if (t.cols[key] === undefined) continue;
        const v = parseMoney(raw);
        if (v === null || v <= 0) {
          rowOk = false;
          add(ctx, {
            code: "V-13",
            level: "ERROR",
            sheet: "Creators",
            row,
            field: key,
            value: raw,
            message: `Creator ${creatorId || `on row ${row}`} has ${cellText(raw) ? `an invalid ${key} "${cellText(raw)}"` : `no ${key}`}${v !== null && v <= 0 ? " (must be more than 0)" : ""}.`,
            fix: `Enter ${key} as a number of rupees, e.g. 10000.`,
          });
        } else {
          fees[key] = v;
          if (moneyNeedsNormalising(raw) && !(typeof raw === "string" && /^\d+$/.test(raw.trim()))) {
            add(ctx, { code: "N-04", level: "WARNING", sheet: "Creators", row, field: key, value: raw, message: `${key} "${cellText(raw)}" read as ${v}.`, fix: "No action needed." });
          }
        }
      }
      if (fees.standard_fee !== null && fees.max_fee !== null && fees.standard_fee > fees.max_fee) {
        rowOk = false;
        add(ctx, {
          code: "V-14",
          level: "ERROR",
          sheet: "Creators",
          row,
          field: "standard_fee",
          value: String(fees.standard_fee),
          message: `Creator ${creatorId || `on row ${row}`}: standard_fee ${fees.standard_fee} is higher than max_fee ${fees.max_fee}.`,
          fix: "The approved maximum must be at least the standard fee. Correct one of the two values.",
        });
      }

      if (!creatorId) continue;
      const key = creatorId.toLowerCase();
      const existing = creatorById.get(key);
      if (existing) {
        const same =
          existing.name === name &&
          existing.email === email &&
          existing.niche === niche &&
          existing.standardFee === fees.standard_fee &&
          existing.maxFee === fees.max_fee;
        if (same) {
          add(ctx, { code: "V-15", level: "WARNING", sheet: "Creators", row, field: "creator_id", value: creatorId, message: `Row ${row} is an exact duplicate of creator ${creatorId} (row ${existing.row}); the duplicate was removed.`, fix: "Optional: delete the duplicate row." });
        } else {
          add(ctx, {
            code: "V-15",
            level: "ERROR",
            sheet: "Creators",
            row,
            field: "creator_id",
            value: creatorId,
            message: `creator_id ${creatorId} appears on rows ${existing.row} and ${row} with different details.`,
            fix: "Keep one row per creator, or give the second creator a different ID.",
          });
        }
        continue;
      }
      if (email) {
        const owner = emailOwners.get(email);
        if (owner && owner.toLowerCase() !== key) {
          add(ctx, { code: "V-16", level: "WARNING", sheet: "Creators", row, field: "email", value: email, message: `Creators ${owner} and ${creatorId} share the email ${email}.`, fix: "Check that this is intended." });
        } else emailOwners.set(email, creatorId);
      }
      const c: CreatorRow = {
        creatorId,
        name,
        email,
        niche,
        standardFee: fees.standard_fee ?? 0,
        maxFee: fees.max_fee ?? 0,
        row,
      };
      creatorById.set(key, c);
      if (rowOk) creators.push(c);
    }
  }

  // ---------- Invitations ----------
  const invitations: InvitationRow[] = [];
  const managerEmails = new Set<string>();
  if (found.Invitations) {
    const t = readTable(ctx, wb.Sheets[found.Invitations], "Invitations", INVITATION_COLUMNS);
    if (t.rows.length === 0) {
      add(ctx, {
        code: "V-05",
        level: "ERROR",
        sheet: "Invitations",
        row: null,
        field: null,
        message: "The Invitations sheet has no data rows.",
        fix: "Add one row per invitation under the header row.",
      });
    }
    if (t.rows.length > MAX_INVITATIONS) {
      add(ctx, {
        code: "V-30",
        level: "ERROR",
        sheet: "Invitations",
        row: null,
        field: null,
        message: `The file has ${t.rows.length} invitations; the limit is ${MAX_INVITATIONS}.`,
        fix: `Split the campaign into files of at most ${MAX_INVITATIONS} invitations.`,
      });
    }
    const seenInvite = new Map<string, number>();
    const invitedCreators = new Map<string, number>();
    const today = todayIstIso(opts.now);
    let order = 0;
    for (const { row, cells } of t.rows) {
      const inviteId = cellText(get(t, cells, "invite_id"));
      const creatorIdRaw = cellText(get(t, cells, "creator_id"));
      const campaign = cellText(get(t, cells, "campaign"));
      const deliverables = cellText(get(t, cells, "deliverables"));
      const rawDeadline = get(t, cells, "post_deadline");
      const rawManager = get(t, cells, "manager_email");
      let rowOk = true;
      const label = inviteId || `row ${row}`;

      if (t.cols["invite_id"] !== undefined) {
        if (!inviteId) {
          rowOk = false;
          add(ctx, { code: "V-20", level: "ERROR", sheet: "Invitations", row, field: "invite_id", message: `Row ${row} has no invite_id.`, fix: "Give every invitation a unique ID, e.g. INV-001." });
        } else {
          const prev = seenInvite.get(inviteId.toLowerCase());
          if (prev !== undefined) {
            rowOk = false;
            add(ctx, { code: "V-21", level: "ERROR", sheet: "Invitations", row, field: "invite_id", value: inviteId, message: `invite_id ${inviteId} is used on rows ${prev} and ${row}.`, fix: "Every invitation needs its own invite_id." });
          } else seenInvite.set(inviteId.toLowerCase(), row);
          if (!/^INV-\d+$/.test(inviteId)) {
            add(ctx, { code: "V-29", level: "WARNING", sheet: "Invitations", row, field: "invite_id", value: inviteId, message: `invite_id "${inviteId}" is not in the INV-### form; it will be used exactly as written.`, fix: "Optional: use the INV-001 form." });
          }
        }
      }

      let creatorId = creatorIdRaw;
      if (t.cols["creator_id"] !== undefined) {
        if (!creatorIdRaw) {
          rowOk = false;
          add(ctx, { code: "V-22", level: "ERROR", sheet: "Invitations", row, field: "creator_id", message: `Invitation ${label} has no creator_id.`, fix: "Enter the creator_id of a creator listed in the Creators sheet." });
        } else if (found.Creators && creatorsAvailable) {
          const c = creatorById.get(creatorIdRaw.toLowerCase());
          if (!c) {
            rowOk = false;
            add(ctx, {
              code: "V-22",
              level: "ERROR",
              sheet: "Invitations",
              row,
              field: "creator_id",
              value: creatorIdRaw,
              message: `Invitation ${label} is for creator ${creatorIdRaw}, who is not in the Creators sheet.`,
              fix: `Add creator ${creatorIdRaw} to the Creators sheet, or correct the creator_id.`,
            });
          } else {
            if (c.creatorId !== creatorIdRaw) {
              add(ctx, { code: "N-08", level: "WARNING", sheet: "Invitations", row, field: "creator_id", value: creatorIdRaw, message: `creator_id "${creatorIdRaw}" matched creator ${c.creatorId} (different letter case).`, fix: "No action needed." });
            }
            creatorId = c.creatorId;
            const prevInv = invitedCreators.get(c.creatorId.toLowerCase());
            if (prevInv !== undefined) {
              add(ctx, { code: "V-27", level: "WARNING", sheet: "Invitations", row, field: "creator_id", value: c.creatorId, message: `Creator ${c.creatorId} is invited more than once in this file (rows ${prevInv} and ${row}).`, fix: "Check that this is intended." });
            } else invitedCreators.set(c.creatorId.toLowerCase(), row);
          }
        }
      }

      if (t.cols["campaign"] !== undefined && !campaign) {
        rowOk = false;
        add(ctx, { code: "V-24", level: "ERROR", sheet: "Invitations", row, field: "campaign", message: `Invitation ${label} has no campaign.`, fix: "Enter the campaign and product name." });
      }
      if (t.cols["deliverables"] !== undefined && !deliverables) {
        rowOk = false;
        add(ctx, { code: "V-24", level: "ERROR", sheet: "Invitations", row, field: "deliverables", message: `Invitation ${label} has no deliverables.`, fix: "Enter what the creator is expected to deliver, e.g. 1 Reel and 2 Stories." });
      }

      let postDeadline = "";
      if (t.cols["post_deadline"] !== undefined) {
        const d = parseDeadline(rawDeadline);
        if (!d.iso) {
          rowOk = false;
          add(ctx, {
            code: "V-25",
            level: "ERROR",
            sheet: "Invitations",
            row,
            field: "post_deadline",
            value: rawDeadline,
            message: cellText(rawDeadline) ? `Invitation ${label} has a post_deadline that can't be read: "${cellText(rawDeadline)}".` : `Invitation ${label} has no post_deadline.`,
            fix: "Enter the date as YYYY-MM-DD (e.g. 2026-12-15) or DD/MM/YYYY.",
          });
        } else {
          postDeadline = d.iso;
          const asText = typeof rawDeadline === "string" ? rawDeadline.trim() : null;
          if (d.note && asText !== d.iso) {
            add(ctx, { code: "N-05", level: "WARNING", sheet: "Invitations", row, field: "post_deadline", value: rawDeadline, message: `post_deadline ${d.note}.`, fix: d.ambiguous ? "Check the date; use YYYY-MM-DD to avoid ambiguity." : "No action needed." });
          }
          if (d.iso < today) {
            add(ctx, { code: "V-26", level: "WARNING", sheet: "Invitations", row, field: "post_deadline", value: d.iso, message: `Invitation ${label}: post_deadline ${d.iso} has already passed.`, fix: "Check the posting deadline; outreach will still go ahead." });
          }
        }
      }

      let managerEmail = "";
      if (t.cols["manager_email"] !== undefined) {
        const e = normaliseEmail(rawManager);
        if (!cellText(rawManager)) {
          rowOk = false;
          add(ctx, { code: "V-23", level: "ERROR", sheet: "Invitations", row, field: "manager_email", message: `Invitation ${label} has no manager_email.`, fix: "Enter the email of the brand manager to report to." });
        } else if (!e.valid) {
          rowOk = false;
          add(ctx, { code: "V-23", level: "ERROR", sheet: "Invitations", row, field: "manager_email", value: rawManager, message: `Invitation ${label} has an invalid manager_email "${cellText(rawManager)}".`, fix: "Use a full address like manager@yourbrand.com." });
        } else {
          managerEmail = e.email;
          managerEmails.add(e.email);
          for (const note of e.notes) {
            add(ctx, { code: "N-03", level: "WARNING", sheet: "Invitations", row, field: "manager_email", value: rawManager, message: `manager_email ${note} → ${e.email}.`, fix: "No action needed." });
          }
        }
      }

      if (rowOk && inviteId) {
        invitations.push({ inviteId, creatorId, campaign, deliverables, postDeadline, managerEmail, row, sheetOrder: order++ });
      }
    }
  }

  const ok = ctx.errors.length === 0;
  return {
    ok,
    errors: ctx.errors,
    warnings: ctx.warnings,
    creators: ok ? creators : [],
    invitations: ok ? invitations : [],
    managerEmails: [...managerEmails],
  };
}

/** One line per problem for emails and logs. */
export function describeIssue(i: Issue): string {
  const where = [i.sheet && i.sheet !== "File" ? `${i.sheet} sheet` : i.sheet === "File" ? "File" : null, i.row ? `row ${i.row}` : null]
    .filter(Boolean)
    .join(", ");
  return `[${i.code}${where ? ` · ${where}` : ""}] ${i.message} Fix: ${i.fix}`;
}
