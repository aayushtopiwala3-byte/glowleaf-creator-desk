// V3 §2.2 — the one quiet place for reviewers and the curious. Every route stays alive at its URL.

import Link from "next/link";
import { Card } from "./ui";

const LINKS = [
  { href: "/health", title: "System health", body: "Database, schedulers, email, AI and costs — every dependency's last success or failure." },
  { href: "/evals", title: "Self-test", body: "Runs the full golden suite and kill criteria live, on a throwaway database." },
  { href: "/api-docs", title: "API docs", body: "Every endpoint the app exposes, with curl examples." },
  { href: "/why", title: "How it decides", body: "The Nine Checks, the components map, and why code decides while AI only reads." },
  { href: "/sandbox", title: "Practice mode", body: "Play any creator yourself and fast-forward the clock. Nothing is emailed." },
  { href: "/outbox", title: "All emails (raw)", body: "Every email in and out, with delivery status and safety-check results." },
];

export function UnderTheHood() {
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
    </Card>
  );
}
