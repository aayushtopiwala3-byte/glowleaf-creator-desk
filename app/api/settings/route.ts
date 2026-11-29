// GET/POST /api/settings — control layer (switches + timers). Every change is logged with old/new values.

import { eq } from "drizzle-orm";
import { getDb } from "@/lib/db/client";
import { brandProfile, systemEvents } from "@/lib/db/schema";
import { guarded, json } from "@/lib/http";
import { getSettings, setSetting } from "@/lib/settings";
import { DEFAULT_SETTINGS, type SettingKey } from "@/lib/settings-defaults";
import { newId } from "@/lib/ids";
import { clampTimer, isAdminRequest } from "@/lib/admin";
import { isHexColor, usablePrimary } from "@/lib/ui/tokens";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = guarded(async () => {
  const db = await getDb();
  return json({ settings: await getSettings(db), brand: (await db.select().from(brandProfile).where(eq(brandProfile.isActive, true)))[0] ?? null });
});

export const POST = guarded(async (req: Request) => {
  // D37: changing settings requires the admin cookie (ADMIN_PASSWORD); viewing never does.
  if (!isAdminRequest(req)) {
    if ((req.headers.get("accept") ?? "").includes("text/html")) return Response.redirect(new URL("/settings?locked=1", req.url), 303);
    return json({ error: "Read-only — settings are locked on the public link. Unlock with the admin password on /settings." }, 403);
  }
  const db = await getDb();
  const ct = req.headers.get("content-type") ?? "";
  let input: Record<string, unknown> = {};
  if (ct.includes("json")) input = (await req.json()) as Record<string, unknown>;
  else {
    const f = await req.formData();
    input = Object.fromEntries(f.entries());
    // Unchecked checkboxes are absent from form posts.
    if (f.get("_form") === "switches") for (const k of ["ai_enabled", "counter_enabled", "holding_note_enabled", "live_sending"]) input[k] = f.get(k) === "on";
    if (f.get("_form") === "notifications") input.digest_enabled = f.get("digest_enabled") === "on";
  }
  const changed: string[] = [];
  const clamped: string[] = [];
  const current = await getSettings(db);
  for (const [k, def] of Object.entries(DEFAULT_SETTINGS)) {
    if (!(k in input)) continue;
    const raw = input[k];
    let v: boolean | number;
    if (typeof def === "boolean") v = raw === true || raw === "true" || raw === "on";
    else {
      const n = Number(raw);
      if (!Number.isFinite(n) || n <= 0) return json({ error: `${k} must be a positive number` }, 400);
      v = clampTimer(k, n);
      if (v !== n) clamped.push(`${k}: ${n} → ${v}`);
    }
    if (current[k as SettingKey] !== v) {
      await setSetting(db, k as SettingKey, v);
      changed.push(k);
    }
  }
  // Brand profile (brand-agnostic: "Glowleaf" is only seed data).
  if (typeof input.brand_name === "string" || typeof input.sender_name === "string" || typeof input.signature === "string" || typeof input.primary_color === "string" || typeof input.initials === "string") {
    const b = (await db.select().from(brandProfile).where(eq(brandProfile.isActive, true)))[0];
    if (b) {
      // V3: brand colour must keep white text readable (WCAG AA); initials are 1–2 letters.
      let primaryColor = b.primaryColor;
      if (typeof input.primary_color === "string" && input.primary_color.trim() !== "") {
        const c = input.primary_color.trim();
        if (!isHexColor(c)) return json({ error: "Brand colour must be a hex colour like #2F6B4F." }, 400);
        if (!usablePrimary(c)) return json({ error: "That colour is too light for white text to stay readable (WCAG AA). Pick a deeper shade." }, 400);
        primaryColor = c.toUpperCase();
      } else if (input.primary_color === "") primaryColor = null;
      const initials = typeof input.initials === "string" ? input.initials.replace(/[^A-Za-z]/g, "").slice(0, 2).toUpperCase() || null : b.initials;
      const next = { name: String(input.brand_name ?? b.name).slice(0, 100) || b.name, senderName: String(input.sender_name ?? b.senderName).slice(0, 100) || b.senderName, signature: String(input.signature ?? b.signature).slice(0, 500) || b.signature, primaryColor, initials };
      await db.update(brandProfile).set(next).where(eq(brandProfile.id, b.id));
      await db.insert(systemEvents).values({ id: newId(), kind: "settings_change", ok: true, detail: { key: "brand_profile", old: { name: b.name, senderName: b.senderName }, new: { name: next.name, senderName: next.senderName } }, createdAt: new Date() });
      changed.push("brand_profile");
    }
  }
  if ((req.headers.get("accept") ?? "").includes("text/html")) return Response.redirect(new URL("/settings?saved=1", req.url), 303);
  return json({ ok: true, changed, clamped, settings: await getSettings(db) });
});
