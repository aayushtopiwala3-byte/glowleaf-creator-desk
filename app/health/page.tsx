import { commitSha } from "@/lib/env";
import { safeModelId } from "@/lib/ai/model";
import { desc, eq, sql } from "drizzle-orm";
import { getDb } from "@/lib/db/client";
import { messages, runs } from "@/lib/db/schema";
import { getHealth, STALE_TICK_MIN } from "@/lib/health";
import { formatIst, humanDuration } from "@/lib/format";
import { maybeTick } from "@/lib/jobs/tick";
import { Badge, Card, Stat } from "@/components/ui";

export const dynamic = "force-dynamic";

function Row({ ok, label, children, amber }: { ok: boolean | null; label: string; children: React.ReactNode; amber?: boolean }) {
  return (
    <tr>
      <td className="whitespace-nowrap font-medium">{label}</td>
      <td>{ok === null ? <Badge tone="queued">n/a</Badge> : ok ? <Badge tone="CONFIRMED">ok</Badge> : amber ? <Badge tone="queued_for_ai">slow</Badge> : <Badge tone="failed">attention</Badge>}</td>
      <td className="text-sm">{children}</td>
    </tr>
  );
}

export default async function HealthPage() {
  const db = await getDb();
  await maybeTick(db);
  const h = await getHealth(db);
  const bySource = await db.select({ source: runs.source, mode: runs.mode, n: sql<number>`count(*)` }).from(runs).groupBy(runs.source, runs.mode);
  const perRun = await db.select({ id: runs.id, file: runs.fileName, cost: runs.aiCostUsd, hit: runs.aiCeilingHit }).from(runs).where(sql`${runs.aiCostUsd} > 0`).orderBy(desc(runs.uploadedAt)).limit(10);
  const unmatched = await db.select().from(messages).where(eq(messages.status, "unmatched")).orderBy(desc(messages.createdAt)).limit(10);
  const now = Date.now();
  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-semibold">Health</h1>
        <p className="text-sm text-stone-600">Every external dependency records success or failure here. The app owner owns this page.</p>
      </div>
      <Card>
        <table className="data">
          <tbody>
            <Row ok={h.dbOk} label="Database">{h.dbOk ? "Connected" : h.dbError}</Row>
            <Row ok={!h.tickStale} label="Scheduler">
              Last scheduled tick: {h.lastScheduledTick ? `${formatIst(h.lastScheduledTick)} (${humanDuration(h.lastScheduledTick.getTime() - now)})` : "never"} · stale after {STALE_TICK_MIN} min · last tick of any kind: {h.lastTick ? `${humanDuration(h.lastTick.getTime() - now)} (${h.lastTickSource})` : "never"}
              <div className={`mt-1 text-xs ${h.qstashSchedule ? (h.qstashSchedule.ok ? "text-emerald-700" : "text-red-700") : "text-stone-500"}`}>
                QStash schedule: {h.qstashSchedule ? `${h.qstashSchedule.ok ? "in place" : "problem"} (checked ${formatIst(h.qstashSchedule.at)}) · ${JSON.stringify(h.qstashSchedule.detail).slice(0, 160)}` : "not checked yet (needs QSTASH_TOKEN)"}
              </div>
              <div className="mt-2 grid gap-1 sm:grid-cols-3" data-testid="ticks-by-source">
                {Object.entries(h.ticksBySource).map(([src, at]) => {
                  const fresh = at && now - at.getTime() <= STALE_TICK_MIN * 60000;
                  const scheduled = !["piggyback", "manual"].includes(src);
                  return (
                    <div key={src} className={`rounded border px-2 py-1 text-xs ${!scheduled ? "border-stone-200 text-stone-500" : fresh ? "border-emerald-200 bg-emerald-50" : "border-red-200 bg-red-50"}`}>
                      <b>{src}</b>
                      {!scheduled && " (not a scheduler)"}: {at ? `${formatIst(at)} · ${humanDuration(at.getTime() - now)}` : "never"}
                    </div>
                  );
                })}
              </div>
            </Row>
            <Row ok={h.lastWebhookOk} label="Inbound email">
              Provider <b>{h.provider}</b> · last webhook/poll: {h.lastWebhook ? `${formatIst(h.lastWebhook)} (${humanDuration(h.lastWebhook.getTime() - now)})` : "none yet"} · unmatched inbound: {h.unmatchedInbound}
            </Row>
            <Row ok={h.failedSends24h === 0 && h.blockedSends24h === 0} label="Outbound email">
              Sent today: {h.emailsToday} / {h.emailDailyLimit} · failed (24 h): {h.failedSends24h} · guard-blocked (24 h): {h.blockedSends24h}
              {h.testIssues24h > 0 && <span className="text-stone-400"> · test traffic (reserved domains / sandbox, not counted): {h.testIssues24h}</span>}
            </Row>
            <Row ok={!h.repliesWaitingSlow} amber label="Replies">
              <span data-testid="replies-waiting">
                Replies waiting to be read: {h.repliesWaiting}
                {h.oldestWaitingMin !== null ? ` (oldest ${h.oldestWaitingMin} min)` : ""}
              </span>
              {h.repliesWaitingSlow ? " · slower than usual: each tick reads up to 10, and the next tick picks up the rest" : ""}
            </Row>
            <Row ok={h.queuedForAi === 0 && h.ai.rateLimited === 0} label="AI reader">
              Primary <code className="mono">{h.model}</code> (Gemini API) · fallback <code className="mono">{h.fallbackModel}</code> (OpenRouter{h.fallbackConfigured ? "" : " — not configured: set OPENROUTER_API_KEY"}) · served this month: {Object.entries(h.aiByProvider).map(([p, n]) => `${p} ${n}`).join(", ") || "none"} · this month: {h.ai.ok} ok, {h.ai.cached} cached, {h.ai.invalid} failed ({h.ai.rateLimited} rate-limited), {h.ai.fallback} rules fallbacks · queued now: {h.queuedForAi}
            </Row>
            <Row ok={h.ceilingHitRuns === 0} label="AI cost">
              Today ${h.aiCostToday.toFixed(4)} · this month ${h.aiCostMonth.toFixed(4)} · per-run ceiling ${h.aiCeilingUsd.toFixed(2)} · runs at ceiling: {h.ceilingHitRuns}
            </Row>
            <Row ok={h.envProblems.length === 0} label="Configuration">{h.envProblems.length ? h.envProblems.join(" · ") : "All required environment variables are set for the chosen providers."}</Row>
          </tbody>
        </table>
      </Card>
      <div className="grid gap-5 lg:grid-cols-2">
        <Card title="AI cost per run">
          {perRun.length === 0 ? (
            <p className="text-sm text-stone-600">No AI spend recorded yet.</p>
          ) : (
            <table className="data">
              <tbody>
                {perRun.map((r) => (
                  <tr key={r.id}>
                    <td className="text-sm">{r.file}</td>
                    <td className="text-sm">${r.cost.toFixed(4)}</td>
                    <td>{r.hit && <Badge tone="failed">ceiling hit</Badge>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Card>
        <Card title="Unmatched inbound emails" subtitle="Never dropped — stored for a human to look at. Sender and subject are not shown here because this page is public.">
          {unmatched.length === 0 ? (
            <p className="text-sm text-stone-600">None.</p>
          ) : (
            <ul className="space-y-1 text-sm">
              {unmatched.map((m) => (
                <li key={m.id}>
                  {formatIst(m.createdAt)} — from a sender at {m.fromAddr.split("@")[1] ?? "unknown domain"} (subject hidden on this public page)
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
      <Card title="Campaigns by source" subtitle="Runs created by the automated suites (contract tests, harness) carry the header X-Creator-Desk-Source: test and are labelled Automated test. They never appear on the founder pages.">
        <ul className="text-sm" data-testid="runs-by-source">
          {bySource.length === 0 && <li className="text-stone-600">No campaigns yet.</li>}
          {bySource.map((r) => (
            <li key={`${r.source}-${r.mode}`}>
              {r.source === "test" ? "Automated test" : "Made by a person"} · {r.mode === "sandbox" ? "practice" : "live"}: <b>{Number(r.n)}</b>
            </li>
          ))}
        </ul>
        <p className="mt-2 text-xs text-stone-500">
          Model <code className="mono">{safeModelId()}</code> · Build <code className="mono">{commitSha().slice(0, 7)}</code>
        </p>
      </Card>

      <Card title="Recent failures (24 h)">
        {h.recentErrors.length === 0 ? (
          <p className="text-sm text-stone-600">No failures recorded.</p>
        ) : (
          <ul className="space-y-1 text-xs">
            {h.recentErrors.map((e, i) => (
              <li key={i} className={e.test ? "text-stone-400" : "text-red-800"}>
                {formatIst(e.at)} · <b>{e.kind}</b>
                {e.test ? " (Automated test / test address)" : ""} · <code className="mono">{JSON.stringify(e.detail).slice(0, 300)}</code>
              </li>
            ))}
          </ul>
        )}
      </Card>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <Stat label="Emails today" value={`${h.emailsToday}/${h.emailDailyLimit}`} />
        <Stat label="AI calls (month)" value={h.ai.ok + h.ai.cached + h.ai.invalid} />
        <Stat label="Unmatched inbound" value={h.unmatchedInbound} tone={h.unmatchedInbound ? "warn" : "default"} />
        <Stat label="Scheduler" value={h.tickStale ? "stale" : "fresh"} tone={h.tickStale ? "bad" : "good"} />
      </div>
    </div>
  );
}
