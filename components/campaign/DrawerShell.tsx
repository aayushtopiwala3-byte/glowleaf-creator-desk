"use client";

// Creator drawer shell: slides in from the right (full screen on phones), traps focus, closes on Esc.

import { useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { IconX } from "../icons";

export function DrawerShell({ closeHref, title, children }: { closeHref: string; title: string; children: React.ReactNode }) {
  const router = useRouter();
  const panel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    const focusables = () => Array.from(panel.current?.querySelectorAll<HTMLElement>('a[href], button:not([disabled]), textarea, input, select, summary, [tabindex]:not([tabindex="-1"])') ?? []);
    focusables()[0]?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        router.push(closeHref, { scroll: false });
      }
      if (e.key === "Tab") {
        const f = focusables();
        if (!f.length) return;
        const first = f[0];
        const last = f[f.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    document.addEventListener("keydown", onKey);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = overflow;
      prev?.focus?.();
    };
  }, [closeHref, router]);
  return (
    <div className="fixed inset-0 z-50" role="dialog" aria-modal="true" aria-label={title} data-testid="creator-drawer">
      <Link href={closeHref} scroll={false} aria-label="Close" tabIndex={-1} className="absolute inset-0 bg-ink/25 backdrop-blur-[2px]" />
      <div ref={panel} className="anim-drawer absolute inset-y-0 right-0 flex w-full flex-col overflow-y-auto bg-cream shadow-2xl sm:max-w-xl sm:rounded-l-[24px]">
        <div className="sticky top-0 z-10 flex justify-end bg-cream/90 px-4 pt-3 backdrop-blur">
          <Link href={closeHref} scroll={false} className="grid h-10 w-10 place-items-center rounded-full text-xl text-ink-soft hover:bg-black/5 hover:text-ink" aria-label="Close" data-testid="drawer-close">
            <IconX />
          </Link>
        </div>
        <div className="px-5 pb-10 sm:px-7">{children}</div>
      </div>
    </div>
  );
}
