"use client";

// Practice-only controls (inside the campaign's Details): play a creator, move the clock forward.
// Uses the same sandbox endpoints as before (403 for live campaigns).

import { useState } from "react";
import { useRouter } from "next/navigation";

export function PracticeControls({ runId, creators }: { runId: string; creators: { inviteId: string; name: string }[] }) {
  const [inviteId, setInviteId] = useState(creators[0]?.inviteId ?? "");
  const [body, setBody] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const router = useRouter();
  const call = async (url: string, payload: unknown, done: string) => {
    setBusy(true);
    setMsg(null);
    try {
      const r = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });
      const j = (await r.json()) as { error?: string };
      if (!r.ok) throw new Error(j.error ?? `HTTP ${r.status}`);
      setMsg(done);
      router.refresh();
    } catch (e) {
      setMsg((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="space-y-3" data-testid="practice-controls">
      <div className="flex flex-wrap gap-2">
        <button className="btn btn-secondary" disabled={busy} onClick={() => call(`/api/sandbox/runs/${runId}/advance`, { minutes: 5 }, "Moved the clock forward 5 minutes.")}>
          Skip ahead 5 minutes
        </button>
      </div>
      <form
        className="grid gap-2 sm:grid-cols-[180px_1fr_auto]"
        onSubmit={(e) => {
          e.preventDefault();
          if (body.trim()) void call(`/api/sandbox/runs/${runId}/replies`, { inviteId, body }, "Reply delivered as the creator.");
        }}
      >
        <select className="input" value={inviteId} onChange={(e) => setInviteId(e.target.value)} aria-label="Creator to reply as">
          {creators.map((c) => (
            <option key={c.inviteId} value={c.inviteId}>
              {c.name} ({c.inviteId})
            </option>
          ))}
        </select>
        <input className="input" value={body} onChange={(e) => setBody(e.target.value)} placeholder="Reply as this creator, e.g. “Can we do ₹11k?”" aria-label="Reply text" />
        <button className="btn btn-primary" disabled={busy || !body.trim()}>
          Send as creator
        </button>
      </form>
      {msg && <p className="text-xs text-ink-soft" role="status">{msg}</p>}
    </div>
  );
}
