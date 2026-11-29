// V3 §5.3 Campaigns — every campaign as a card. Search by name or creator; filter; sort.

import Link from "next/link";
import { getDb } from "@/lib/db/client";
import { maybeTick } from "@/lib/jobs/tick";
import { campaignSummaries } from "@/lib/ui/data";
import { CampaignCard } from "@/components/CampaignCard";
import { Empty } from "@/components/ui";
import { IconPlus, IconSearch } from "@/components/icons";

export const dynamic = "force-dynamic";

const FILTERS = [
  { key: "all", label: "All" },
  { key: "live", label: "Live" },
  { key: "wrapped", label: "Wrapped" },
  { key: "rejected", label: "Rejected" },
  { key: "practice", label: "Practice" },
] as const;

export default async function Campaigns({ searchParams }: { searchParams: Promise<{ q?: string; f?: string; sort?: string }> }) {
  const sp = await searchParams;
  const f = FILTERS.some((x) => x.key === sp.f) ? sp.f! : "all";
  const sort = ["newest", "money", "needs"].includes(sp.sort ?? "") ? sp.sort! : "newest";
  const q = (sp.q ?? "").trim().toLowerCase();
  const db = await getDb();
  await maybeTick(db);
  let list = await campaignSummaries(db, { includePractice: f === "practice" || f === "all", limit: 200 });
  if (f === "all") list = list.filter((c) => !c.practice);
  if (f === "live") list = list.filter((c) => c.run.status === "ACTIVE");
  if (f === "wrapped") list = list.filter((c) => c.run.status === "COMPLETE");
  if (f === "rejected") list = list.filter((c) => c.run.status === "REJECTED");
  if (f === "practice") list = list.filter((c) => c.practice);
  if (q) list = list.filter((c) => c.name.toLowerCase().includes(q) || c.creatorNames.some((n) => n.toLowerCase().includes(q)));
  if (sort === "money") list.sort((a, b) => b.money.committed - a.money.committed);
  if (sort === "needs") list.sort((a, b) => b.needsYou - a.needsYou);
  const href = (p: Record<string, string>) => `/campaigns?${new URLSearchParams({ ...(q ? { q } : {}), f, sort, ...p }).toString()}`;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-3xl font-semibold">Campaigns</h1>
          <p className="mt-1 text-ink-soft">Every roster you&apos;ve uploaded, newest first.</p>
        </div>
        <Link href="/campaigns/new" className="btn btn-primary">
          <IconPlus /> New campaign
        </Link>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <form method="get" className="relative min-w-[220px] flex-1" role="search">
          <IconSearch className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-soft" />
          <input className="input pl-9" name="q" defaultValue={sp.q ?? ""} placeholder="Search a campaign or creator" aria-label="Search campaigns or creators" />
          <input type="hidden" name="f" value={f} />
          <input type="hidden" name="sort" value={sort} />
        </form>
        <nav aria-label="Filter campaigns" className="flex flex-wrap gap-1">
          {FILTERS.map((x) => (
            <Link key={x.key} href={href({ f: x.key })} aria-current={f === x.key ? "page" : undefined} className={`rounded-full px-3 py-1.5 text-sm font-medium ${f === x.key ? "bg-ink text-white" : "bg-paper text-ink-soft ring-1 ring-line hover:text-ink"}`}>
              {x.label}
            </Link>
          ))}
        </nav>
        <nav aria-label="Sort campaigns" className="flex gap-1 text-sm text-ink-soft">
          Sort:
          {[
            ["newest", "Newest"],
            ["money", "Most money"],
            ["needs", "Most needing you"],
          ].map(([k, l]) => (
            <Link key={k} href={href({ sort: k })} aria-current={sort === k ? "true" : undefined} className={sort === k ? "font-semibold text-ink underline underline-offset-4" : "hover:text-ink"}>
              {l}
            </Link>
          ))}
        </nav>
      </div>
      {list.length === 0 ? (
        <Empty action={<Link href="/campaigns/new" className="btn btn-primary">Start a campaign</Link>}>{q || f !== "all" ? "No campaigns match — try another search or filter." : "No campaigns yet. Upload your first roster and we'll take it from there."}</Empty>
      ) : (
        <section aria-labelledby="campaign-list-title">
        <h2 id="campaign-list-title" className="sr-only">Campaign list</h2>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {list.map((c) => (
            <CampaignCard key={c.run.id} c={c} />
          ))}
        </div>
        </section>
      )}
    </div>
  );
}
