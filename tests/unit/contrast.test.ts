// V3 §4.1 / §9.4: every text/background token pair passes WCAG AA, and globals.css mirrors the tokens.

import { describe, expect, it } from "vitest";
import { readFileSync } from "fs";
import { contrast, STATUS_COLORS, TEXT_PAIRS, TOKENS, usablePrimary } from "@/lib/ui/tokens";

describe("colour contrast (WCAG AA, 4.5:1 for text)", () => {
  it.each(TEXT_PAIRS)("%s", (_name, fg, bg) => {
    expect(contrast(fg, bg)).toBeGreaterThanOrEqual(4.5);
  });
  it("brand primary colours that fail AA with white text are refused", () => {
    expect(usablePrimary("#2F6B4F")).toBe("#2F6B4F");
    expect(usablePrimary("#F2A27A")).toBeNull();
    expect(usablePrimary("not-a-colour")).toBeNull();
  });
});

describe("globals.css mirrors lib/ui/tokens.ts", () => {
  const css = readFileSync("app/globals.css", "utf8");
  const v = (name: string) => new RegExp(`--${name}:\\s*(#[0-9A-Fa-f]{6})`).exec(css)?.[1]?.toUpperCase();
  it.each([
    ["cream", TOKENS.cream],
    ["paper", TOKENS.paper],
    ["line", TOKENS.line],
    ["ink", TOKENS.ink],
    ["ink-soft", TOKENS.inkSoft],
    ["leaf", TOKENS.leaf],
    ["leaf-soft", TOKENS.leafSoft],
    ["apricot", TOKENS.apricot],
    ["apricot-soft", TOKENS.apricotSoft],
    ["honey", STATUS_COLORS.talking[0]],
    ["honey-bg", STATUS_COLORS.talking[1]],
    ["coral", STATUS_COLORS.needs[0]],
    ["coral-bg", STATUS_COLORS.needs[1]],
    ["lilac", STATUS_COLORS.waiting[0]],
    ["lilac-bg", STATUS_COLORS.waiting[1]],
    ["pebble", STATUS_COLORS.passed[0]],
    ["pebble-bg", STATUS_COLORS.passed[1]],
    ["mist", STATUS_COLORS.noreply[0]],
    ["mist-bg", STATUS_COLORS.noreply[1]],
  ])("--%s", (name, hex) => expect(v(name)).toBe(hex.toUpperCase()));
  it("reduced motion disables animation", () => expect(css).toContain("prefers-reduced-motion: reduce"));
});
