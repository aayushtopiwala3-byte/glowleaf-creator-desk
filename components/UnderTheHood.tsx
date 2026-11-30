// V3 §2.2 / V4 §2 — the one quiet place for reviewers and the curious. Every route stays alive at its URL.

import Link from "next/link";
import { Card } from "./ui";
import { StartFresh } from "./StartFresh";

const LINKS = [
  { href: "/evals", title: "Automatic checks", body: "Runs every scripted scenario and the must-never-happen checks live, on a throwaway database." },
  { href: "/health", title: "System health", body: "Database, timers, email, AI and costs — when each last worked or failed." },
  { href: "/api-docs", title: "Developer API", body: "Every endpoint the app exposes, with examples." },
  { href: "/why", title: "How it decides", body: "Every rule, the nine safety checks, and why code decides while AI only reads." },
  { href: "/outbox", title: "All emails (raw log)", body: "Every email in and out, with delivery details." },
  { href: "/sandbox", title: "Practice tools", body: "Reply as any creator in a practice campaign and skip the clock ahead. Nothing is emailed." },
];

export function UnderTheHood({ admin = false }: { admin?: boolean }) {
  return (
    <Card id="under-the-hood" title="Under the hood" subtitle="For reviewers and the curious. None of this is needed to run a campaign.">
      <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {LINKS.map((l) => (
          <li key={l.href}>
            <Link href={l.href} className="block h-full rounded-2xl border border-line bg-cream/50 p-4 transition-colors hover:border-leaf/40 hover:bg-leaf-soft/40">
              <span className="block font-semibold text-ink">{l.title}</span>
              <span className="mt-1 block text-sm text-ink-soft">{l.body}</span>
            </Link>
          </li>
        ))}
      </ul>
      <div className="mt-5">
        <StartFresh admin={admin} />
      </div>
    </Card>
  );
}
