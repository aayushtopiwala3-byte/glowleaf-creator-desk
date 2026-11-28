// POST /api/feedback — "Reading correct?" capture (V1 = capture; V2 = use as few-shot examples).
// GET /api/feedback?format=jsonl — export corrected readings as new eval rows.

import { eq } from "drizzle-orm";
import { getDb } from "@/lib/db/client";
import { messages, readingFeedback, replyReadings } from "@/lib/db/schema";
import { guarded, json } from "@/lib/http";
import { newId } from "@/lib/ids";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const POST = guarded(async (req: Request) => {
  const ct = req.headers.get("content-type") ?? "";
  const input = ct.includes("json") ? ((await req.json()) as Record<string, string>) : Object.fromEntries((await req.formData()).entries());
  const readingId = String(input.readingId ?? "");
  if (!readingId) return json({ error: "readingId required" }, 400);
  const db = await getDb();
  const fee = input.correctFee ? Number(String(input.correctFee).replace(/[^\d.]/g, "")) : null;
  await db.insert(readingFeedback).values({ id: newId(), readingId, correct: input.correct === "yes" || input.correct === "true", correctIntent: input.correctIntent ? String(input.correctIntent).slice(0, 40) : null, correctFee: fee && Number.isFinite(fee) ? fee : null, note: input.note ? String(input.note).slice(0, 1000) : null, createdAt: new Date() });
  if ((req.headers.get("accept") ?? "").includes("text/html")) return Response.redirect(new URL(req.headers.get("referer") ?? "/", req.url), 303);
  return json({ ok: true });
});

export const GET = guarded(async () => {
  const db = await getDb();
  const fb = await db.select().from(readingFeedback);
  const lines: string[] = [];
  for (const f of fb.filter((x) => !x.correct)) {
    const r = (await db.select().from(replyReadings).where(eq(replyReadings.id, f.readingId)))[0];
    if (!r) continue;
    const m = (await db.select().from(messages).where(eq(messages.id, r.messageId)))[0];
    lines.push(JSON.stringify({ reply: m?.cleanedText ?? "", expected_intent: f.correctIntent, expected_fee: f.correctFee, note: f.note, reader_said: (r.verified as { intent?: string } | null)?.intent ?? null }));
  }
  return new Response(lines.join("\n") + (lines.length ? "\n" : ""), { headers: { "Content-Type": "application/x-ndjson; charset=utf-8", "Content-Disposition": "attachment; filename=corrected-readings.jsonl" } });
});
