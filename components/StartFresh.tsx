"use client";

// V4 §1.4 Admin-only "Start fresh (delete all campaigns)". Needs the admin unlock and typing DELETE.

import { useState } from "react";
import { useRouter } from "next/navigation";

export function StartFresh({ admin }: { admin: boolean }) {
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const router = useRouter();
  async function go() {
    setBusy(true);
    setMsg(null);
    try {
      const r = await fetch("/api/admin/wipe", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ confirm: typed }) });
      const j = (await r.json()) as { ok: boolean; error?: string; total?: number };
      if (!r.ok || !j.ok) throw new Error(j.error ?? `Something went wrong (${r.status}).`);
      setMsg(`Done — every campaign is gone. Your brand profile and settings were kept.`);
      setTyped("");
      router.refresh();
    } catch (e) {
      setMsg((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="rounded-2xl border border-coral/25 bg-coral-bg/40 p-4" data-testid="start-fresh">
      <div className="font-semibold text-ink">Start fresh (delete all campaigns)</div>
      <p className="mt-1 text-sm text-ink-soft">Deletes every campaign, conversation, creator note and opt-out. Keeps your brand profile and settings. This can&apos;t be undone.</p>
      <fieldset disabled={!admin || busy} className="mt-3 flex flex-wrap items-center gap-2 disabled:opacity-60">
        <label className="sr-only" htmlFor="start-fresh-confirm">Type DELETE to confirm</label>
        <input id="start-fresh-confirm" className="input w-44" value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="Type DELETE" autoComplete="off" />
        <button type="button" className="btn btn-secondary text-coral" disabled={typed.trim() !== "DELETE"} onClick={go}>
          {busy ? "Deleting…" : "Delete everything"}
        </button>
      </fieldset>
      {!admin && <p className="mt-2 text-xs text-ink-soft">Locked on the public link — unlock settings first.</p>}
      {msg && <p className="mt-2 text-sm text-ink" role="status">{msg}</p>}
    </div>
  );
}
