"use client";

// V3 §6.7 Command palette: ⌘K / Ctrl-K (or the search button in the header) → jump to a campaign or a
// creator, start a new campaign, or try a practice campaign. Keyboard: ↑/↓ to move, Enter to go, Esc to close.

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { IconSearch } from "./icons";

interface Item {
  id: string;
  label: string;
  hint: string;
  group: "Actions" | "Go to" | "Campaigns" | "Creators";
  run: () => void | Promise<void>;
}

interface PaletteData {
  campaigns: { id: string; name: string; practice: boolean; when: string }[];
  creators: { email: string; name: string; practice: boolean }[];
}

export function CommandPalette() {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [active, setActive] = useState(0);
  const [data, setData] = useState<PaletteData | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const router = useRouter();

  const close = useCallback(() => {
    setOpen(false);
    setQ("");
    setActive(0);
    setBusy(null);
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen((o) => !o);
      }
    };
    const onOpen = () => setOpen(true);
    document.addEventListener("keydown", onKey);
    window.addEventListener("open-command-palette", onOpen);
    return () => {
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("open-command-palette", onOpen);
    };
  }, []);

  useEffect(() => {
    if (!open) return;
    input.current?.focus();
    fetch("/api/palette")
      .then((r) => (r.ok ? r.json() : null))
      .then((d: PaletteData | null) => d && setData(d))
      .catch(() => undefined);
  }, [open]);

  const go = useCallback(
    (href: string) => {
      close();
      router.push(href);
    },
    [close, router],
  );

  const items = useMemo<Item[]>(() => {
    const base: Item[] = [
      { id: "new", label: "New campaign", hint: "Upload a roster", group: "Actions", run: () => go("/campaigns/new") },
      {
        id: "demo",
        label: "Try a practice campaign",
        hint: "Nothing is emailed",
        group: "Actions",
        run: async () => {
          setBusy("demo");
          try {
            const res = await fetch("/api/demo", { method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json" }, body: "{}" });
            const d = (await res.json()) as { runId?: string };
            if (d.runId) go(`/campaigns/${d.runId}`);
            else setBusy(null);
          } catch {
            setBusy(null);
          }
        },
      },
      { id: "today", label: "Today", hint: "What needs you", group: "Go to", run: () => go("/") },
      { id: "campaigns", label: "Campaigns", hint: "All campaigns", group: "Go to", run: () => go("/campaigns") },
      { id: "creators", label: "Creators", hint: "Your creator memory", group: "Go to", run: () => go("/creators") },
      { id: "messages", label: "Messages", hint: "Every conversation", group: "Go to", run: () => go("/messages") },
      { id: "settings", label: "Settings", hint: "Brand, rules, notifications", group: "Go to", run: () => go("/settings") },
    ];
    const camps: Item[] = (data?.campaigns ?? []).map((c) => ({ id: `c:${c.id}`, label: c.name, hint: `${c.practice ? "Practice · " : ""}${c.when}`, group: "Campaigns", run: () => go(`/campaigns/${c.id}`) }));
    const people: Item[] = (data?.creators ?? []).map((c) => ({ id: `p:${c.email}`, label: c.name, hint: c.practice ? `${c.email} · practice` : c.email, group: "Creators", run: () => go(`/creators/${encodeURIComponent(c.email)}`) }));
    const needle = q.trim().toLowerCase();
    if (!needle) return [...base, ...camps.slice(0, 5)];
    return [...base, ...camps, ...people].filter((i) => `${i.label} ${i.hint}`.toLowerCase().includes(needle)).slice(0, 30);
  }, [data, q, go]);

  if (!open) return null;

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") {
      e.preventDefault();
      close();
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      setActive((a) => Math.min(a + 1, items.length - 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((a) => Math.max(a - 1, 0));
    } else if (e.key === "Enter") {
      e.preventDefault();
      void items[active]?.run();
    } else if (e.key === "Tab") {
      e.preventDefault(); // focus stays in the search box; arrows move the selection
    }
  };

  let lastGroup = "";
  return (
    <div className="fixed inset-0 z-[60] flex items-start justify-center px-4 pt-[12vh]" role="dialog" aria-modal="true" aria-label="Command palette" data-testid="command-palette">
      <button type="button" aria-label="Close command palette" tabIndex={-1} className="absolute inset-0 cursor-default bg-ink/25 backdrop-blur-[2px]" onClick={close} />
      <div className="anim-rise relative w-full max-w-lg overflow-hidden rounded-[20px] border border-line bg-paper shadow-2xl" onKeyDown={onKeyDown}>
        <div className="flex items-center gap-2 border-b border-line px-4">
          <IconSearch className="text-lg text-ink-soft" />
          <input
            ref={input}
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setActive(0);
            }}
            placeholder="Jump to a campaign or creator…"
            className="w-full bg-transparent py-3.5 text-[15px] text-ink outline-none placeholder:text-ink-soft"
            role="combobox"
            aria-expanded="true"
            aria-controls="palette-list"
            aria-activedescendant={items[active] ? `pal-${active}` : undefined}
            aria-label="Search campaigns, creators and actions"
            data-testid="palette-input"
          />
          <kbd className="rounded-md border border-line px-1.5 py-0.5 text-[11px] text-ink-soft">Esc</kbd>
        </div>
        <ul id="palette-list" role="listbox" aria-label="Results" className="max-h-[50vh] overflow-y-auto p-2">
          {items.length === 0 && <li className="px-3 py-6 text-center text-sm text-ink-soft">Nothing matches “{q}”.</li>}
          {items.map((it, idx) => {
            const header = it.group !== lastGroup ? it.group : null;
            lastGroup = it.group;
            return (
              <li key={it.id} role="presentation">
                {header && <div className="px-3 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-wide text-ink-soft">{header}</div>}
                <div
                  id={`pal-${idx}`}
                  role="option"
                  aria-selected={idx === active}
                  onMouseEnter={() => setActive(idx)}
                  onClick={() => void it.run()}
                  className={`flex cursor-pointer items-center justify-between gap-3 rounded-xl px-3 py-2.5 text-sm ${idx === active ? "bg-leaf-soft text-ink" : "text-ink"}`}
                  data-testid="palette-item"
                >
                  <span className="truncate font-medium">{busy === it.id ? "Setting up…" : it.label}</span>
                  <span className="shrink-0 truncate text-xs text-ink-soft">{it.hint}</span>
                </div>
              </li>
            );
          })}
        </ul>
      </div>
    </div>
  );
}

/** Header button that opens the palette (for people who don't use the keyboard shortcut). */
export function PaletteButton() {
  return (
    <button
      type="button"
      onClick={() => window.dispatchEvent(new Event("open-command-palette"))}
      className="grid h-10 w-10 place-items-center rounded-full text-xl text-ink-soft hover:bg-black/5 hover:text-ink"
      aria-label="Search"
      title="Search (⌘K / Ctrl-K)"
      data-testid="palette-open"
    >
      <IconSearch />
    </button>
  );
}
