"use client";

// V4 §4 Practice tools on a practice campaign's page: skip the clock ahead, check for replies now.
// Replying as a creator lives in that creator's drawer. Same endpoints as before (403 for live campaigns).

import { useState } from "react";
import { useRouter } from "next/navigation";
import { CHECK_NOW, PRACTICE_TOOLS, SKIP_AHEAD } from "@/lib/copy";

export function PracticeControls({ runId }: { runId: string; creators?: { inviteId: string; name: string }[] }) {
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const router = useRouter();
  const call = async (url: string, init: RequestInit, done: string) => {
    setBusy(true);
    setMsg(null);
    try {
      const r = await fetch(url, init);
      const j = (await r.json()) as { error?: string };
      if (!r.ok) throw new Error(j.error ?? `Something went wrong (${r.status}).`);
      setMsg(done);
      router.refresh();
    } catch (e) {
      setMsg((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className="flex flex-wrap items-center gap-3 rounded-[20px] bg-apricot-soft/60 px-4 py-3 ring-1 ring-apricot/30" aria-label={PRACTICE_TOOLS} data-testid="practice-controls">
      <span className="text-sm font-semibold text-ink">{PRACTICE_TOOLS}</span>
      <button className="btn btn-secondary py-1.5" disabled={busy} data-testid="practice-skip" onClick={() => call(`/api/sandbox/runs/${runId}/advance`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ minutes: 5 }) }, "Skipped ahead 5 minutes.")}>
        {SKIP_AHEAD}
      </button>
      <button className="btn btn-ghost py-1.5" disabled={busy} onClick={() => call(`/api/runs/${runId}`, { headers: { Accept: "application/json" } }, "Up to date.")}>
        {CHECK_NOW}
      </button>
      <span className="text-xs text-ink-soft">Open any creator to reply as them.</span>
      {msg && <span className="text-xs text-ink-soft" role="status">{msg}</span>}
    </section>
  );
}
