// App-wide banners: missing config, stale scheduler, AI trouble, email failures, daily budget.
// Server component; never throws (a broken DB shows as a banner, not a crash).

import Link from "next/link";
import { getDb } from "@/lib/db/client";
import { getHealth } from "@/lib/health";
import { Banner } from "./ui";
import { humanDuration } from "@/lib/format";

export async function GlobalBanners() {
  let h;
  try {
    h = await getHealth(await getDb());
  } catch (e) {
    return (
      <div className="space-y-2">
        <Banner tone="red">
          <b>Database unavailable:</b> {e instanceof Error ? e.message : String(e)}
        </Banner>
      </div>
    );
  }
  const items: React.ReactNode[] = [];
  if (!h.dbOk) items.push(<Banner key="db" tone="red"><b>Database error:</b> {h.dbError}</Banner>);
  if (h.envProblems.length)
    items.push(
      <Banner key="env" tone="amber">
        <b>Configuration:</b> {h.envProblems.join(" · ")}.{" "}
        <Link className="link" href="/health">Health</Link>
      </Banner>,
    );
  if (h.tickStale)
    items.push(
      <Banner key="tick" tone="red">
        <b>Scheduler stale:</b> {h.lastScheduledTick ? `last scheduled tick ${humanDuration(h.lastScheduledTick.getTime() - Date.now())}` : "no scheduled tick recorded yet"} (limit {6} min). Timers still advance whenever this app is opened.
      </Banner>,
    );
  if (h.failedSends24h > 0) items.push(<Banner key="fail" tone="red"><b>{h.failedSends24h} email send(s) failed</b> in the last 24 h. <Link className="link" href="/outbox?status=failed">Outbox</Link></Banner>);
  if (h.blockedSends24h > 0) items.push(<Banner key="blk" tone="red"><b>{h.blockedSends24h} email(s) blocked by the outbound guard</b> in the last 24 h (each escalated to the manager). <Link className="link" href="/outbox?status=blocked">Outbox</Link></Banner>);
  if (h.queuedForAi > 0) items.push(<Banner key="aiq" tone="amber"><b>{h.queuedForAi} repl{h.queuedForAi === 1 ? "y" : "ies"} queued for AI</b> — retried on each tick, then read by rules after 10 min. Never lost.</Banner>);
  if (h.ceilingHitRuns > 0) items.push(<Banner key="ceil" tone="red"><b>AI cost ceiling hit</b> on {h.ceilingHitRuns} run(s) — those runs now use the rules-only reader.</Banner>);
  if (h.emailsToday >= h.emailDailyLimit * 0.8) items.push(<Banner key="budget" tone={h.emailsToday >= h.emailDailyLimit ? "red" : "amber"}><b>Email budget:</b> {h.emailsToday} of {h.emailDailyLimit} sends used today.</Banner>);
  if (!items.length) return null;
  return <div className="space-y-2">{items}</div>;
}
