// V3 §5.5 / §6.1 Creators — everyone you've worked with, across campaigns.

import Link from "next/link";
import { getDb } from "@/lib/db/client";
import { creatorSummaries, replyTimeLabel } from "@/lib/ui/creators";
import { initialsOf, istWhen } from "@/lib/ui/copy";
import { Empty } from "@/components/ui";
import { IconSearch } from "@/components/icons";

export const dynamic = "force-dynamic";

export default async function Creators({ searchParams }: { searchParams: Promise<{ q?: string; practice?: string }> }) {
  const sp = await searchParams;
  const includePractice = sp.practice === "1";
  const q = (sp.q ?? "").trim().toLowerCase();
  const db = await getDb();
  let list = await creatorSummaries(db, { includePractice });
  if (q) list = list.filter((c) => `${c.name} ${c.email} ${c.niche} ${c.tags.join(" ")}`.toLowerCase().includes(q));
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-3xl font-semibold">Creators</h1>
          <p className="mt-1 text-ink-soft">Everyone you&apos;ve worked with — how often they say yes, what they usually settle at, and how fast they reply.</p>
        </div>
        <Link href={includePractice ? `/creators${q ? `?q=${encodeURIComponent(q)}` : ""}` : `/creators?practice=1${q ? `&q=${encodeURIComponent(q)}` : ""}`} className="text-sm text-ink-soft underline-offset-4 hover:text-ink hover:underline" aria-pressed={includePractice} data-testid="creators-practice-toggle">
          {includePractice ? "Hide practice creators" : "Show practice creators"}
        </Link>
      </div>
      <form method="get" className="relative max-w-md" role="search">
        <IconSearch className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-soft" />
        <input className="input pl-9" name="q" defaultValue={sp.q ?? ""} placeholder="Search by name, email, niche or tag" aria-label="Search creators" />
        {includePractice && <input type="hidden" name="practice" value="1" />}
      </form>
      {list.length === 0 ? (
        <Empty action={<Link className="btn btn-primary" href="/campaigns/new">Start a campaign</Link>}>
          {q ? "Nobody matches that search." : includePractice ? "No creators yet." : "No creators from live campaigns yet. Your creator memory builds up as you run campaigns (practice creators are hidden — use the toggle above)."}
        </Empty>
      ) : (
        <div className="card overflow-x-auto p-0">
          <table className="data" data-testid="creators-table">
            <thead>
              <tr>
                <th>Creator</th>
                <th>Campaigns</th>
                <th>Says yes</th>
                <th>Usually settles</th>
                <th>Typical reply</th>
                <th>Last campaign</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {list.map((c) => (
                <tr key={c.email} data-testid="creator-row">
                  <td>
                    <Link href={`/creators/${encodeURIComponent(c.email)}`} className="flex items-center gap-3">
                      <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-leaf-soft font-display text-sm font-semibold text-leaf">{initialsOf(c.name)}</span>
                      <span>
                        <span className="block font-semibold text-ink hover:text-leaf">{c.name}</span>
                        <span className="block text-xs text-ink-soft">{c.niche || c.email}</span>
                      </span>
                    </Link>
                  </td>
                  <td className="tabular">{c.campaigns}</td>
                  <td className="tabular">{c.acceptanceRate === null ? "—" : `${Math.round(c.acceptanceRate * 100)}%`}</td>
                  <td className="tabular text-sm">{c.avgVsStandardPct === null ? "—" : Math.abs(c.avgVsStandardPct) < 1 ? "at standard" : `${Math.round(Math.abs(c.avgVsStandardPct))}% ${c.avgVsStandardPct > 0 ? "above" : "below"} standard`}</td>
                  <td className="text-sm">{replyTimeLabel(c.typicalReplyMin)}</td>
                  <td className="text-sm">
                    {c.last ? (
                      <>
                        {c.last.campaign}
                        <span className="block text-xs text-ink-soft">{istWhen(c.last.inv.createdAt)}</span>
                      </>
                    ) : (
                      "—"
                    )}
                  </td>
                  <td>{c.optedOut ? <span className="rounded-full bg-pebble-bg px-2 py-0.5 text-xs font-semibold text-pebble">Opted out</span> : <span className="rounded-full bg-leaf-soft px-2 py-0.5 text-xs font-semibold text-leaf">Active</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
