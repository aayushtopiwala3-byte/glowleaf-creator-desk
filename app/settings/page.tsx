import { desc, eq, isNull } from "drizzle-orm";
import { getDb } from "@/lib/db/client";
import { brandProfile, suppression, systemEvents } from "@/lib/db/schema";
import { getSettings } from "@/lib/settings";
import { formatIst } from "@/lib/format";
import { Banner, Card, Empty } from "@/components/ui";

export const dynamic = "force-dynamic";

const SWITCHES = [
  { key: "ai_enabled", label: "AI reply reading", help: "Off = every reply is read by the deterministic rules reader." },
  { key: "counter_enabled", label: "Counter-offer once at max", help: "The brief says the system “may” come back once with the maximum. Off = asks above max get a polite no straight away." },
  { key: "holding_note_enabled", label: "Holding note on escalation", help: "Sends the creator one neutral note that neither agrees nor refuses." },
  { key: "live_sending", label: "Live sending", help: "Global brake. Off = every new upload runs as sandbox and no real email leaves (timers unchanged)." },
] as const;

const TIMERS = [
  { key: "reminder_after_min", label: "Reminder after (min)" },
  { key: "no_response_after_min", label: "No response after reminder (min)" },
  { key: "run_deadline_min", label: "Run deadline (min after upload)" },
  { key: "sandbox_reminder_after_min", label: "Sandbox: reminder after (min)" },
  { key: "sandbox_no_response_after_min", label: "Sandbox: no response after (min)" },
  { key: "sandbox_run_deadline_min", label: "Sandbox: run deadline (min)" },
] as const;

export default async function SettingsPage({ searchParams }: { searchParams: Promise<{ saved?: string; lifted?: string }> }) {
  const sp = await searchParams;
  const db = await getDb();
  const s = await getSettings(db);
  const brand = (await db.select().from(brandProfile).where(eq(brandProfile.isActive, true)))[0];
  const supp = await db.select().from(suppression).where(isNull(suppression.liftedAt)).orderBy(desc(suppression.createdAt));
  const lifted = await db.select().from(suppression).orderBy(desc(suppression.createdAt)).limit(50);
  const changes = await db.select().from(systemEvents).where(eq(systemEvents.kind, "settings_change")).orderBy(desc(systemEvents.createdAt)).limit(15);
  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-semibold">Settings</h1>
        <p className="text-sm text-stone-600">Applied server-side and snapshotted on each run at upload, so changing them never alters a run already in progress. Every change is logged.</p>
      </div>
      {sp.saved && <Banner tone="green">Saved.</Banner>}
      {sp.lifted && <Banner tone="green">Suppression lifted and logged.</Banner>}
      <div className="grid gap-5 lg:grid-cols-2">
        <Card title="Switches">
          <form action="/api/settings" method="post" className="space-y-3">
            <input type="hidden" name="_form" value="switches" />
            {SWITCHES.map((sw) => (
              <label key={sw.key} className="flex items-start gap-3">
                <input type="checkbox" name={sw.key} defaultChecked={s[sw.key]} className="mt-1 h-4 w-4" />
                <span>
                  <span className="font-medium">{sw.label}</span>
                  <span className="block text-xs text-stone-600">{sw.help}</span>
                </span>
              </label>
            ))}
            <button className="btn btn-primary">Save switches</button>
          </form>
        </Card>
        <Card title="Timers">
          <form action="/api/settings" method="post" className="grid gap-2 sm:grid-cols-2">
            {TIMERS.map((t) => (
              <label key={t.key} className="block">
                <span className="label">{t.label}</span>
                <input className="input mt-1" type="number" step="0.5" min="0.5" name={t.key} defaultValue={s[t.key]} />
              </label>
            ))}
            <div className="sm:col-span-2">
              <button className="btn btn-primary">Save timers</button>
            </div>
          </form>
        </Card>
      </div>
      <Card title="Brand profile" subtitle="The tool is brand-agnostic: the brand name and signature come from here, never from code.">
        {brand && (
          <form action="/api/settings" method="post" className="grid gap-2 sm:grid-cols-3">
            <label>
              <span className="label">Brand name</span>
              <input className="input mt-1" name="brand_name" defaultValue={brand.name} />
            </label>
            <label>
              <span className="label">Sender name</span>
              <input className="input mt-1" name="sender_name" defaultValue={brand.senderName} />
            </label>
            <label className="sm:col-span-3">
              <span className="label">Signature</span>
              <textarea className="input mt-1 h-20" name="signature" defaultValue={brand.signature} />
            </label>
            <div>
              <button className="btn btn-primary">Save brand</button>
            </div>
          </form>
        )}
      </Card>
      <Card title="Suppression list" subtitle="Creators who asked not to be emailed. Global across campaigns (D7).">
        {supp.length === 0 ? (
          <Empty>Nobody has opted out yet.</Empty>
        ) : (
          <table className="data">
            <thead>
              <tr>
                <th>Email</th>
                <th>Reason</th>
                <th>Since</th>
                <th>Lift (requires a reason)</th>
              </tr>
            </thead>
            <tbody>
              {supp.map((x) => (
                <tr key={x.id}>
                  <td>{x.email}</td>
                  <td className="text-xs">{x.reason}</td>
                  <td className="whitespace-nowrap text-xs">{formatIst(x.createdAt)}</td>
                  <td>
                    <form action="/api/suppression" method="post" className="flex gap-1">
                      <input type="hidden" name="email" value={x.email} />
                      <input className="input py-1 text-xs" name="reason" placeholder="Why (e.g. creator asked to be re-added)" required />
                      <button className="btn btn-secondary py-1 text-xs">Lift</button>
                    </form>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {lifted.some((x) => x.liftedAt) && (
          <details className="mt-3 text-xs">
            <summary className="cursor-pointer text-stone-600">Lifted suppressions</summary>
            <ul className="mt-1 space-y-0.5">
              {lifted.filter((x) => x.liftedAt).map((x) => (
                <li key={x.id}>
                  {x.email} — lifted {formatIst(x.liftedAt)}: “{x.liftedReason}”
                </li>
              ))}
            </ul>
          </details>
        )}
      </Card>
      <Card title="Change log">
        {changes.length === 0 ? (
          <p className="text-sm text-stone-600">No changes yet.</p>
        ) : (
          <ul className="space-y-0.5 text-xs">
            {changes.map((c) => {
              const d = c.detail as { key: string; old: unknown; new: unknown };
              return (
                <li key={c.id}>
                  {formatIst(c.createdAt)} — <b>{d.key}</b>: {JSON.stringify(d.old)} → {JSON.stringify(d.new)}
                </li>
              );
            })}
          </ul>
        )}
      </Card>
    </div>
  );
}
