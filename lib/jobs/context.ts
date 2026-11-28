import { eq } from "drizzle-orm";
import type { Exec } from "../db/client";
import { brandProfile, invitations, runs } from "../db/schema";
import type { Brand } from "../email/templates";
import type { RunSettings } from "../settings-defaults";
import type { RunRow } from "./outbox";

export function runNow(run: Pick<RunRow, "sandboxClockOffsetMin">, real: Date = new Date()): Date {
  return new Date(real.getTime() + (run.sandboxClockOffsetMin ?? 0) * 60000);
}

export async function activeBrand(db: Exec): Promise<Brand & { id: string }> {
  const rows = await db.select().from(brandProfile).where(eq(brandProfile.isActive, true)).limit(1);
  const b = rows[0];
  if (!b) return { id: "brand-default", name: "Your brand", senderName: "The Partnerships Team", signature: "Warm regards,\nThe Partnerships Team" };
  return { id: b.id, name: b.name, senderName: b.senderName, signature: b.signature };
}

export async function brandFor(db: Exec, brandId: string): Promise<Brand> {
  const rows = await db.select().from(brandProfile).where(eq(brandProfile.id, brandId)).limit(1);
  if (rows[0]) return { name: rows[0].name, senderName: rows[0].senderName, signature: rows[0].signature };
  return activeBrand(db);
}

export interface RunContext {
  run: RunRow;
  settings: RunSettings;
  brand: Brand;
  managerEmails: string[];
}

export async function loadRunContext(db: Exec, runId: string): Promise<RunContext | null> {
  const r = await db.select().from(runs).where(eq(runs.id, runId)).limit(1);
  if (!r[0]) return null;
  const run = r[0];
  const mgr = await db.selectDistinct({ m: invitations.managerEmail }).from(invitations).where(eq(invitations.runId, runId));
  return { run, settings: run.settingsSnapshot as RunSettings, brand: await brandFor(db, run.brandId), managerEmails: mgr.map((x) => x.m) };
}
