import Link from "next/link";
import { and, desc, eq, type SQL } from "drizzle-orm";
import { getDb } from "@/lib/db/client";
import { invitations, messages, runs } from "@/lib/db/schema";
import { formatIst } from "@/lib/format";
import { Badge, Card, Empty } from "@/components/ui";

export const dynamic = "force-dynamic";

const KINDS = ["invite", "counter", "clarification", "reminder", "confirmation", "polite_no", "thanks", "holding", "escalation", "summary", "rejection", "creator_reply"];
const STATUSES = ["sent", "simulated", "queued", "failed", "blocked", "bounced", "processed", "ignored", "late", "unmatched", "queued_for_ai"];

export default async function Outbox({ searchParams }: { searchParams: Promise<{ run?: string; kind?: string; status?: string; dir?: string }> }) {
  const sp = await searchParams;
  const db = await getDb();
  const where: SQL[] = [];
  if (sp.run) where.push(eq(messages.runId, sp.run));
  if (sp.kind && KINDS.includes(sp.kind)) where.push(eq(messages.kind, sp.kind));
  if (sp.status && STATUSES.includes(sp.status)) where.push(eq(messages.status, sp.status));
  if (sp.dir === "in" || sp.dir === "out") where.push(eq(messages.direction, sp.dir));
  const rows = await db
    .select({ m: messages, inviteId: invitations.inviteId, source: runs.source })
    .from(messages)
    .leftJoin(invitations, eq(messages.invitationId, invitations.id))
    .leftJoin(runs, eq(messages.runId, runs.id))
    .where(where.length ? and(...where) : undefined)
    .orderBy(desc(messages.createdAt))
    .limit(200);
  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-semibold">Outbox</h1>
        <p className="text-sm text-stone-600">Every email in and out — real, simulated (reserved test domain or sandbox), failed and blocked. Failures show the provider error.</p>
      </div>
      <Card>
        <form className="mb-3 grid gap-2 sm:grid-cols-5" method="get">
          <input className="input" name="run" placeholder="Run id" defaultValue={sp.run ?? ""} />
          <select className="input" name="kind" defaultValue={sp.kind ?? ""}>
            <option value="">All kinds</option>
            {KINDS.map((k) => (
              <option key={k}>{k}</option>
            ))}
          </select>
          <select className="input" name="status" defaultValue={sp.status ?? ""}>
            <option value="">All statuses</option>
            {STATUSES.map((k) => (
              <option key={k}>{k}</option>
            ))}
          </select>
          <select className="input" name="dir" defaultValue={sp.dir ?? ""}>
            <option value="">In + out</option>
            <option value="out">Outbound</option>
            <option value="in">Inbound</option>
          </select>
          <button className="btn btn-secondary justify-center">Filter</button>
        </form>
        {rows.length === 0 ? (
          <Empty>No emails match. Emails appear here as soon as a roster is uploaded.</Empty>
        ) : (
          <div className="overflow-x-auto">
            <table className="data">
              <thead>
                <tr>
                  <th>When</th>
                  <th>Dir</th>
                  <th>Kind</th>
                  <th>Status</th>
                  <th>To / from</th>
                  <th>Subject</th>
                  <th>Invite</th>
                </tr>
              </thead>
              <tbody>
                {rows.map(({ m, inviteId, source }) => (
                  <tr key={m.id} className={["failed", "blocked", "bounced", "unmatched"].includes(m.status) ? "bg-red-50" : ""}>
                    <td className="whitespace-nowrap text-xs">{formatIst(m.createdAt)}</td>
                    <td className="text-xs">{m.direction}</td>
                    <td className="text-xs">
                      {m.kind}
                      {source === "test" && <span className="ml-1 whitespace-nowrap rounded bg-stone-100 px-1 text-[10px] font-semibold text-stone-500">Automated test</span>}
                    </td>
                    <td>
                      <Badge tone={m.status}>{m.status}</Badge>
                      {(m.error || (m.status === "simulated" && m.statusDetail)) && <div className={`mt-0.5 max-w-xs text-xs ${m.error ? "text-red-700" : "text-stone-500"}`}>{m.error ?? m.statusDetail}</div>}
                    </td>
                    <td className="text-xs">{m.direction === "out" ? m.toAddr : m.fromAddr}</td>
                    <td className="text-xs">{m.subject}</td>
                    <td className="text-xs">
                      {inviteId && m.runId ? (
                        <Link className="link mono" href={`/runs/${m.runId}/inv/${encodeURIComponent(inviteId)}`}>
                          {inviteId}
                        </Link>
                      ) : m.runId ? (
                        <Link className="link" href={`/runs/${m.runId}`}>
                          run
                        </Link>
                      ) : (
                        "—"
                      )}
                    </td>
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
