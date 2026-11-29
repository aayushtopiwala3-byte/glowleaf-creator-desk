"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

export function DemoButton() {
  const [busy, setBusy] = useState(false);
  const [email, setEmail] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const router = useRouter();
  async function start(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    try {
      const res = await fetch("/api/demo", { method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json" }, body: JSON.stringify({ summaryEmail: email || null }) });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? `HTTP ${res.status}`);
      router.push(`/runs/${data.runId}`);
    } catch (e2) {
      setErr(String(e2));
      setBusy(false);
    }
  }
  return (
    <form onSubmit={start} action="/api/demo" method="post" className="space-y-2">
      <input className="input" type="email" name="summaryEmail" placeholder="Optional: email the summary to… (needs admin unlock)" value={email} onChange={(e) => setEmail(e.target.value)} />
      <button className="btn btn-secondary w-full justify-center" disabled={busy} data-testid="demo-start">
        {busy ? "Starting…" : "Run the demo campaign (sandbox)"}
      </button>
      {err && <div className="text-xs text-red-700">{err}</div>}
    </form>
  );
}
