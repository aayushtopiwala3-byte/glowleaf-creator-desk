// Under the hood → How it decides → one creator's full technical log (rule IDs, engine states, the
// reader's raw output, checker drops, every safety check verbatim, the decision log). For reviewers.

import Link from "next/link";
import { InvitationDetails } from "@/components/InvitationDetails";

export const dynamic = "force-dynamic";

export default async function AuditPage({ searchParams }: { searchParams: Promise<{ run?: string; invite?: string }> }) {
  const sp = await searchParams;
  if (!sp.run || !sp.invite) {
    return <p className="text-sm text-stone-600">Open a creator on a campaign page and follow “the full technical log” link.</p>;
  }
  return (
    <div className="space-y-5">
      <div>
        <Link href="/why" className="text-sm text-stone-600 hover:text-stone-900">← How it decides</Link>
        <h1 className="mt-1 text-xl font-semibold">Technical log · {sp.invite}</h1>
        <p className="text-sm text-stone-600">
          The rule that fired, verified inputs, the AI reading (labelled), every email with its guard checks, and the decision log.{" "}
          <Link className="link" href={`/campaigns/${sp.run}?creator=${encodeURIComponent(sp.invite)}`}>Back to the campaign</Link>
        </p>
      </div>
      <InvitationDetails runId={sp.run} inviteId={sp.invite} />
    </div>
  );
}
