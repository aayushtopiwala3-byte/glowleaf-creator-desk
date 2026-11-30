import { asc, desc, eq, inArray } from "drizzle-orm";
import { getDb } from "@/lib/db/client";
import { invitations, runs } from "@/lib/db/schema";
import { formatIst } from "@/lib/format";
import { Card } from "@/components/ui";
import { SandboxConsole, type SandboxRun } from "@/components/SandboxConsole";

export const dynamic = "force-dynamic";

export default async function SandboxPage({ searchParams }: { searchParams: Promise<{ run?: string }> }) {
  const sp = await searchParams;
  const db = await getDb();
  const rs = await db.select().from(runs).where(eq(runs.mode, "sandbox")).orderBy(desc(runs.uploadedAt)).limit(20);
  const live = rs.filter((r) => r.status !== "REJECTED");
  const invs = live.length ? await db.select().from(invitations).where(inArray(invitations.runId, live.map((r) => r.id))).orderBy(asc(invitations.sheetOrder)) : [];
  const data: SandboxRun[] = live.map((r) => ({
    id: r.id,
    label: `${r.isDemo ? "Demo" : r.fileName} · ${formatIst(r.uploadedAt)}`,
    status: r.status,
    invitations: invs.filter((i) => i.runId === r.id).map((i) => ({ inviteId: i.inviteId, creatorName: i.creatorName, status: i.finalStatus ?? i.state, maxFee: i.maxFee, standardFee: i.standardFee })),
  }));
  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-semibold">Practice tools</h1>
        <p className="text-sm text-stone-600">Play the creator. Replies go through exactly the same pipeline as real email (reader → checker → engine → guard); every email is simulated. Only sandbox runs accept injected replies.</p>
      </div>
      <Card>
        <SandboxConsole runs={data} initialRun={sp.run} />
      </Card>
    </div>
  );
}
