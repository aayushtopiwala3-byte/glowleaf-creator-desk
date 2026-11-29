// §6: freeze keeps the newest demo + newest live run and removes sandbox suppressions; dry run deletes nothing.

import { describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { createMemoryDb } from "@/lib/db/client";
import { messages, runs, suppression } from "@/lib/db/schema";
import { createRun } from "@/lib/jobs/createRun";
import { createDemoRun } from "@/lib/jobs/demo";
import { applyFreeze, planFreeze } from "@/lib/jobs/freeze";
import { singleRoster } from "@/lib/evals/runner";
import { newId } from "@/lib/ids";

describe("freeze", () => {
  it("dry run plans, apply deletes everything except the newest demo and newest live run", async () => {
    const db = await createMemoryDb();
    await createDemoRun(db);
    const demo2 = await createDemoRun(db);
    await createRun(db, { buffer: singleRoster("a@example.com"), fileName: "live-old.xlsx", mode: "live" });
    const liveNew = await createRun(db, { buffer: singleRoster("b@example.com"), fileName: "live-new.xlsx", mode: "live" });
    const sb = await createRun(db, { buffer: singleRoster("c@example.com"), fileName: "sandbox.xlsx", mode: "sandbox" });
    await createRun(db, { buffer: new TextEncoder().encode("not excel"), fileName: "bad.txt", mode: "live" });
    const sbMsg = (await db.select().from(messages).where(eq(messages.runId, sb.runId)))[0];
    await db.insert(suppression).values({ id: newId(), email: "c@example.com", reason: "old sandbox opt-out", sourceMessageId: sbMsg.id, createdAt: new Date() });

    const plan = await planFreeze(db);
    expect(plan.keep.map((k) => k.id).sort()).toEqual([demo2.runId, liveNew.runId].sort());
    expect(plan.deleteRuns).toHaveLength(4);
    expect(plan.sandboxSuppressions.map((s) => s.email)).toEqual(["c@example.com"]);
    expect(await db.select().from(runs)).toHaveLength(6); // dry run deleted nothing

    await applyFreeze(db, plan);
    expect((await db.select().from(runs)).map((r) => r.id).sort()).toEqual([demo2.runId, liveNew.runId].sort());
    expect(await db.select().from(suppression)).toHaveLength(0);
    expect((await db.select().from(messages).where(eq(messages.runId, sb.runId)))).toHaveLength(0);
  });
});
