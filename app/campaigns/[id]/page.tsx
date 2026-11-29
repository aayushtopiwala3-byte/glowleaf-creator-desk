// /campaigns/{id} — canonical campaign URL. Shares the campaign page with the legacy /runs/{id}.

import RunPage from "../../runs/[runId]/page";

export const dynamic = "force-dynamic";

export default async function CampaignPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const { id } = await params;
  return <RunPage params={Promise.resolve({ runId: id })} searchParams={searchParams} />;
}
