// D37: settings are viewable by anyone but only changeable with ADMIN_PASSWORD, which sets a signed,
// httpOnly cookie for 12 h. Without ADMIN_PASSWORD configured, settings stay locked for everyone.

import { createHmac, timingSafeEqual } from "crypto";
import { getEnv } from "./env";

export const ADMIN_COOKIE = "cd_admin";
export const ADMIN_TTL_MS = 12 * 3600 * 1000;

export function adminConfigured(): boolean {
  return !!getEnv().ADMIN_PASSWORD;
}

function sign(payload: string): string {
  return createHmac("sha256", `creator-desk:${getEnv().ADMIN_PASSWORD ?? ""}`).update(payload).digest("base64url");
}

export function makeAdminToken(now = Date.now()): string {
  const exp = String(now + ADMIN_TTL_MS);
  return `${exp}.${sign(exp)}`;
}

export function verifyAdminToken(token: string | null | undefined, now = Date.now()): boolean {
  if (!token || !adminConfigured()) return false;
  const [exp, sig] = token.split(".");
  if (!exp || !sig || !/^\d+$/.test(exp) || Number(exp) < now) return false;
  const want = Buffer.from(sign(exp));
  const got = Buffer.from(sig);
  return want.length === got.length && timingSafeEqual(want, got);
}

export function passwordMatches(input: string): boolean {
  const pw = getEnv().ADMIN_PASSWORD;
  if (!pw) return false;
  const a = Buffer.from(createHmac("sha256", "cmp").update(input).digest());
  const b = Buffer.from(createHmac("sha256", "cmp").update(pw).digest());
  return timingSafeEqual(a, b);
}

function cookieValue(cookieHeader: string | null, name: string): string | null {
  if (!cookieHeader) return null;
  for (const part of cookieHeader.split(";")) {
    const [k, ...v] = part.trim().split("=");
    if (k === name) return decodeURIComponent(v.join("="));
  }
  return null;
}

export function isAdminRequest(req: Request): boolean {
  return verifyAdminToken(cookieValue(req.headers.get("cookie"), ADMIN_COOKIE));
}

export function clientIp(req: Request): string {
  const xf = req.headers.get("x-forwarded-for");
  if (xf) return xf.split(",")[0].trim();
  return req.headers.get("x-real-ip") ?? "unknown";
}

/** Timer bounds that keep the two-hour promise, applied server-side even with the password. */
export const TIMER_BOUNDS: Record<string, [number, number]> = {
  reminder_after_min: [1, 60],
  no_response_after_min: [1, 60],
  run_deadline_min: [10, 115],
  sandbox_reminder_after_min: [1, 60],
  sandbox_no_response_after_min: [1, 60],
  sandbox_run_deadline_min: [10, 115],
  review_window_days: [1, 60],
};

export function clampTimer(key: string, v: number): number {
  const b = TIMER_BOUNDS[key];
  if (!b) return v;
  return Math.min(b[1], Math.max(b[0], v));
}
