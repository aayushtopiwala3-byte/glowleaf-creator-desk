// "Run the demo campaign (sandbox)": a built-in 8-invitation roster with mildly messy formatting,
// demo timers 1/1/10 min and scheduled persona replies, so the board plays itself in a few minutes.
// Every scripted reply is due before the 1-minute reminder, so it lands in the round it was written for.

import type { DB } from "../db/client";
import { scheduledReplies, runs } from "../db/schema";
import { book } from "../evals/files";
import { newId } from "../ids";
import { createRun } from "./createRun";
import { eq } from "drizzle-orm";
import { isValidEmail } from "../roster/normalise";

export const DEMO_PERSONAS: { inviteId: string; name: string; email: string; std: string | number; max: string | number; plan: string; replies: { body: string; afterOutbound: number; afterMin: number }[] }[] = [
  { inviteId: "INV-101", name: "Ananya Desai", email: "Ananya.Desai@example.com", std: 10000, max: 14000, plan: "Confirms at the standard fee", replies: [{ body: "Yes, happy to do it! Sending my address for the product.", afterOutbound: 1, afterMin: 0.25 }] },
  { inviteId: "INV-102", name: "Rohan Gupta", email: "rohan.gupta@example.com", std: "₹10,000", max: "14k", plan: "Confirms at ₹12,000 (within max)", replies: [{ body: "I can do it for 12,000.", afterOutbound: 1, afterMin: 0.45 }] },
  {
    inviteId: "INV-103",
    name: "Priya Sharma",
    email: "priya.sharma@example.com",
    std: 12000,
    max: 15000,
    plan: "Asks above max → counter at max → accepts",
    replies: [
      { body: "My rate for a reel plus stories is 18k.", afterOutbound: 1, afterMin: 0.35 },
      { body: "Ok, 15k works for me. Let's do it.", afterOutbound: 2, afterMin: 0.4 },
    ],
  },
  {
    inviteId: "INV-104",
    name: "Vikram Singh",
    email: "vikram.singh@example.com",
    std: 10000,
    max: 14000,
    plan: "Above max with pressure → counter → pushes back → polite no",
    replies: [
      { body: "I charge 25k. I have 600k followers and great engagement.", afterOutbound: 1, afterMin: 0.55 },
      { body: "Another brand offered me 30k last week. Can't go below 20k.", afterOutbound: 2, afterMin: 0.5 },
    ],
  },
  { inviteId: "INV-105", name: "Neha Kulkarni", email: "neha.kulkarni@example.com", std: 9000, max: 12000, plan: "Asks for exclusivity → escalated to the manager", replies: [{ body: "Sounds lovely. Would this be exclusive? I'd need extra for 3 months of exclusivity.", afterOutbound: 1, afterMin: 0.65 }] },
  { inviteId: "INV-106", name: "Karan Joshi", email: "karan.joshi@example.com", std: 8000, max: 11000, plan: "Opts out → never emailed again", replies: [{ body: "Please don't email me again.", afterOutbound: 1, afterMin: 0.5 }] },
  {
    inviteId: "INV-107",
    name: "Simran Kaur",
    email: "simran.kaur@example.com",
    std: 10000,
    max: 13000,
    plan: "Unclear → one clarification → still unclear → declined",
    replies: [
      { body: "Hmm, sounds interesting.", afterOutbound: 1, afterMin: 0.3 },
      { body: "Maybe, let me see.", afterOutbound: 2, afterMin: 0.55 },
    ],
  },
  { inviteId: "INV-108", name: "Aditya Menon", email: "aditya.menon@example.com", std: 11000, max: 15000, plan: "Silent → one reminder → no response", replies: [] },
];

/** D36: each demo run uses its own persona addresses, so an opt-out in one demo never touches another. */
export function demoAddress(email: string, tag: string): string {
  const [local, domain] = email.split("@");
  return `${local}+demo-${tag}@${domain}`;
}

export function demoRoster(managerEmail: string, tag = "x"): Buffer {
  return book({
    Creators: [
      ["Creator ID", "Name", "Email", "Niche", "Standard Fee", "Max Fee"],
      ...DEMO_PERSONAS.map((p, i) => [`C1${String(i + 1).padStart(2, "0")}`, p.name, i === 3 ? ` ${demoAddress(p.email, tag)} ` : demoAddress(p.email, tag), i % 2 ? "Skincare" : "Haircare", p.std, p.max]),
    ],
    Invitations: [
      ["invite_id", "creator_id", "campaign", "deliverables", "post_deadline", "manager_email"],
      ...DEMO_PERSONAS.map((p, i) => [p.inviteId, `C1${String(i + 1).padStart(2, "0")}`, "Vitamin C Glow Serum Launch", "1 Reel and 2 Stories", i === 2 ? "20/12/2026" : "2026-12-20", managerEmail]),
    ],
  });
}

export async function createDemoRun(db: DB, opts: { summaryEmail?: string | null; source?: "user" | "test" } = {}) {
  const copy = opts.summaryEmail?.trim().toLowerCase() || null;
  const summaryCopyTo = copy && isValidEmail(copy) ? copy : null;
  const tag = Math.random().toString(36).slice(2, 8);
  const res = await createRun(db, { buffer: demoRoster("demo-manager@example.com", tag), fileName: "demo_campaign.xlsx", mode: "sandbox", demo: true, source: opts.source });
  if (summaryCopyTo) await db.update(runs).set({ summaryCopyTo }).where(eq(runs.id, res.runId));
  const now = new Date();
  for (const p of DEMO_PERSONAS) {
    for (const r of p.replies) {
      await db.insert(scheduledReplies).values({ id: newId(), runId: res.runId, inviteId: p.inviteId, body: r.body, afterOutbound: r.afterOutbound, afterMin: r.afterMin, createdAt: now });
    }
  }
  return { ...res, summaryCopyTo, invalidSummaryEmail: !!copy && !summaryCopyTo };
}
