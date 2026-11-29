// V3 §5.2 New campaign — the same one-click upload, focused, with a live preview before sending.

import Link from "next/link";
import { UploadCard } from "@/components/UploadCard";
import { DemoButton } from "@/components/DemoButton";

export const dynamic = "force-dynamic";

export default function NewCampaign() {
  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div>
        <Link href="/" className="text-sm text-ink-soft hover:text-ink">← Today</Link>
        <h1 className="mt-2 font-display text-3xl font-semibold">New campaign</h1>
        <p className="mt-1 text-ink-soft">Choose your roster — we&apos;ll show you who&apos;s on it and what it could cost before anything is sent. One press sends every invite.</p>
      </div>
      <section className="card p-5 sm:p-7">
        <UploadCard withPreview autoOpen={false} />
      </section>
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="card-flat p-5">
          <h2 className="font-semibold">Need the format?</h2>
          <p className="mt-1 text-sm text-ink-soft">A Creators sheet (ID, name, email, niche, standard and max fee) and an Invitations sheet (invite ID, creator, campaign, deliverables, posting date, manager email).</p>
          <a className="btn btn-secondary mt-3" href="/Glowleaf_Input_Template.xlsx" download>
            Download the template
          </a>
        </div>
        <div className="card-flat p-5">
          <h2 className="font-semibold">Just exploring?</h2>
          <p className="mt-1 text-sm text-ink-soft">A practice campaign with eight pretend creators plays out in about three minutes. Nothing is emailed.</p>
          <div className="mt-3">
            <DemoButton />
          </div>
        </div>
      </div>
    </div>
  );
}
