"use client";

// V3 §6.4 After the yes: Product sent → Posted (with link) → Paid, with the posting-deadline countdown,
// an "Overdue" state, and the skincare review-window nudge (computed by code).

import { useState } from "react";
import { useRouter } from "next/navigation";
import { IconCheck } from "../icons";

interface State {
  productSentAt: string | null;
  postedAt: string | null;
  postUrl: string | null;
  paidAt: string | null;
}

const day = (s: string) => new Date(`${s}T23:59:59+05:30`);
const fmt = (s: string | null) => (s ? new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short" }).format(new Date(s)) : "");

export function reviewNudge(productSentAt: string | null, postDeadline: string, windowDays: number): string | null {
  if (!productSentAt) return null;
  const days = (day(postDeadline).getTime() - new Date(productSentAt).getTime()) / 86400000;
  return days < windowDays ? `Posting is due ${Math.max(0, Math.floor(days))} days after the product was sent — creators may not have used it long enough (${windowDays} days) for an honest skincare review.` : null;
}

export function PostDealTracker({ invitationId, postDeadline, reviewWindowDays, initial }: { invitationId: string; postDeadline: string; reviewWindowDays: number; initial: State | null }) {
  const [s, setS] = useState<State>(initial ?? { productSentAt: null, postedAt: null, postUrl: null, paidAt: null });
  const [url, setUrl] = useState(initial?.postUrl ?? "");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const router = useRouter();
  const overdue = !s.postedAt && Date.now() > day(postDeadline).getTime();
  const daysLeft = Math.ceil((day(postDeadline).getTime() - Date.now()) / 86400000);
  const nudge = reviewNudge(s.productSentAt, postDeadline, reviewWindowDays);

  async function set(field: "productSent" | "posted" | "paid", on: boolean) {
    setBusy(true);
    setErr(null);
    try {
      const r = await fetch("/api/post-deal", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ invitationId, field, on, postUrl: field === "posted" ? url || null : undefined }) });
      const j = (await r.json()) as State & { error?: string };
      if (!r.ok) throw new Error(j.error ?? `HTTP ${r.status}`);
      setS({ productSentAt: j.productSentAt, postedAt: j.postedAt, postUrl: j.postUrl, paidAt: j.paidAt });
      router.refresh();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const steps: { key: "productSent" | "posted" | "paid"; label: string; at: string | null }[] = [
    { key: "productSent", label: "Product sent", at: s.productSentAt },
    { key: "posted", label: "Posted", at: s.postedAt },
    { key: "paid", label: "Paid", at: s.paidAt },
  ];
  return (
    <div className={`rounded-[20px] p-4 ring-1 ${overdue ? "bg-coral-bg/60 ring-coral/30" : "bg-paper ring-line"}`} data-testid="post-deal">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="label">After the yes</h3>
        <span className={`text-xs font-semibold ${overdue ? "text-coral" : "text-ink-soft"}`}>{s.postedAt ? "Posted" : overdue ? "Overdue — posting deadline passed" : `Posting due in ${daysLeft} day${daysLeft === 1 ? "" : "s"}`}</span>
      </div>
      <ol className="mt-3 space-y-2">
        {steps.map((st) => (
          <li key={st.key} className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              disabled={busy}
              onClick={() => set(st.key, !st.at)}
              aria-pressed={!!st.at}
              className={`grid h-7 w-7 place-items-center rounded-full border text-sm ${st.at ? "border-leaf bg-leaf text-white" : "border-line bg-paper text-transparent hover:border-leaf"}`}
              aria-label={`${st.label}${st.at ? " (done — click to undo)" : ""}`}
              data-testid={`post-deal-${st.key}`}
            >
              <IconCheck />
            </button>
            <span className={`text-sm ${st.at ? "font-semibold text-ink" : "text-ink-soft"}`}>
              {st.label}
              {st.at && <span className="ml-2 text-xs font-normal text-ink-soft">{fmt(st.at)}</span>}
            </span>
            {st.key === "posted" && !st.at && <input className="input max-w-[220px] py-1.5 text-xs" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="Paste the post link (optional)" aria-label="Post link" />}
            {st.key === "posted" && st.at && s.postUrl && (
              <a className="link text-xs" href={s.postUrl} target="_blank" rel="noreferrer">
                View post
              </a>
            )}
          </li>
        ))}
      </ol>
      {nudge && <p className="mt-3 rounded-xl bg-apricot-soft px-3 py-2 text-xs text-ink">{nudge}</p>}
      {err && <p className="mt-2 text-xs text-coral" role="alert">{err}</p>}
    </div>
  );
}
