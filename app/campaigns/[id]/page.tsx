// /campaigns/{id} — the canonical campaign page (also served at /runs/{id}).

import { CampaignView } from "@/components/campaign/CampaignView";

export const dynamic = "force-dynamic";

export default async function CampaignPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ uploaded?: string; view?: string; creator?: string }> }) {
  const { id } = await params;
  return <CampaignView runId={id} searchParams={await searchParams} base="/campaigns" />;
}
