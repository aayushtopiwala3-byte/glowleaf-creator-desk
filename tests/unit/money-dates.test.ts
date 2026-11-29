import { describe, expect, it } from "vitest";
import { findMoneyMentions, parseMoney } from "@/lib/roster/money";
import { parseDeadline, excelSerialToIso } from "@/lib/roster/dates";
import { amountInQuote } from "@/lib/reply/checker";

describe("money parser (§4.1, §6.2)", () => {
  it.each([
    [10000, 10000],
    ["10000", 10000],
    ["10,000", 10000],
    ["₹10,000", 10000],
    ["Rs. 10000", 10000],
    ["Rs 10,000", 10000],
    ["INR 10000", 10000],
    ["10k", 10000],
    ["10K", 10000],
    ["₹12k", 12000],
    ["12 thousand", 12000],
    ["1.2L", 120000],
    ["1.2 lakh", 120000],
    ["1.5 lakhs", 150000],
    ["10000.0", 10000],
    ["1,20,000", 120000],
    ["12,000/-", 12000],
  ])("parses %s → %d", (raw, want) => expect(parseMoney(raw)).toBe(want));

  it.each(["TBD", "", "   ", "abc10", "ten", "thousand", null, undefined])("rejects %s", (raw) => expect(parseMoney(raw)).toBeNull());
  it("number words are read since V2 §1.4 (D35)", () => expect(parseMoney("ten thousand")).toBe(10000));

  it("finds amounts in free text but not dates, counts or phone numbers", () => {
    const m = findMoneyMentions("I charge 20k, I have 500k followers. Post on 15/12/2026 or 20 Dec. Call 98765 43210. 1 Reel and 2 Stories.");
    expect(m.map((x) => x.value)).toEqual([20000, 500000]);
  });

  it("checker reads quotes with our own parser", () => {
    expect(amountInQuote("12,000")).toBe(12000);
    expect(amountInQuote("₹12k")).toBe(12000);
    expect(amountInQuote("12 thousand")).toBe(12000);
    expect(amountInQuote("1.2L")).toBe(120000);
    expect(amountInQuote("12")).toBe(12);
  });
});

describe("date parser (§4.1)", () => {
  it("ISO", () => expect(parseDeadline("2026-12-15").iso).toBe("2026-12-15"));
  it("Excel serial", () => {
    expect(parseDeadline(46371).iso).toBe("2026-12-15");
    expect(excelSerialToIso(46371)).toBe("2026-12-15");
  });
  it("DD/MM/YYYY and DD-MM-YYYY (Indian convention)", () => {
    expect(parseDeadline("15/12/2026").iso).toBe("2026-12-15");
    expect(parseDeadline("15-12-2026").iso).toBe("2026-12-15");
  });
  it("ambiguous day/month is DD/MM with a flag", () => {
    const d = parseDeadline("05/06/2026");
    expect(d.iso).toBe("2026-06-05");
    expect(d.ambiguous).toBe(true);
  });
  it("15 Dec 2026", () => expect(parseDeadline("15 Dec 2026").iso).toBe("2026-12-15"));
  it("JS Date cell", () => expect(parseDeadline(new Date(Date.UTC(2026, 11, 15))).iso).toBe("2026-12-15"));
  it("rejects nonsense", () => {
    expect(parseDeadline("next week").iso).toBeNull();
    expect(parseDeadline("31/02/2026").iso).toBeNull();
    expect(parseDeadline("").iso).toBeNull();
  });
});
