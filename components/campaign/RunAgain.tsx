"use client";

// V3 §6.6 Run it again — on a wrapped live campaign. Untick creators, pick a new posting deadline, and
// it goes through the same validation and send path as an upload (POST /api/runs/{id}/rerun).

import { useState } from "react";
import { useRouter } from "next/navigation";
import { IssueList, type IssueView } from "../IssueList";

export interface RerunCreator {
  inviteId: string;
  name: string;
  outcome: string;
  optedOut: boolean;
}

export function RunAgain({ runId, creators, defaultDeadline, minDeadline }: { runId: string; creators: RerunCreator[]; defaultDeadline: string; minDeadline: string }) {
  const [keep, setKeep] = useState<Set<string>>(() => new Set(creators.filter((c) => !c.optedOut).map((c) => c.inviteId)));
  const [deadline, setDeadline] = useState(defaultDeadline);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [issues, setIssues] = useState<IssueView[]>([]);
  const router = useRouter();

  async function send(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setIssues([]);
    try {
      const res = await fetch(`/api/runs/${runId}/rerun`, { method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json" }, body: JSON.stringify({ keep: [...keep], postDeadline: deadline }) });
      const data = (await res.json()) as { runId?: string; accepted?: boolean; error?: string; message?: string; errors?: IssueView[] };
      if (res.status === 201 && data.runId) {
        router.push(`/campaigns/${data.runId}?uploaded=1`);
        return;
      }
      setError(data.error ?? data.message ?? "Something went wrong — nothing was sent.");
      setIssues(data.errors ?? []);
    } catch {
      setError("We couldn't reach the server. Nothing was sent — try again.");
    }
    setBusy(false);
  }

  const n = keep.size;
  return (
    <form onSubmit={send} className="space-y-4" data-testid="run-again">
      <ul className="grid gap-2 sm:grid-cols-2">
        {creators.map((c) => (
          <li key={c.inviteId}>
            <label className={`flex items-center gap-3 rounded-2xl border px-3 py-2.5 text-sm ${keep.has(c.inviteId) ? "border-leaf/30 bg-leaf-soft/50" : "border-line bg-paper"}`}>
              <input
                type="checkbox"
                className="h-4 w-4 accent-[var(--leaf)]"
                checked={keep.has(c.inviteId)}
                onChange={(e) => {
                  const next = new Set(keep);
                  if (e.target.checked) next.add(c.inviteId);
                  else next.delete(c.inviteId);
                  setKeep(next);
                }}
              />
              <span className="min-w-0 flex-1">
                <span className="block truncate font-semibold text-ink">{c.name}</span>
                <span className="block truncate text-xs text-ink-soft">
                  {c.inviteId} · last time: {c.outcome}
                  {c.optedOut ? " — asked not to be emailed, so we won't" : ""}
                </span>
              </span>
            </label>
          </li>
        ))}
      </ul>
      <div className="flex flex-wrap items-end gap-3">
        <label className="block">
          <span className="label">New posting deadline</span>
          <input type="date" className="input mt-1 w-48" value={deadline} min={minDeadline} required onChange={(e) => setDeadline(e.target.value)} />
        </label>
        <button className="btn btn-primary" disabled={busy || n === 0} data-testid="run-again-send">
          {busy ? "Checking and sending…" : n === 0 ? "Tick at least one creator" : `Send ${n} invite${n === 1 ? "" : "s"}`}
        </button>
      </div>
      <p className="text-xs text-ink-soft">Same fees and deliverables as before. It goes through the same checks as an upload — if anything is wrong, nothing is sent.</p>
      {error && (
        <div className="rounded-2xl border border-coral/25 bg-coral-bg p-4" role="alert">
          <div className="font-semibold text-coral">{error}</div>
          {issues.length > 0 && (
            <div className="mt-3">
              <IssueList issues={issues} />
            </div>
          )}
        </div>
      )}
    </form>
  );
}
