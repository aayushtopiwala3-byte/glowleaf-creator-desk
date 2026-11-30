"use client";

// V4 §2 "Did we read this right?" 👍 / 👎 — 👎 asks what they actually meant, in plain words.
// Posts to the same /api/feedback endpoint (stored values are unchanged: accept, counter, …).

import { useState } from "react";
import { INTENT_OPTIONS } from "@/lib/copy";

export function ReadingFeedback({ readingId, saved }: { readingId: string; saved: number }) {
  const [state, setState] = useState<"idle" | "wrong" | "done">(saved ? "done" : "idle");
  const send = async (correct: boolean, correctIntent?: string) => {
    try {
      await fetch("/api/feedback", { method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json" }, body: JSON.stringify({ readingId, correct: correct ? "yes" : "no", correctIntent }) });
    } finally {
      setState("done");
    }
  };
  if (state === "done") return <p className="mt-2 text-xs text-ink-soft">Thanks — noted.</p>;
  return (
    <div className="mt-2 flex flex-wrap items-center gap-1.5 text-xs" data-testid="reading-feedback">
      <span className="text-ink-soft">Did we read this right?</span>
      <button type="button" className="rounded-full bg-paper px-2 py-0.5 ring-1 ring-line hover:ring-leaf/40" aria-label="Yes, read correctly" onClick={() => send(true)}>
        👍
      </button>
      <button type="button" className="rounded-full bg-paper px-2 py-0.5 ring-1 ring-line hover:ring-coral/40" aria-label="No, read wrongly" onClick={() => setState("wrong")}>
        👎
      </button>
      {state === "wrong" && (
        <span className="flex flex-wrap gap-1">
          <span className="text-ink-soft">They actually…</span>
          {INTENT_OPTIONS.map((o) => (
            <button key={o.value} type="button" className="rounded-full bg-cream px-2 py-0.5 font-semibold text-ink ring-1 ring-line hover:ring-leaf/40" onClick={() => send(false, o.value)}>
              {o.label}
            </button>
          ))}
        </span>
      )}
    </div>
  );
}
