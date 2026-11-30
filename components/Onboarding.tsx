"use client";

// V4 §6 One-screen onboarding, shown the first time someone opens the app: three cards, dismissible,
// remembered in this browser (localStorage). Inline — it never covers the upload form.

import { useSyncExternalStore } from "react";
import { ONBOARDING } from "@/lib/copy";

const KEY = "creator-desk-onboarded";
const listeners = new Set<() => void>();
const subscribe = (fn: () => void) => {
  listeners.add(fn);
  return () => listeners.delete(fn);
};
const read = () => {
  try {
    return window.localStorage.getItem(KEY) ?? "";
  } catch {
    return "1"; // storage blocked: don't nag
  }
};

export function Onboarding() {
  const seen = useSyncExternalStore(subscribe, read, () => "1");
  if (seen) return null;
  const dismiss = () => {
    try {
      window.localStorage.setItem(KEY, "1");
    } catch {
      // ignore
    }
    listeners.forEach((l) => l());
  };
  return (
    <section className="card anim-rise p-5" aria-labelledby="onboarding-title" data-testid="onboarding">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <h2 id="onboarding-title" className="font-display text-xl font-semibold text-ink">How Creator Desk works</h2>
        <button type="button" className="btn btn-ghost py-1 text-sm" onClick={dismiss} data-testid="onboarding-dismiss">
          Got it
        </button>
      </div>
      <ol className="mt-3 grid gap-3 sm:grid-cols-3">
        {ONBOARDING.map((c, i) => (
          <li key={c.title} className="rounded-2xl bg-cream p-4">
            <span className="grid h-7 w-7 place-items-center rounded-full bg-leaf text-sm font-bold text-white">{i + 1}</span>
            <div className="mt-2 font-semibold text-ink">{c.title}</div>
            <p className="mt-1 text-sm text-ink-soft">{c.body}</p>
          </li>
        ))}
      </ol>
    </section>
  );
}
