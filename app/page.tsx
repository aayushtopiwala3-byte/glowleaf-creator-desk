import Link from "next/link";
import { desc, inArray } from "drizzle-orm";
import { getDb } from "@/lib/db/client";
import { invitations, runs } from "@/lib/db/schema";
import { computeCounts } from "@/lib/counts";
import { formatIst } from "@/lib/format";
import { maybeTick } from "@/lib/jobs/tick";
import { Badge, Card, Empty } from "@/components/ui";
import { UploadCard } from "@/components/UploadCard";
import { DemoButton } from "@/components/DemoButton";

export const dynamic = "force-dynamic";

async function recentRuns() {
  try {
    const db = await getDb();
    await maybeTick(db);
    const rs = await db.select().from(runs).orderBy(desc(runs.uploadedAt)).limit(15);
    const invs = rs.length ? await db.select().from(invitations).where(inArray(invitations.runId, rs.map((r) => r.id))) : [];
    return { rows: rs.map((r) => ({ run: r, counts: computeCounts(invs.filter((i) => i.runId === r.id), r.status) })), error: null as string | null };
  } catch (e) {
    return { rows: [], error: e instanceof Error ? e.message : String(e) };
  }
}

export default async function Home() {
  const { rows, error } = await recentRuns();
  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-semibold text-stone-900">Lock a creator campaign in under two hours</h1>
        <p className="mt-1 max-w-3xl text-sm text-stone-600">
          Upload the campaign roster once. Creator Desk emails every invited creator, reads their replies, negotiates strictly inside the approved fee rules, chases once, escalates only what needs the brand manager, and sends one summary when every invitation is confirmed or clearly accounted for.
        </p>
      </div>

      <div className="grid gap-5 lg:grid-cols-3">
        <Card className="lg:col-span-2" title="Upload campaign roster (.xlsx)" subtitle="Sheets: Creators (creator_id, name, email, niche, standard_fee, max_fee) and Invitations (invite_id, creator_id, campaign, deliverables, post_deadline, manager_email).">
          <UploadCard />
        </Card>
        <div className="space-y-5">
          <Card title="Template">
            <p className="text-sm text-stone-600">The official roster format, exactly as provided.</p>
            <a className="btn btn-secondary mt-3 w-full justify-center" href="/Glowleaf_Input_Template.xlsx" download data-testid="template-download">
              Download the official template
            </a>
          </Card>
          <Card title="Try it safely" subtitle="8 built-in creators with scripted replies. All email is simulated; the board plays itself in a few minutes.">
            <DemoButton />
          </Card>
        </div>
      </div>

      <Card title="Recent runs" right={<Link className="link text-sm" href="/outbox">All emails →</Link>}>
        {error ? (
          <Empty>Couldn&apos;t load runs: {error}</Empty>
        ) : rows.length === 0 ? (
          <Empty>No runs yet. Upload a roster above, or start the demo campaign to see the whole flow.</Empty>
        ) : (
          <div className="overflow-x-auto">
            <table className="data">
              <thead>
                <tr>
                  <th>Uploaded</th>
                  <th>File</th>
                  <th>Status</th>
                  <th>Invitations</th>
                  <th>Confirmed</th>
                  <th>Declined</th>
                  <th>No response</th>
                  <th>Escalated</th>
                  <th>In progress</th>
                </tr>
              </thead>
              <tbody>
                {rows.map(({ run, counts }) => (
                  <tr key={run.id}>
                    <td className="whitespace-nowrap">{formatIst(run.uploadedAt)}</td>
                    <td>
                      <Link className="link" href={`/runs/${run.id}`}>
                        {run.fileName}
                      </Link>{" "}
                      {run.mode === "sandbox" && <Badge tone="sandbox">{run.isDemo ? "demo" : "sandbox"}</Badge>}
                    </td>
                    <td>
                      <Badge>{run.status}</Badge>
                    </td>
                    <td>{run.status === "REJECTED" ? `${(run.errors as unknown[]).length} error(s)` : counts.total}</td>
                    <td>{counts.CONFIRMED}</td>
                    <td>{counts.DECLINED}</td>
                    <td>{counts.NO_RESPONSE}</td>
                    <td>{counts.ESCALATED}</td>
                    <td>{counts.open}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
