"use client";

// Live campaign updates (V3 §4.3-7): poll every 8 s while the campaign is live (the GET also advances
// timers), diff each creator's status, show at most 3 toasts, refresh the server-rendered board, and play
// the one-time sparkle + "Campaign wrapped — summary sent" when the last creator is accounted for.

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { IconCheck, IconSparkle } from "../icons";
import { topicFromReason } from "@/lib/ui/copy";

interface ApiInv {
  inviteId: string;
  creatorName: string;
  state: string;
  status: string;
  agreedFee: number | null;
  reason: string | null;
}

const inr = (n: number | null) => (n === null ? "" : `₹${new Intl.NumberFormat("en-IN").format(n)}`);

function toastFor(prev: ApiInv | undefined, cur: ApiInv): string | null {
  if (!prev || (prev.state === cur.state && prev.status === cur.status)) return null;
  const first = cur.creatorName.split(" ")[0];
  switch (cur.status === "PENDING" ? cur.state : cur.status) {
    case "CONFIRMED":
      return `${first} just locked at ${inr(cur.agreedFee)}`;
    case "ESCALATED":
      return `${first} needs you: ${topicFromReason(cur.reason)}`;
    case "DECLINED":
      return `${first} passed`;
    case "NO_RESPONSE":
      return `${first} didn't reply`;
    case "COUNTERED":
      return `We offered ${first} your max`;
    case "CLARIFYING":
      return `We asked ${first} to clarify`;
    default:
      return null;
  }
}

export function LiveUpdates({ runId, active }: { runId: string; active: boolean }) {
  const router = useRouter();
  const [toasts, setToasts] = useState<{ id: number; text: string; big?: boolean }[]>([]);
  const [sparkle, setSparkle] = useState(false);
  const last = useRef<Map<string, ApiInv> | null>(null);
  const wasActive = useRef(active);
  const seq = useRef(0);

  useEffect(() => {
    if (!active) return;
    let stop = false;
    const push = (text: string, big = false) => {
      const id = ++seq.current;
      setToasts((t) => [...t, { id, text, big }].slice(-3));
      setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), big ? 7000 : 5000);
    };
    const poll = async () => {
      try {
        const r = await fetch(`/api/runs/${runId}`, { cache: "no-store" });
        if (!r.ok) return;
        const d = (await r.json()) as { status: string; invitations: ApiInv[] };
        const map = new Map(d.invitations.map((i) => [i.inviteId, i]));
        let changed = false;
        if (last.current) {
          for (const cur of d.invitations) {
            const t = toastFor(last.current.get(cur.inviteId), cur);
            if (t) {
              push(t);
              changed = true;
            }
          }
        }
        last.current = map;
        if (wasActive.current && d.status === "COMPLETE") {
          wasActive.current = false;
          setSparkle(true);
          push("Campaign wrapped — summary sent", true);
          setTimeout(() => setSparkle(false), 1600);
          changed = true;
        }
        if (changed) router.refresh();
      } catch {
        // next poll will try again
      }
    };
    void poll();
    const t = setInterval(() => !stop && void poll(), 8000);
    return () => {
      stop = true;
      clearInterval(t);
    };
  }, [active, runId, router]);

  return (
    <>
      <span className={`inline-flex items-center gap-1.5 text-xs ${active ? "text-leaf" : "text-ink-soft"}`}>
        {active && <span className="glow-pulse h-2 w-2 rounded-full bg-leaf" aria-hidden="true" />}
        {active ? "Live — updates every few seconds" : ""}
      </span>
      <div className="pointer-events-none fixed inset-x-3 top-3 z-[60] flex flex-col items-center gap-2 sm:inset-x-auto sm:right-4 sm:top-20 sm:items-end" aria-live="polite" role="status">
        {toasts.map((t) => (
          <div key={t.id} className={`anim-rise pointer-events-auto flex items-center gap-2 rounded-2xl px-4 py-2.5 text-sm font-semibold shadow-lg ${t.big ? "bg-leaf text-white" : "bg-paper text-ink ring-1 ring-line"}`} data-testid="toast">
            {t.big ? <IconSparkle /> : <IconCheck className="text-leaf" />}
            {t.text}
          </div>
        ))}
      </div>
      {sparkle && (
        <div className="pointer-events-none fixed inset-0 z-[55] grid place-items-center" aria-hidden="true">
          {Array.from({ length: 10 }).map((_, i) => (
            <span key={i} className="sparkle absolute text-2xl text-apricot" style={{ transform: `rotate(${i * 36}deg) translateY(-90px)`, animationDelay: `${i * 30}ms` }}>
              ✦
            </span>
          ))}
        </div>
      )}
    </>
  );
}
