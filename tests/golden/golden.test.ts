// Golden suite (§11–12): every roster file and conversation through the real pipeline on PGlite,
// with recorded AI outputs and again with the rules-only reader; run-level checks; kill criteria;
// same input → same verdict.

import { describe, expect, it } from "vitest";
import { killCriteria, runConversationSuite, runFileSuite, runRunLevelSuite, type EvalRow } from "@/lib/evals/runner";

const strip = (rows: EvalRow[]) => rows.map((r) => ({ id: r.id, pass: r.pass, detail: r.detail.replace(/"[0-9a-f-]{36}"/g, "") }));

describe("golden suite", () => {
  let all: EvalRow[] = [];

  it("roster files (§11.2)", async () => {
    const rows = await runFileSuite();
    all.push(...rows);
    for (const r of rows) expect.soft(r.pass, `${r.id}: ${r.detail}`).toBe(true);
  });

  it("conversations with recorded AI readings (§11.3)", async () => {
    const rows = await runConversationSuite("recorded_ai");
    all.push(...rows);
    for (const r of rows) expect.soft(r.pass, `${r.id}: ${r.detail}`).toBe(true);
  });

  it("conversations with the rules-only reader (§11.3)", async () => {
    const rows = await runConversationSuite("rules");
    all.push(...rows);
    for (const r of rows) expect.soft(r.pass, `${r.id}: ${r.detail}`).toBe(true);
  });

  it("run level: brief summary, idempotency, deadline, toggle matrix", async () => {
    const rows = await runRunLevelSuite();
    all.push(...rows);
    for (const r of rows) expect.soft(r.pass, `${r.id}: ${r.detail}`).toBe(true);
  });

  it("kill criteria all pass", () => {
    for (const k of killCriteria(all)) expect(k.pass, `${k.id}. ${k.label} — ${k.evidence}`).toBe(true);
  });

  it("same input → same verdict (engine golden set run twice)", async () => {
    const a = strip(await runConversationSuite("rules"));
    const b = strip(await runConversationSuite("rules"));
    expect(a).toEqual(b);
    all = [];
  });
});
