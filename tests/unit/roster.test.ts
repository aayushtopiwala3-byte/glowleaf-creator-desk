import { describe, expect, it } from "vitest";
import { readFileSync } from "fs";
import { parseRoster } from "@/lib/roster/parse";
import { book, buildFixtureFiles } from "@/lib/evals/files";

const files = buildFixtureFiles();
const parse = (name: string) => {
  const d = files[name];
  return parseRoster(typeof d === "string" ? new TextEncoder().encode(d) : d, { fileName: name, now: new Date("2026-11-29T00:00:00Z") });
};
const codes = (r: ReturnType<typeof parseRoster>) => r.errors.map((e) => e.code);
const C = ["creator_id", "name", "email", "niche", "standard_fee", "max_fee"];
const I = ["invite_id", "creator_id", "campaign", "deliverables", "post_deadline", "manager_email"];
const okC = ["C001", "Riya", "riya@example.com", "Skincare", 10000, 14000];
const okI = ["INV-001", "C001", "Launch", "1 Reel", "2026-12-15", "m@example.com"];
const wb = (creators: unknown[][], invitations: unknown[][]) => parseRoster(book({ Creators: [C, ...creators] as never, Invitations: [I, ...invitations] as never }), { now: new Date("2026-11-29T00:00:00Z") });

describe("official template (§11.1)", () => {
  it("is accepted exactly as given, with no warnings", () => {
    const r = parseRoster(readFileSync("fixtures/official_template.xlsx"));
    expect(r.ok).toBe(true);
    expect(r.warnings).toEqual([]);
    expect(r.creators[0]).toMatchObject({ creatorId: "C001", name: "Riya Kapoor", email: "riya.kapoor@example.com", standardFee: 10000, maxFee: 14000 });
    expect(r.invitations[0]).toMatchObject({ inviteId: "INV-001", campaign: "Glow Serum Launch", deliverables: "1 Reel and 2 Stories", postDeadline: "2026-12-15", managerEmail: "manager@example.com" });
  });
});

describe("validation rules (§4.2)", () => {
  it("V-01 not a workbook / empty", () => {
    expect(codes(parse("F-14_not_excel.txt"))).toEqual(["V-01"]);
    expect(codes(parse("F-14_not_excel.csv"))).toEqual(["V-01"]);
    expect(codes(parse("F-14_empty.xlsx"))).toEqual(["V-01"]);
  });
  it("V-02 / V-03 missing sheets", () => {
    expect(codes(parse("F-04_no_creators_sheet.xlsx"))).toContain("V-02");
    expect(codes(parse("F-03_no_invitations_sheet.xlsx"))).toContain("V-03");
  });
  it("V-02 still collects manager emails for the rejection notice", () => expect(parse("F-04_no_creators_sheet.xlsx").managerEmails).toEqual(["boss@example.com"]));
  it("V-04 missing column names the sheet and column", () => {
    const r = parseRoster(book({ Creators: [["creator_id", "name", "niche", "standard_fee", "max_fee"], ["C001", "R", "S", 1, 2]], Invitations: [I, okI] }));
    expect(r.errors.find((e) => e.code === "V-04")).toMatchObject({ sheet: "Creators", field: "email" });
  });
  it("V-05 headers only", () => expect(codes(parse("F-14_headers_only.xlsx"))).toEqual(["V-05", "V-05"]));
  it("V-10 blank creator_id", () => expect(codes(wb([["", "R", "r@example.com", "S", 1000, 2000], okC], [okI]))).toContain("V-10"));
  it("V-11 creator with no email — invited or not", () => {
    expect(codes(parse("F-06_creator_no_email.xlsx"))).toContain("V-11");
    expect(codes(parse("F-07_uninvited_no_email.xlsx"))).toContain("V-11");
  });
  it("V-12 invalid email", () => expect(codes(parse("F-12_bad_email.xlsx"))).toContain("V-12"));
  it("V-13 fee blank / TBD / zero / negative", () => {
    expect(codes(parse("F-10_fee_tbd.xlsx"))).toContain("V-13");
    expect(codes(wb([["C001", "R", "r@example.com", "S", 0, 2000]], [okI]))).toContain("V-13");
    expect(codes(wb([["C001", "R", "r@example.com", "S", -5, 2000]], [okI]))).toContain("V-13");
    expect(codes(wb([["C001", "R", "r@example.com", "S", null, 2000]], [okI]))).toContain("V-13");
  });
  it("V-14 standard > max", () => expect(codes(parse("F-09_fees_inverted.xlsx"))).toContain("V-14"));
  it("V-15 duplicate creator: different data = error, exact = warning", () => {
    expect(codes(wb([okC, ["C001", "Other", "o@example.com", "S", 1000, 2000]], [okI]))).toContain("V-15");
    const exact = wb([okC, okC], [okI]);
    expect(exact.ok).toBe(true);
    expect(exact.warnings.map((w) => w.code)).toContain("V-15");
  });
  it("V-16 shared email is a warning", () => {
    const r = wb([okC, ["C002", "Twin", "riya@example.com", "S", 1000, 2000]], [okI]);
    expect(r.ok).toBe(true);
    expect(r.warnings.map((w) => w.code)).toContain("V-16");
  });
  it("V-20 blank invite_id", () => expect(codes(wb([okC], [["", "C001", "L", "D", "2026-12-15", "m@example.com"]]))).toContain("V-20"));
  it("V-21 duplicate invite_id", () => expect(codes(parse("F-11_dup_invite.xlsx"))).toContain("V-21"));
  it("V-22 unknown creator names row and id", () => {
    const e = parse("F-05_unknown_creator.xlsx").errors.find((x) => x.code === "V-22")!;
    expect(e.row).toBe(4);
    expect(e.message).toContain("C999");
  });
  it("V-23 blank or invalid manager email", () => {
    expect(codes(parse("F-08_no_manager_email.xlsx"))).toContain("V-23");
    expect(codes(wb([okC], [["INV-001", "C001", "L", "D", "2026-12-15", "boss@"]]))).toContain("V-23");
  });
  it("V-24 blank campaign / deliverables", () => expect(codes(wb([okC], [["INV-001", "C001", "", "", "2026-12-15", "m@example.com"]])).filter((c) => c === "V-24")).toHaveLength(2));
  it("V-25 bad deadline", () => expect(codes(wb([okC], [["INV-001", "C001", "L", "D", "someday", "m@example.com"]]))).toContain("V-25"));
  it("V-26 past deadline is a warning only (D10)", () => {
    const r = parse("F-16_past_deadline.xlsx");
    expect(r.ok).toBe(true);
    expect(r.warnings.map((w) => w.code)).toContain("V-26");
  });
  it("V-27 same creator invited twice is a warning", () => {
    const r = wb([okC], [okI, ["INV-002", "C001", "L", "D", "2026-12-15", "m@example.com"]]);
    expect(r.ok).toBe(true);
    expect(r.warnings.map((w) => w.code)).toContain("V-27");
  });
  it("V-29 non-standard invite id is a warning and kept exactly", () => {
    const r = wb([okC], [["Riya-Dec", "C001", "L", "D", "2026-12-15", "m@example.com"]]);
    expect(r.ok).toBe(true);
    expect(r.invitations[0].inviteId).toBe("Riya-Dec");
    expect(r.warnings.map((w) => w.code)).toContain("V-29");
  });
  it("V-30 more than 500 invitations", () => {
    const invs = Array.from({ length: 501 }, (_, i) => [`INV-${i + 1}`, "C001", "L", "D", "2026-12-15", "m@example.com"]);
    expect(codes(wb([okC], invs))).toContain("V-30");
  });
  it("collects every error in one pass (F-13)", () => expect(codes(parse("F-13_many_errors.xlsx")).sort()).toEqual(["V-11", "V-12", "V-14", "V-22", "V-23"]));
  it("messy but valid file is accepted with a warning per normalisation (F-02)", () => {
    const r = parse("F-02_messy_ok.xlsx");
    expect(r.ok).toBe(true);
    expect(r.creators.map((c) => [c.email, c.standardFee, c.maxFee])).toEqual([
      ["riya.kapoor@example.com", 10000, 12000],
      ["aarav@example.com", 120000, 150000],
      ["sana@example.com", 8000, 11000],
    ]);
    expect(r.invitations.map((i) => i.postDeadline)).toEqual(["2026-12-15", "2026-12-15", "2026-12-15"]);
    const w = new Set(r.warnings.map((x) => x.code));
    for (const c of ["N-01", "N-02", "N-03", "N-04", "N-05", "N-06", "N-07", "V-15"]) expect(w.has(c)).toBe(true);
  });
  it("header row may be below a title row", () => {
    const r = parseRoster(book({ Creators: [["Campaign roster"], C, okC], Invitations: [I, okI] }));
    expect(r.ok).toBe(true);
  });
});
