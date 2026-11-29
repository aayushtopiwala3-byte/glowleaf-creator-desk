// POST /api/runs/preview — V3 §5.2. Same parser and validator as POST /api/runs, but side-effect free:
// never saves a run and never sends anything. Powers the live preview on "New campaign".

import { and, inArray, isNull } from "drizzle-orm";
import { getDb } from "@/lib/db/client";
import { suppression } from "@/lib/db/schema";
import { guarded, json } from "@/lib/http";
import { parseRoster } from "@/lib/roster/parse";
import { MAX_FILE_BYTES } from "@/lib/roster/types";
import { isReservedDomain } from "@/lib/email/reserved";
import { campaignName } from "@/lib/ui/copy";
import { formatDeadline } from "@/lib/format";
import { clientIp } from "@/lib/admin";
import { hitRateLimit } from "@/lib/ratelimit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const POST = guarded(async (req: Request) => {
  const db = await getDb();
  const rl = await hitRateLimit(db, `preview:${clientIp(req)}`, 300, 3600000);
  if (!rl.ok) return json({ ok: false, error: "Too many previews — try again shortly. Uploading still works." }, 429);
  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return json({ ok: false, error: "Send the roster as multipart/form-data in the field \"file\"." }, 400);
  }
  let f = form.get("file");
  if (!(f instanceof File)) for (const [, v] of form.entries()) if (v instanceof File) f = v;
  if (!(f instanceof File)) return json({ ok: false, error: "No file chosen." }, 400);
  if (f.size > MAX_FILE_BYTES) return json({ ok: false, problems: [{ code: "V-30", where: "File", message: "The file is larger than 5 MB.", fix: "Split the roster." }], warnings: [] }, 200);
  const r = parseRoster(new Uint8Array(await f.arrayBuffer()), { fileName: f.name });
  const where = (i: { sheet: string | null; row: number | null }) => [i.sheet && i.sheet !== "File" ? `${i.sheet} sheet` : null, i.row ? `row ${i.row}` : null].filter(Boolean).join(", ") || "File";
  const problems = r.errors.map((e) => ({ code: e.code, where: where(e), message: e.message, fix: e.fix }));
  const warnings = r.warnings.map((w) => ({ code: w.code, where: where(w), message: w.message }));
  if (!r.ok) return json({ ok: false, creators: 0, problems, warnings });
  const emails = [...new Set(r.creators.map((c) => c.email))];
  const suppressed = emails.length ? new Set((await db.select({ e: suppression.email }).from(suppression).where(and(inArray(suppression.email, emails), isNull(suppression.liftedAt)))).map((x) => x.e)) : new Set<string>();
  const byId = new Map(r.creators.map((c) => [c.creatorId.toLowerCase(), c]));
  let atStandard = 0;
  let atMax = 0;
  let invites = 0;
  for (const i of r.invitations) {
    const c = byId.get(i.creatorId.toLowerCase());
    if (!c || suppressed.has(c.email)) continue;
    invites++;
    atStandard += c.standardFee;
    atMax += c.maxFee;
  }
  const deadlines = [...new Set(r.invitations.map((i) => i.postDeadline))].sort();
  return json({
    ok: true,
    creators: r.invitations.length,
    invites,
    optedOut: r.invitations.length - invites,
    name: campaignName(r.invitations.map((i) => i.campaign)),
    campaigns: [...new Set(r.invitations.map((i) => i.campaign))],
    deadlines: deadlines.map(formatDeadline),
    managers: [...new Set(r.invitations.map((i) => i.managerEmail))],
    totals: { atStandard, atMax },
    practiceOnly: r.creators.every((c) => isReservedDomain(c.email)),
    problems,
    warnings,
  });
});
