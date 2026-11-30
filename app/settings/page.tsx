// V3 §5.7 Settings: Brand · Rules · Notifications · Opt-out list · Under the hood.
// Viewable by anyone; every save needs the admin unlock (D37). Locked controls look calm, not broken.

import { desc, eq, isNull } from "drizzle-orm";
import { cookies } from "next/headers";
import { getDb } from "@/lib/db/client";
import { brandProfile, suppression, systemEvents } from "@/lib/db/schema";
import { getSettings } from "@/lib/settings";
import { ADMIN_COOKIE, adminConfigured, TIMER_BOUNDS, verifyAdminToken } from "@/lib/admin";
import { istWhen } from "@/lib/ui/copy";
import { lastDigestAt } from "@/lib/jobs/digest";
import { Banner, Card, Empty } from "@/components/ui";
import { UnderTheHood } from "@/components/UnderTheHood";
import { IconLock } from "@/components/icons";

export const dynamic = "force-dynamic";

const SWITCHES = [
  { key: "ai_enabled", label: "Read replies with AI", help: "Off = every reply is read by our deterministic rules instead." },
  { key: "counter_enabled", label: "Counter once at the max", help: "When someone asks above their max, offer the max once. Off = a polite no straight away." },
  { key: "holding_note_enabled", label: "Send a holding note when something needs you", help: "A neutral note telling the creator you'll reply personally — it never agrees or refuses." },
  { key: "live_sending", label: "Send real emails", help: "The global brake. Off = every new upload runs as practice and no real email leaves." },
] as const;

const TIMERS = [
  { key: "reminder_after_min", label: "Nudge silent creators after", unit: "min" },
  { key: "no_response_after_min", label: "Mark as no reply after the nudge", unit: "min" },
  { key: "run_deadline_min", label: "Wrap every campaign up within", unit: "min" },
  { key: "sandbox_reminder_after_min", label: "Practice: nudge after", unit: "min" },
  { key: "sandbox_no_response_after_min", label: "Practice: no reply after", unit: "min" },
  { key: "sandbox_run_deadline_min", label: "Practice: wrap up within", unit: "min" },
  { key: "review_window_days", label: "Product-use window before posting", unit: "days" },
] as const;

const OTHER_LABELS: Record<string, string> = { digest_enabled: "Morning digest", brand_profile: "Brand profile", suppression: "Opt-out list" };
function settingLabel(key: string): string {
  return SWITCHES.find((s) => s.key === key)?.label ?? TIMERS.find((t) => t.key === key)?.label ?? OTHER_LABELS[key] ?? key.replace(/_/g, " ");
}
function plainValue(v: unknown): string {
  if (v === true) return "on";
  if (v === false) return "off";
  if (v === null || v === undefined) return "—";
  return typeof v === "object" ? "updated" : String(v);
}

function Locked() {
  return (
    <p className="mt-3 inline-flex items-center gap-1.5 text-xs text-ink-soft">
      <IconLock /> Locked on the public link
    </p>
  );
}

export default async function SettingsPage({ searchParams }: { searchParams: Promise<{ saved?: string; lifted?: string; locked?: string; unlock?: string }> }) {
  const sp = await searchParams;
  const admin = verifyAdminToken((await cookies()).get(ADMIN_COOKIE)?.value);
  const configured = adminConfigured();
  const db = await getDb();
  const s = await getSettings(db);
  const brand = (await db.select().from(brandProfile).where(eq(brandProfile.isActive, true)))[0];
  const lastDigest = await lastDigestAt(db).catch(() => null);
  const supp = await db.select().from(suppression).where(isNull(suppression.liftedAt)).orderBy(desc(suppression.createdAt));
  const lifted = (await db.select().from(suppression).orderBy(desc(suppression.createdAt)).limit(50)).filter((x) => x.liftedAt);
  const changes = await db.select().from(systemEvents).where(eq(systemEvents.kind, "settings_change")).orderBy(desc(systemEvents.createdAt)).limit(10);

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div>
        <h1 className="font-display text-3xl font-semibold">Settings</h1>
        <p className="mt-1 text-ink-soft">Changes apply to new campaigns; a campaign already running keeps the settings it started with.</p>
      </div>
      {sp.saved && <Banner tone="green">Saved.</Banner>}
      {sp.lifted && <Banner tone="green">Removed from the opt-out list (logged with your reason).</Banner>}

      {admin ? (
        <Banner tone="green">
          Unlocked on this browser for 12 hours.{" "}
          <form action="/api/admin/lock" method="post" className="inline">
            <button className="link">Lock again</button>
          </form>
        </Banner>
      ) : (
        <section className="card flex flex-wrap items-center justify-between gap-4 p-5">
          <div className="flex items-start gap-3">
            <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-cream text-lg text-ink-soft"><IconLock /></span>
            <div>
              <h2 className="font-semibold text-ink">Read-only — settings are locked on the public link.</h2>
              <p className="text-sm text-ink-soft">Anyone can see how it&apos;s set up. Changing it needs the admin password.</p>
              {sp.unlock === "wrong" && <p className="mt-1 text-sm text-coral">That password didn&apos;t match.</p>}
              {sp.unlock === "ratelimited" && <p className="mt-1 text-sm text-coral">Too many attempts — try again in an hour.</p>}
              {sp.locked && <p className="mt-1 text-sm text-honey">That change needs the admin password, so nothing was saved.</p>}
            </div>
          </div>
          {configured ? (
            <form action="/api/admin/unlock" method="post" className="flex flex-wrap gap-2" data-testid="unlock-form">
              <input className="input w-56" type="password" name="password" placeholder="Admin password" autoComplete="current-password" required aria-label="Admin password" />
              <button className="btn btn-primary">Unlock settings</button>
            </form>
          ) : (
            <p className="text-sm text-ink-soft">Unlocking is off — no admin password is set for this deployment.</p>
          )}
        </section>
      )}

      <Card title="Brand" subtitle="Your name, signature and colour on every email and screen. Another brand can re-skin the app here, no code needed.">
        {brand && (
          <form action="/api/settings" method="post">
            <fieldset disabled={!admin} className="grid gap-3 disabled:opacity-70 sm:grid-cols-2">
              <label>
                <span className="label">Brand name</span>
                <input className="input mt-1" name="brand_name" defaultValue={brand.name} />
              </label>
              <label>
                <span className="label">Sender name</span>
                <input className="input mt-1" name="sender_name" defaultValue={brand.senderName} />
              </label>
              <label>
                <span className="label">Primary colour</span>
                <span className="mt-1 flex items-center gap-2">
                  <span className="h-9 w-9 shrink-0 rounded-xl ring-1 ring-line" style={{ background: brand.primaryColor ?? "var(--leaf)" }} aria-hidden="true" />
                  <input className="input" name="primary_color" defaultValue={brand.primaryColor ?? ""} placeholder="#2F6B4F (leaf)" pattern="^#[0-9A-Fa-f]{6}$|^$" />
                </span>
                <span className="mt-1 block text-xs text-ink-soft">Must keep white text readable (WCAG AA) — we check.</span>
              </label>
              <label>
                <span className="label">Initials</span>
                <input className="input mt-1" name="initials" defaultValue={brand.initials ?? ""} maxLength={2} placeholder="e.g. GL" />
              </label>
              <label className="sm:col-span-2">
                <span className="label">Email signature</span>
                <textarea className="input mt-1 h-24" name="signature" defaultValue={brand.signature} />
              </label>
              <div>
                <button className="btn btn-primary">Save brand</button>
              </div>
            </fieldset>
            {!admin && <Locked />}
          </form>
        )}
      </Card>

      <Card title="Rules" subtitle="How we negotiate and chase. Code applies these exactly; AI only reads replies.">
        <form action="/api/settings" method="post">
          <input type="hidden" name="_form" value="switches" />
          <fieldset disabled={!admin} className="space-y-3 disabled:opacity-70">
            {SWITCHES.map((sw) => (
              <label key={sw.key} className="flex items-start gap-3 rounded-2xl bg-cream/60 p-3">
                <input type="checkbox" name={sw.key} defaultChecked={s[sw.key]} className="mt-1 h-4 w-4 accent-[var(--leaf)]" />
                <span>
                  <span className="font-semibold text-ink">{sw.label}</span>
                  <span className="block text-sm text-ink-soft">{sw.help}</span>
                </span>
              </label>
            ))}
            <button className="btn btn-primary">Save rules</button>
          </fieldset>
        </form>
        <form action="/api/settings" method="post" className="mt-6">
          <fieldset disabled={!admin} className="grid gap-3 disabled:opacity-70 sm:grid-cols-2">
            {TIMERS.map((t) => (
              <label key={t.key}>
                <span className="label">{t.label}</span>
                <span className="mt-1 flex items-center gap-2">
                  <input className="input" type="number" step={t.unit === "days" ? 1 : 0.5} min={TIMER_BOUNDS[t.key][0]} max={TIMER_BOUNDS[t.key][1]} name={t.key} defaultValue={s[t.key]} />
                  <span className="text-sm text-ink-soft">{t.unit}</span>
                </span>
              </label>
            ))}
            <div className="sm:col-span-2">
              <button className="btn btn-primary">Save timings</button>
              <p className="mt-1 text-xs text-ink-soft">Kept inside safe limits on our side (nudge and no-reply 1–60 min, wrap-up 10–115 min), so you always hear back within two hours.</p>
            </div>
          </fieldset>
          {!admin && <Locked />}
        </form>
      </Card>

      <Card title="Notifications" subtitle="A morning digest: yesterday's locks, who needs you, overdue posts and ₹ committed this week.">
        <form action="/api/settings" method="post">
          <input type="hidden" name="_form" value="notifications" />
          <fieldset disabled={!admin} className="disabled:opacity-70">
            <label className="flex items-start gap-3 rounded-2xl bg-cream/60 p-3">
              <input type="checkbox" name="digest_enabled" defaultChecked={s.digest_enabled} className="mt-1 h-4 w-4 accent-[var(--leaf)]" />
              <span>
                <span className="font-semibold text-ink">Email me a digest every morning at 9:00 AM IST</span>
                <span className="block text-sm text-ink-soft">Off by default. Goes to the manager addresses on your live campaigns from the last 60 days; practice campaigns aren&apos;t counted.</span>
                <span className="mt-1 block text-xs text-ink-soft" data-testid="digest-last">{lastDigest ? `Last digest: ${istWhen(lastDigest)}` : "No digest sent yet."}</span>
              </span>
            </label>
            <button className="btn btn-primary mt-3">Save</button>
          </fieldset>
          {!admin && <Locked />}
        </form>
      </Card>

      <Card title="Opt-out list" subtitle="Creators who asked not to be emailed. We never email them again, in any campaign.">
        {supp.length === 0 ? (
          <Empty>Nobody has opted out.</Empty>
        ) : (
          <ul className="divide-y divide-line">
            {supp.map((x) => (
              <li key={x.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                <div>
                  <div className="font-semibold text-ink">{x.email}</div>
                  <div className="text-xs text-ink-soft">
                    {x.reason} · since {istWhen(x.createdAt)}
                  </div>
                </div>
                <form action="/api/suppression" method="post">
                  <fieldset disabled={!admin} className="flex gap-2 disabled:opacity-70">
                    <input type="hidden" name="email" value={x.email} />
                    <input className="input w-56 py-1.5 text-xs" name="reason" placeholder="Why (e.g. they asked to be re-added)" required aria-label={`Reason to remove ${x.email}`} />
                    <button className="btn btn-secondary py-1.5 text-xs">Remove</button>
                  </fieldset>
                </form>
              </li>
            ))}
          </ul>
        )}
        {lifted.length > 0 && (
          <details className="mt-3 text-xs text-ink-soft">
            <summary className="cursor-pointer">Removed from the list</summary>
            <ul className="mt-1 space-y-0.5">
              {lifted.map((x) => (
                <li key={x.id}>
                  {x.email} — removed {istWhen(x.liftedAt!)}: “{x.liftedReason}”
                </li>
              ))}
            </ul>
          </details>
        )}
        {!admin && supp.length > 0 && <Locked />}
      </Card>

      <UnderTheHood admin={admin} />

      {changes.length > 0 && (
        <details className="card-flat p-5 text-xs text-ink-soft">
          <summary className="cursor-pointer font-semibold text-ink">Change log</summary>
          <ul className="mt-2 space-y-0.5">
            {changes.map((c) => {
              const d = c.detail as { key: string; old: unknown; new: unknown };
              return (
                <li key={c.id}>
                  {istWhen(c.createdAt)} — <b>{settingLabel(d.key)}</b>: {plainValue(d.old)} → {plainValue(d.new)}
                </li>
              );
            })}
          </ul>
        </details>
      )}
    </div>
  );
}
