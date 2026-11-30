"use client";

// V3 §6.3 Decide in one tap: Approve · Decline politely · I'll reply myself.
// Approve / Decline show the exact drafted reply (editable) before anything is sent.

import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { IconCheck, IconMail, IconX } from "./icons";

export function DecideButtons(p: { escalationId: string; inviteId: string; creatorName: string; creatorEmail: string; campaign: string; topic: string; practice: boolean; drawerHref?: string; variant?: "decide" | "blocked" }) {
  const blockedOnly = p.variant === "blocked";
  const [mode, setMode] = useState<null | "approved" | "declined">(null);
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const router = useRouter();
  const first = p.creatorName.split(" ")[0];

  async function open(d: "approved" | "declined") {
    setErr(null);
    setBusy(true);
    try {
      const r = await fetch(`/api/escalations/${p.escalationId}/draft?decision=${d}`);
      const j = (await r.json()) as { subject?: string; body?: string; error?: string };
      if (!r.ok) throw new Error(j.error ?? `HTTP ${r.status}`);
      setSubject(j.subject ?? "");
      setBody(j.body ?? "");
      setMode(d);
    } catch (e) {
      setErr(`Couldn't prepare the draft: ${(e as Error).message}`);
    } finally {
      setBusy(false);
    }
  }

  async function decide(decision: "approved" | "declined" | "self" | "dismissed") {
    setErr(null);
    setBusy(true);
    try {
      const r = await fetch(`/api/escalations/${p.escalationId}/decide`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ decision, body: decision === "self" ? undefined : body, note: note || undefined }) });
      const j = (await r.json()) as { error?: string; mailto?: string; delivery?: string };
      if (!r.ok) throw new Error(j.error ?? `HTTP ${r.status}`);
      if (decision === "self" && j.mailto) {
        setDone(`Marked as yours — your email app should open now.`);
        window.location.href = j.mailto;
      } else if (decision === "dismissed") setDone(`Dismissed — nothing was sent to ${first}.`);
      else setDone(decision === "approved" ? `Approved — reply sent to ${first}${j.delivery ? ` (${j.delivery})` : ""}.` : `Declined politely — reply sent to ${first}${j.delivery ? ` (${j.delivery})` : ""}.`);
      setMode(null);
      setTimeout(() => router.refresh(), 600);
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  if (done)
    return (
      <p className="mt-4 flex items-center gap-2 rounded-xl bg-leaf-soft px-3 py-2 text-sm font-semibold text-leaf" role="status" data-testid="decide-done">
        <IconCheck /> {done}
      </p>
    );

  return (
    <div className="mt-4">
      {!mode && (
        <div className="flex flex-wrap gap-2">
          {!blockedOnly && (
            <>
              <button className="btn btn-primary" onClick={() => open("approved")} disabled={busy} data-testid="decide-approve">
                <IconCheck /> Approve
              </button>
              <button className="btn btn-secondary" onClick={() => open("declined")} disabled={busy} data-testid="decide-decline">
                <IconX /> Decline politely
              </button>
            </>
          )}
          <button className={`btn ${blockedOnly ? "btn-primary" : "btn-ghost"}`} onClick={() => decide("self")} disabled={busy} data-testid="decide-self">
            <IconMail /> I&apos;ll reply myself
          </button>
          {blockedOnly && (
            <button className="btn btn-secondary" onClick={() => decide("dismissed")} disabled={busy} data-testid="decide-dismiss">
              <IconX /> Dismiss
            </button>
          )}
          {p.drawerHref && (
            <Link href={p.drawerHref} className="btn btn-ghost text-ink-soft">
              See the conversation
            </Link>
          )}
        </div>
      )}
      {mode && (
        <div className="anim-rise rounded-2xl border border-line bg-cream p-4" data-testid="decide-draft">
          <div className="text-xs text-ink-soft">
            To {first} &lt;{p.creatorEmail}&gt; · subject <b className="text-ink">{subject}</b>
          </div>
          <label className="mt-2 block">
            <span className="sr-only">Reply to {first}</span>
            <textarea className="input h-44 font-sans leading-relaxed" value={body} onChange={(e) => setBody(e.target.value)} data-testid="decide-body" />
          </label>
          <label className="mt-2 block">
            <span className="label">Private note (optional)</span>
            <input className="input mt-1" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Why you decided this — only you see it" />
          </label>
          <p className="mt-2 text-xs text-ink-soft">This is exactly what we&apos;ll send{p.practice ? " — practice campaign, so it's simulated" : ""}. A reply can&apos;t name a fee above {first}&apos;s max.</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <button className="btn btn-primary" onClick={() => decide(mode)} disabled={busy || body.trim().length < 5} data-testid="decide-send">
              {busy ? "Sending…" : mode === "approved" ? "Send approval" : "Send polite decline"}
            </button>
            <button className="btn btn-ghost" onClick={() => setMode(null)} disabled={busy}>
              Cancel
            </button>
          </div>
        </div>
      )}
      {err && <p className="mt-2 text-sm text-coral" role="alert">{err}</p>}
    </div>
  );
}
