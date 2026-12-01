"use client";

// V4 §4 "Reply as this creator" — only in a practice campaign's creator drawer. Quick-pick chips or free
// text, sent through the same sandbox endpoint as before (the reply goes through the real pipeline).

import { useState } from "react";
import { useRouter } from "next/navigation";
import { quickReplies, READING_THEIR_REPLY, REPLY_AS } from "@/lib/copy";

const WAITING = ["received", "to_read", "queued_for_ai", "reading"];

export function PracticeReply({ runId, inviteId, firstName, standardFee, maxFee }: { runId: string; inviteId: string; firstName: string; standardFee: number; maxFee: number }) {
  const chips = quickReplies({ standardFee, maxFee });
  const [body, setBody] = useState("");
  const [extra, setExtra] = useState<{ subject?: string; headers?: Record<string, string> } | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const router = useRouter();
  async function send() {
    setBusy(true);
    setMsg(null);
    try {
      const r = await fetch(`/api/sandbox/runs/${runId}/replies`, { method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json" }, body: JSON.stringify({ inviteId, body, ...(extra ?? {}) }) });
      const j = (await r.json()) as { error?: string; result?: string; messageId?: string };
      if (!r.ok) throw new Error(j.error ?? `Something went wrong (${r.status}).`);
      setBody("");
      setExtra(null);
      if (r.status === 202 && j.messageId) {
        // V5 A8: the read didn't finish in time; it is queued and the next tick answers it.
        setMsg(READING_THEIR_REPLY);
        router.refresh();
        const until = Date.now() + 6 * 60000;
        while (Date.now() < until) {
          await new Promise((res) => setTimeout(res, 5000));
          const s = (await (await fetch(`/api/sandbox/runs/${runId}/replies?messageId=${encodeURIComponent(j.messageId)}`, { cache: "no-store" })).json().catch(() => ({}))) as { status?: string };
          if (s.status && !WAITING.includes(s.status)) break;
        }
      }
      setMsg(`Sent as ${firstName}. Watch what happens above.`);
      router.refresh();
    } catch (e) {
      setMsg((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="mt-4 rounded-[20px] bg-apricot-soft/60 p-4 ring-1 ring-apricot/30" aria-labelledby="practice-reply" data-testid="practice-reply">
      <h3 id="practice-reply" className="label">{REPLY_AS}</h3>
      <div className="mt-2 flex flex-wrap gap-1.5">
        {chips.map((c) => (
          <button
            key={c.label}
            type="button"
            className="rounded-full bg-paper px-2.5 py-1 text-xs font-semibold text-ink ring-1 ring-line hover:ring-leaf/40"
            onClick={() => {
              setBody(c.body);
              setExtra(c.label === "Out of office" ? { subject: "Automatic reply: out of office", headers: { "auto-submitted": "auto-replied" } } : null);
            }}
          >
            {c.label}
          </button>
        ))}
      </div>
      <label className="mt-2 block">
        <span className="sr-only">Reply text</span>
        <textarea className="input h-20" value={body} onChange={(e) => setBody(e.target.value)} placeholder={`Write ${firstName}'s reply in their own words…`} data-testid="practice-reply-body" />
      </label>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <button className="btn btn-primary py-1.5" disabled={busy || !body.trim()} onClick={send} data-testid="practice-reply-send">
          {busy ? READING_THEIR_REPLY : `Send as ${firstName}`}
        </button>
        <span className="text-xs text-ink-soft">Practice only — nothing is emailed.</span>
      </div>
      {msg && <p className="mt-2 text-xs text-ink-soft" role="status">{msg}</p>}
    </section>
  );
}
