// V3 §6.7 Command palette data endpoint: campaigns (with practice flag and time) and creators, real first.

import { describe, expect, it } from "vitest";
import { getDb } from "@/lib/db/client";
import { createDemoRun } from "@/lib/jobs/demo";
import { GET as paletteGET } from "@/app/api/palette/route";

describe("command palette (§6.7)", () => {
  it("lists campaigns and creators; practice ones are flagged and real creators come first", async () => {
    const db = await getDb();
    const demo = await createDemoRun(db);
    const res = await paletteGET();
    expect(res.status).toBe(200);
    const body = (await res.json()) as { campaigns: { id: string; name: string; practice: boolean; when: string }[]; creators: { email: string; name: string; practice: boolean }[] };
    const c = body.campaigns.find((x) => x.id === demo.runId);
    expect(c).toBeTruthy();
    expect(c!.practice).toBe(true);
    expect(c!.name).toBe("Vitamin C Glow Serum Launch");
    expect(c!.when.length).toBeGreaterThan(0);
    expect(body.creators.some((x) => x.name === "Neha Kulkarni" && x.practice)).toBe(true);
    const firstPractice = body.creators.findIndex((x) => x.practice);
    expect(body.creators.slice(firstPractice).every((x) => x.practice)).toBe(true);
  });
});
