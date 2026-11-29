// Environment check (build prompt §10). Lists anything missing for the chosen providers.
// Shown as a red banner on every page and on /health, and logged loudly at startup
// (instrumentation.ts). The app keeps serving so the link always opens and failures are visible.

import { z } from "zod";

const EnvSchema = z.object({
  DATABASE_URL: z.string().optional(),
  GEMINI_API_KEY: z.string().optional(),
  GEMINI_MODEL: z.string().optional(),
  EMAIL_PROVIDER: z.enum(["resend", "gmail"]).default("gmail"),
  RESEND_API_KEY: z.string().optional(),
  RESEND_WEBHOOK_SECRET: z.string().optional(),
  EMAIL_FROM: z.string().optional(),
  INBOUND_DOMAIN: z.string().optional(),
  GMAIL_USER: z.string().optional(),
  GMAIL_APP_PASSWORD: z.string().optional(),
  QSTASH_TOKEN: z.string().optional(),
  QSTASH_CURRENT_SIGNING_KEY: z.string().optional(),
  QSTASH_NEXT_SIGNING_KEY: z.string().optional(),
  CRON_SECRET: z.string().optional(),
  NEXT_PUBLIC_SITE_URL: z.string().optional(),
  AI_COST_CEILING_USD: z.coerce.number().positive().default(0.5),
  EMAIL_DAILY_LIMIT: z.coerce.number().int().positive().default(450),
  ADMIN_PASSWORD: z.string().optional(),
  ADMIN_ALERT_EMAIL: z.string().optional(),
  OPENROUTER_API_KEY: z.string().optional(),
  OPENROUTER_MODEL: z.string().optional(),
});

export type Env = z.infer<typeof EnvSchema>;

export function getEnv(): Env {
  const parsed = EnvSchema.safeParse({
    ...process.env,
    EMAIL_PROVIDER: process.env.EMAIL_PROVIDER || undefined,
    AI_COST_CEILING_USD: process.env.AI_COST_CEILING_USD || undefined,
    EMAIL_DAILY_LIMIT: process.env.EMAIL_DAILY_LIMIT || undefined,
  });
  if (parsed.success) {
    // Accept a bare Gmail username ("riya.k") as well as the full address.
    const u = parsed.data.GMAIL_USER?.trim().replace(/^["']|["']$/g, "");
    if (u) parsed.data.GMAIL_USER = u.includes("@") ? u.toLowerCase() : `${u.toLowerCase()}@gmail.com`;
    return parsed.data;
  }
  // Invalid values (e.g. EMAIL_PROVIDER=smtp) fall back to defaults; envProblems() reports them.
  return EnvSchema.parse({});
}

export function envProblems(): string[] {
  const p: string[] = [];
  const raw = process.env;
  if (raw.EMAIL_PROVIDER && !["resend", "gmail"].includes(raw.EMAIL_PROVIDER)) p.push(`EMAIL_PROVIDER must be "resend" or "gmail" (got "${raw.EMAIL_PROVIDER}")`);
  const e = getEnv();
  if (!e.DATABASE_URL && raw.VERCEL) p.push("DATABASE_URL (Neon Postgres) is missing");
  if (!e.GEMINI_API_KEY && !e.OPENROUTER_API_KEY) p.push("GEMINI_API_KEY is missing — replies are read by the rules-only reader");
  else if (!e.GEMINI_API_KEY) p.push("GEMINI_API_KEY is missing — replies are read through the OpenRouter fallback only");
  if (e.EMAIL_PROVIDER === "resend") {
    if (!e.RESEND_API_KEY) p.push("RESEND_API_KEY is missing — real emails cannot be sent (reserved-domain and sandbox emails are simulated)");
    if (!e.EMAIL_FROM) p.push("EMAIL_FROM is missing");
    if (!e.INBOUND_DOMAIN) p.push("INBOUND_DOMAIN is missing — creator replies cannot be routed");
    if (!e.RESEND_WEBHOOK_SECRET) p.push("RESEND_WEBHOOK_SECRET is missing — inbound webhooks will be refused");
  } else {
    if (!e.GMAIL_USER) p.push("GMAIL_USER is missing");
    if (!e.GMAIL_APP_PASSWORD) p.push("GMAIL_APP_PASSWORD is missing");
    else if (e.GMAIL_APP_PASSWORD.replace(/\s+/g, "").length !== 16) p.push("GMAIL_APP_PASSWORD doesn't look like a Google app password (16 letters) — Gmail will reject a normal account password");
  }
  if (raw.VERCEL && !e.NEXT_PUBLIC_SITE_URL && !raw.VERCEL_PROJECT_PRODUCTION_URL) p.push("NEXT_PUBLIC_SITE_URL is missing — links in emails fall back to the deployment URL");
  return p;
}

export function siteUrl(): string {
  const e = getEnv();
  if (e.NEXT_PUBLIC_SITE_URL) return e.NEXT_PUBLIC_SITE_URL.replace(/\/$/, "");
  if (process.env.VERCEL_PROJECT_PRODUCTION_URL) return `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`;
  if (process.env.VERCEL_URL) return `https://${process.env.VERCEL_URL}`;
  return "http://localhost:3000";
}

export function commitSha(): string {
  return process.env.VERCEL_GIT_COMMIT_SHA || "local";
}

export function repoUrl(): string | null {
  const owner = process.env.VERCEL_GIT_REPO_OWNER;
  const slug = process.env.VERCEL_GIT_REPO_SLUG;
  return owner && slug ? `https://github.com/${owner}/${slug}` : null;
}
