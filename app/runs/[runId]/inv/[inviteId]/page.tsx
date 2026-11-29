// Legacy creator URL: renders the campaign page with that creator's drawer open.

import { CampaignView } from "@/components/campaign/CampaignView";

export const dynamic = "force-dynamic";

export default async function InvitationPage({ params, searchParams }: { params: Promise<{ runId: string; inviteId: string }>; searchParams: Promise<{ view?: string }> }) {
  const { runId, inviteId } = await params;
  return <CampaignView runId={runId} searchParams={await searchParams} base="/runs" creatorFromPath={decodeURIComponent(inviteId)} />;
}
