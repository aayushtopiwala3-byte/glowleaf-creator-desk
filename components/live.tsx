"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";

/** Re-renders the server page every few seconds while the run is in progress. */
export function AutoRefresh({ active, everyMs = 4000 }: { active: boolean; everyMs?: number }) {
  const router = useRouter();
  useEffect(() => {
    if (!active) return;
    const t = setInterval(() => router.refresh(), everyMs);
    return () => clearInterval(t);
  }, [active, everyMs, router]);
  return active ? <span className="inline-flex items-center gap-1 text-xs text-stone-500"><span className="h-2 w-2 animate-pulse rounded-full bg-emerald-500" />live</span> : null;
}

function fmt(ms: number): string {
  if (ms <= 0) return "now";
  const s = Math.round(ms / 1000);
  if (s < 60) return `${s} s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m} min ${s % 60 ? `${s % 60} s` : ""}`.trim();
  return `${Math.floor(m / 60)} h ${m % 60} min`;
}

/** Countdown to `at`, using the run's clock (sandbox runs may be advanced by `offsetMs`). */
export function Countdown({ at, offsetMs = 0, prefix = "" }: { at: string; offsetMs?: number; prefix?: string }) {
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    setNow(Date.now());
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  if (now === null) return <span>{prefix}…</span>;
  return (
    <span>
      {prefix}
      {fmt(new Date(at).getTime() - (now + offsetMs))}
    </span>
  );
}
