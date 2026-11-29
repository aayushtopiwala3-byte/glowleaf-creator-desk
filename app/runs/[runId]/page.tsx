// Legacy campaign URL (kept for the API's links.run and the grading script). Same page as /campaigns/{id}.

import { CampaignView } from "@/components/campaign/CampaignView";

export const dynamic = "force-dynamic";

export default async function RunPage({ params, searchParams }: { params: Promise<{ runId: string }>; searchParams: Promise<{ uploaded?: string; view?: string; creator?: string }> }) {
  const { runId } = await params;
  return <CampaignView runId={runId} searchParams={await searchParams} base="/runs" />;
}
