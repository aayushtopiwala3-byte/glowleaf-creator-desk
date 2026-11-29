"use client";

// "Try a practice campaign" (same data-testid="demo-start" as before). Nothing is emailed.

import { useState } from "react";
import { useRouter } from "next/navigation";
import { IconSparkle } from "./icons";

export function DemoButton({ variant = "secondary" }: { variant?: "secondary" | "primary" }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const router = useRouter();
  async function start(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    try {
      const res = await fetch("/api/demo", { method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json" }, body: "{}" });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? `HTTP ${res.status}`);
      router.push(`/campaigns/${data.runId}`);
    } catch (e2) {
      setErr("Couldn't start the practice campaign — please try again.");
      console.error(e2);
      setBusy(false);
    }
  }
  return (
    <form onSubmit={start} action="/api/demo" method="post">
      <button className={`btn btn-${variant} w-full`} disabled={busy} data-testid="demo-start">
        <IconSparkle className="text-base" />
        {busy ? "Setting up…" : "Try a practice campaign"}
      </button>
      {err && <div className="mt-1 text-xs text-coral">{err}</div>}
    </form>
  );
}
