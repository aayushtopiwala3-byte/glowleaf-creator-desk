"use client";

// V3 §2.1 — four doors and one button. Desktop: header links. Mobile: bottom tab bar.

import Link from "next/link";
import { usePathname } from "next/navigation";
import { IconGrid, IconMail, IconPlus, IconSun, IconUsers } from "./icons";

const DOORS = [
  { href: "/", label: "Today", icon: IconSun, match: (p: string) => p === "/" },
  { href: "/campaigns", label: "Campaigns", icon: IconGrid, match: (p: string) => (p.startsWith("/campaigns") && p !== "/campaigns/new") || p.startsWith("/runs") },
  { href: "/creators", label: "Creators", icon: IconUsers, match: (p: string) => p.startsWith("/creators") },
  { href: "/messages", label: "Messages", icon: IconMail, match: (p: string) => p.startsWith("/messages") },
];

export function DesktopNav() {
  const p = usePathname() ?? "/";
  return (
    <nav aria-label="Main" className="hidden items-center gap-1 md:flex">
      {DOORS.map((d) => {
        const active = d.match(p);
        return (
          <Link key={d.href} href={d.href} aria-current={active ? "page" : undefined} className={`rounded-full px-3.5 py-1.5 text-sm font-medium transition-colors ${active ? "bg-leaf-soft text-leaf" : "text-ink-soft hover:bg-black/5 hover:text-ink"}`}>
            {d.label}
          </Link>
        );
      })}
    </nav>
  );
}

export function MobileTabBar() {
  const p = usePathname() ?? "/";
  const item = (d: (typeof DOORS)[number]) => {
    const active = d.match(p);
    const Icon = d.icon;
    return (
      <Link key={d.href} href={d.href} aria-current={active ? "page" : undefined} className={`flex flex-1 flex-col items-center gap-0.5 py-2 text-[11px] font-medium ${active ? "text-leaf" : "text-ink-soft"}`}>
        <Icon className="text-xl" />
        {d.label}
      </Link>
    );
  };
  return (
    <nav aria-label="Main (mobile)" className="frost fixed inset-x-0 bottom-0 z-40 flex items-stretch border-t border-line pb-[env(safe-area-inset-bottom)] md:hidden">
      {item(DOORS[0])}
      {item(DOORS[1])}
      <Link href="/campaigns/new" aria-label="New campaign" className="flex flex-1 items-center justify-center">
        <span className="grid h-11 w-11 place-items-center rounded-full bg-leaf text-xl text-white shadow-md">
          <IconPlus />
        </span>
      </Link>
      {item(DOORS[2])}
      {item(DOORS[3])}
    </nav>
  );
}
