"use client";

import { useState } from "react";

export function CreatorNotesForm({ email, notes, tags }: { email: string; notes: string; tags: string[] }) {
  const [text, setText] = useState(notes);
  const [tagText, setTagText] = useState(tags.join(", "));
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    try {
      const r = await fetch("/api/creators/notes", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email, notes: text, tags: tagText.split(",").map((t) => t.trim()).filter(Boolean) }) });
      const j = (await r.json()) as { error?: string };
      if (!r.ok) throw new Error(j.error ?? `HTTP ${r.status}`);
      setMsg("Saved.");
    } catch (err) {
      setMsg((err as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <form onSubmit={save} className="space-y-3" data-testid="creator-notes">
      <label className="block">
        <span className="label">Notes</span>
        <textarea className="input mt-1 h-32" value={text} onChange={(e) => setText(e.target.value)} placeholder="e.g. great skin-texture close-ups; slow to reply on weekends" />
      </label>
      <label className="block">
        <span className="label">Tags (comma separated)</span>
        <input className="input mt-1" value={tagText} onChange={(e) => setTagText(e.target.value)} placeholder="e.g. acne-safe, Mumbai, video-first" />
      </label>
      <div className="flex items-center gap-3">
        <button className="btn btn-primary" disabled={busy}>{busy ? "Saving…" : "Save notes"}</button>
        {msg && <span className="text-xs text-ink-soft" role="status">{msg}</span>}
      </div>
    </form>
  );
}
