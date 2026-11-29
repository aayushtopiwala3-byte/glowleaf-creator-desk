// App-wide banners, in founder language (V3 §8): calm, one line, with a way to the details.
// Server component; never throws (a broken database shows as a banner, not a crash).

import Link from "next/link";
import { getDb } from "@/lib/db/client";
import { getHealth } from "@/lib/health";
import { Banner } from "./ui";

export async function GlobalBanners() {
  let h;
  try {
    h = await getHealth(await getDb());
  } catch (e) {
    return (
      <div className="space-y-2">
        <Banner tone="red">
          We can&apos;t reach the database right now — nothing is lost, and campaigns pick up where they left off. <span className="text-xs opacity-80">({e instanceof Error ? e.message.slice(0, 80) : "error"})</span>
        </Banner>
      </div>
    );
  }
  const items: React.ReactNode[] = [];
  const hood = (
    <Link className="link" href="/settings#under-the-hood">
      Under the hood
    </Link>
  );
  if (!h.dbOk) items.push(<Banner key="db" tone="red">We can&apos;t reach the database right now. See {hood}.</Banner>);
  const emailProblem = h.envProblems.find((p) => /GMAIL|RESEND|EMAIL_FROM|INBOUND/.test(p));
  if (emailProblem) items.push(<Banner key="email" tone="amber">Email sending is paused — the email account isn&apos;t fully connected. See {hood}.</Banner>);
  const otherSetup = h.envProblems.filter((p) => p !== emailProblem && !/GEMINI|OPENROUTER/.test(p));
  if (otherSetup.length) items.push(<Banner key="env" tone="amber">Some setup needs attention. See {hood}.</Banner>);
  if (h.tickStale)
    items.push(
      <Banner key="tick" tone="red">
        Timers are running late — the scheduler hasn&apos;t checked in recently. They catch up whenever the app is open. See {hood}.
      </Banner>,
    );
  if (h.failedSends24h > 0)
    items.push(
      <Banner key="fail" tone="red">
        {h.failedSends24h === 1 ? "One email" : `${h.failedSends24h} emails`} couldn&apos;t be sent in the last day.{" "}
        <Link className="link" href="/messages?filter=failed">See Messages</Link>
      </Banner>,
    );
  if (h.blockedSends24h > 0)
    items.push(
      <Banner key="blk" tone="red">
        A safety check held back {h.blockedSends24h === 1 ? "one email" : `${h.blockedSends24h} emails`} — each one is waiting for you under Needs you.
      </Banner>,
    );
  if (h.queuedForAi > 0) items.push(<Banner key="aiq" tone="amber">{h.queuedForAi === 1 ? "A reply is" : `${h.queuedForAi} replies are`} waiting a few minutes to be read. Nothing is lost.</Banner>);
  if (h.ceilingHitRuns > 0) items.push(<Banner key="ceil" tone="amber">A campaign hit its AI spending cap; its replies are now read by our rules instead.</Banner>);
  if (h.emailsToday >= h.emailDailyLimit * 0.8)
    items.push(
      <Banner key="budget" tone={h.emailsToday >= h.emailDailyLimit ? "red" : "amber"}>
        You&apos;ve used {h.emailsToday} of today&apos;s {h.emailDailyLimit} emails.
      </Banner>,
    );
  if (!items.length) return null;
  return <div className="space-y-2" role="status" data-testid="global-banners">{items}</div>;
}
