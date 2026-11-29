// POST /api/admin/unlock — { password } → signed httpOnly cookie for 12 h (D37). 10 attempts / hour / IP.

import { getDb } from "@/lib/db/client";
import { guarded, json } from "@/lib/http";
import { ADMIN_COOKIE, ADMIN_TTL_MS, adminConfigured, clientIp, makeAdminToken, passwordMatches } from "@/lib/admin";
import { hitRateLimit } from "@/lib/ratelimit";
import { systemEvents } from "@/lib/db/schema";
import { newId } from "@/lib/ids";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const POST = guarded(async (req: Request) => {
  const html = (req.headers.get("accept") ?? "").includes("text/html");
  const back = (q: string) => Response.redirect(new URL(`/settings?${q}`, req.url), 303);
  if (!adminConfigured()) return html ? back("unlock=unconfigured") : json({ error: "ADMIN_PASSWORD is not configured; settings stay locked." }, 403);
  const db = await getDb();
  const rl = await hitRateLimit(db, `unlock:${clientIp(req)}`, 10, 3600000);
  if (!rl.ok) return html ? back("unlock=ratelimited") : json({ error: "Too many attempts; try again later." }, 429);
  const ct = req.headers.get("content-type") ?? "";
  let password = "";
  try {
    password = ct.includes("json") ? String(((await req.json()) as { password?: string }).password ?? "") : String((await req.formData()).get("password") ?? "");
  } catch {
    password = "";
  }
  const ok = passwordMatches(password);
  await db.insert(systemEvents).values({ id: newId(), kind: "admin_unlock", ok, detail: { ip: clientIp(req).replace(/\d+$/, "x") }, createdAt: new Date() });
  if (!ok) return html ? back("unlock=wrong") : json({ error: "Wrong password." }, 403);
  const cookie = `${ADMIN_COOKIE}=${encodeURIComponent(makeAdminToken())}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${Math.floor(ADMIN_TTL_MS / 1000)}`;
  const res = html ? back("unlock=ok") : json({ ok: true });
  const headers = new Headers(res.headers);
  headers.append("Set-Cookie", cookie);
  return new Response(res.body, { status: res.status, headers });
});
