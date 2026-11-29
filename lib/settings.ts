import { eq } from "drizzle-orm";
import type { Exec } from "./db/client";
import { settings, systemEvents } from "./db/schema";
import { DEFAULT_SETTINGS, type AppSettings, type RunSettings, type SettingKey } from "./settings-defaults";
import { newId } from "./ids";
import { clampTimer } from "./admin";

export async function getSettings(db: Exec): Promise<AppSettings> {
  const rows = await db.select().from(settings);
  const out = { ...DEFAULT_SETTINGS } as unknown as AppSettings;
  for (const r of rows) {
    if (r.key in DEFAULT_SETTINGS) (out as Record<string, unknown>)[r.key] = typeof r.value === "number" ? clampTimer(r.key, r.value) : r.value;
  }
  return out;
}

export async function setSetting(db: Exec, key: SettingKey, value: boolean | number): Promise<void> {
  const before = await db.select().from(settings).where(eq(settings.key, key));
  const now = new Date();
  await db
    .insert(settings)
    .values({ key, value, updatedAt: now })
    .onConflictDoUpdate({ target: settings.key, set: { value, updatedAt: now } });
  await db.insert(systemEvents).values({ id: newId(), kind: "settings_change", ok: true, detail: { key, old: before[0]?.value ?? null, new: value }, createdAt: now });
}

export function snapshotFor(s: AppSettings, kind: "live" | "sandbox"): RunSettings {
  const sandbox = kind === "sandbox";
  return {
    aiEnabled: s.ai_enabled,
    counterEnabled: s.counter_enabled,
    holdingNoteEnabled: s.holding_note_enabled,
    liveSending: s.live_sending,
    reminderAfterMin: sandbox ? s.sandbox_reminder_after_min : s.reminder_after_min,
    noResponseAfterMin: sandbox ? s.sandbox_no_response_after_min : s.no_response_after_min,
    runDeadlineMin: sandbox ? s.sandbox_run_deadline_min : s.run_deadline_min,
  };
}
