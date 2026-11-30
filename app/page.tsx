// V3 §5.1 Today — "What needs you". At most five blocks: greeting, needs you, live campaigns,
// start a campaign (keeps every upload data-testid), recently wrapped.

import Link from "next/link";
import { getDb } from "@/lib/db/client";
import { maybeTick } from "@/lib/jobs/tick";
import { campaignSummaries, needsYou, type CampaignSummary, type NeedsYouItem } from "@/lib/ui/data";
import { greeting, istWhen, plural } from "@/lib/ui/copy";
import { formatInr } from "@/lib/format";
import { UploadCard } from "@/components/UploadCard";
import { DemoButton } from "@/components/DemoButton";
import { CampaignCard } from "@/components/CampaignCard";
import { DecisionCard } from "@/components/DecisionCard";
import { Empty } from "@/components/ui";
import { DewdropArt } from "@/components/icons";
import { Onboarding } from "@/components/Onboarding";

export const dynamic = "force-dynamic";

async function load(includePractice: boolean): Promise<{ all: CampaignSummary[]; needs: NeedsYouItem[]; error: string | null }> {
  try {
    const db = await getDb();
    await maybeTick(db);
    const [all, needs] = await Promise.all([campaignSummaries(db, { includePractice, limit: 60 }), needsYou(db, { includePractice })]);
    return { all, needs, error: null };
  } catch (e) {
    return { all: [], needs: [], error: e instanceof Error ? e.message : String(e) };
  }
}

function StartCard({ hero }: { hero: boolean }) {
  return (
    <section className={`card p-5 sm:p-7 ${hero ? "" : ""}`} aria-labelledby="start-title">
      <div className="grid gap-6 lg:grid-cols-[1fr_260px]">
        <div>
          <h2 id="start-title" className={`font-display font-semibold text-ink ${hero ? "text-3xl" : "text-xl"}`}>
            {hero ? "Lock your next creator campaign in an afternoon" : "Start a campaign"}
          </h2>
          <p className="mt-1 text-sm text-ink-soft">Upload the roster once. We email every creator, negotiate inside your approved fees, and come back once.</p>
          {hero && (
            <ol className="mt-4 grid gap-2 text-sm sm:grid-cols-3">
              {["Fill the template", "Upload it here", "We email every creator and come back once"].map((s, i) => (
                <li key={s} className="flex items-center gap-2 rounded-2xl bg-cream px-3 py-2">
                  <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-leaf text-xs font-bold text-white">{i + 1}</span>
                  {s}
                </li>
              ))}
            </ol>
          )}
          <div className="mt-5">
            <UploadCard />
          </div>
        </div>
        <aside className="flex flex-col gap-3 rounded-[20px] bg-cream p-4">
          <DewdropArt className="h-16 w-24" />
          <a className="btn btn-secondary w-full" href="/Glowleaf_Input_Template.xlsx" download data-testid="template-download">
            Download the template
          </a>
          <p className="text-xs text-ink-soft">The official format: a Creators sheet and an Invitations sheet.</p>
          <DemoButton />
          <p className="text-xs text-ink-soft">Eight pretend creators reply on their own in about three minutes. Nothing is emailed.</p>
        </aside>
      </div>
    </section>
  );
}

export default async function Today({ searchParams }: { searchParams: Promise<{ practice?: string }> }) {
  const sp = await searchParams;
  const includePractice = sp.practice === "1";
  const { all, needs, error } = await load(includePractice);
  const live = all.filter((c) => c.run.status === "ACTIVE");
  const wrapped = all.filter((c) => c.run.status === "COMPLETE").slice(0, 3);
  const hero = all.filter((c) => c.run.status !== "REJECTED").length === 0;
  const greet = `${greeting()} — ${needs.length ? plural(needs.length, "creator needs you", "creators need you") : "nothing needs you"}, ${plural(live.length, "campaign live", "campaigns live")}.`;

  return (
    <div className="space-y-8">
      <Onboarding />
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-sm font-medium text-ink-soft">Today</p>
          <h1 className="font-display text-3xl font-semibold text-ink sm:text-4xl" data-testid="greeting">
            {greet}
          </h1>
        </div>
        <Link href={includePractice ? "/" : "/?practice=1"} className="text-sm text-ink-soft underline-offset-4 hover:text-ink hover:underline">
          {includePractice ? "Hide practice campaigns" : "Show practice campaigns"}
        </Link>
      </div>
      {error && <Empty>We couldn&apos;t load your campaigns just now: {error}</Empty>}

      <section aria-labelledby="needs-title">
        <h2 id="needs-title" className="mb-3 font-display text-xl font-semibold">Needs you</h2>
        {needs.length === 0 ? (
          <Empty>Nothing needs you. We&apos;ll email you if that changes.</Empty>
        ) : (
          <>
            <div className="grid gap-4 lg:grid-cols-2">
              {needs.slice(0, 6).map((n) => (
                <DecisionCard key={n.escalation.id} item={n} />
              ))}
            </div>
            {needs.length > 6 && (
              <Link href="/messages?filter=needs" className="mt-3 inline-block text-sm font-semibold text-leaf hover:underline">
                See all {needs.length} decisions waiting for you
              </Link>
            )}
          </>
        )}
      </section>

      {live.length > 0 && (
        <section aria-labelledby="live-title">
          <h2 id="live-title" className="mb-3 font-display text-xl font-semibold">Live campaigns</h2>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {live.map((c) => (
              <CampaignCard key={c.run.id} c={c} />
            ))}
          </div>
        </section>
      )}

      <StartCard hero={hero} />

      {wrapped.length > 0 && (
        <section aria-labelledby="wrapped-title">
          <div className="mb-3 flex items-end justify-between">
            <h2 id="wrapped-title" className="font-display text-xl font-semibold">Recently wrapped</h2>
            <Link href="/campaigns" className="text-sm font-semibold text-leaf hover:underline">
              See all campaigns
            </Link>
          </div>
          <ul className="card divide-y divide-line p-0">
            {wrapped.map((c) => (
              <li key={c.run.id}>
                <Link href={`/campaigns/${c.run.id}`} className="flex flex-wrap items-center justify-between gap-2 px-5 py-4 hover:bg-cream/60">
                  <span>
                    <span className="font-semibold text-ink">{c.name}</span>
                    <span className="ml-2 text-xs text-ink-soft">{istWhen(c.run.uploadedAt)} · {plural(c.counts.total, "creator")}</span>
                  </span>
                  <span className="tabular text-sm text-ink-soft">
                    {c.counts.CONFIRMED} locked · {formatInr(c.money.committed)}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
