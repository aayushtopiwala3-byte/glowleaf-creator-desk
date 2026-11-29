"use client";

// V3 §6.2 optional campaign budget (stored on the run; not part of the template).

import { useState } from "react";
import { useRouter } from "next/navigation";

export function BudgetForm({ runId, budget }: { runId: string; budget: number | null }) {
  const [value, setValue] = useState(budget !== null ? String(budget) : "");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const router = useRouter();
  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    const n = value.trim() === "" ? null : Number(value.replace(/[₹,\s]/g, ""));
    try {
      const r = await fetch(`/api/runs/${runId}/budget`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ budget: n }) });
      const j = (await r.json()) as { error?: string };
      if (!r.ok) throw new Error(j.error ?? `HTTP ${r.status}`);
      setMsg(n === null ? "Budget cleared." : "Budget saved.");
      router.refresh();
    } catch (err) {
      setMsg((err as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <form onSubmit={save} className="flex flex-wrap items-end gap-2" data-testid="budget-form">
      <label className="block">
        <span className="label">Campaign budget (optional)</span>
        <span className="mt-1 flex items-center rounded-xl border border-line bg-paper pl-3">
          <span className="text-ink-soft">₹</span>
          <input className="w-36 bg-transparent px-2 py-2 text-sm outline-none" inputMode="numeric" value={value} onChange={(e) => setValue(e.target.value)} placeholder="e.g. 1,50,000" aria-label="Campaign budget in rupees" />
        </span>
      </label>
      <button className="btn btn-secondary" disabled={busy}>
        {busy ? "Saving…" : "Save"}
      </button>
      {msg && <span className="text-xs text-ink-soft" role="status">{msg}</span>}
    </form>
  );
}
