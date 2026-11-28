import { EvalsView } from "@/components/EvalsView";

export const dynamic = "force-dynamic";

export default function EvalsPage() {
  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-semibold">Self-test</h1>
        <p className="max-w-3xl text-sm text-stone-600">
          The golden suite runs live, right now, on an isolated in-memory database: every roster file case, every conversation case (once with recorded AI readings, once with the rules-only reader), the brief&apos;s 4-line summary, idempotency, the deadline guarantee and the switch matrix. All addresses are on reserved test domains and live sending is off, so nothing is emailed.
        </p>
      </div>
      <EvalsView />
    </div>
  );
}
