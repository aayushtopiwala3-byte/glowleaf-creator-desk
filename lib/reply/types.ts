import { z } from "zod";

export const EXTRA_TYPES = ["exclusivity", "usage_rights", "deliverable_change", "deadline_change", "payment_terms", "other"] as const;

/** The AI reader's output contract (build prompt §6.2). Also produced by the rules reader. */
export const ReadingSchema = z.object({
  intent: z.enum(["accept", "counter", "decline", "opt_out", "unclear", "question"]),
  accepts_current_offer: z.boolean(),
  fee_amounts: z.array(z.object({ value: z.number(), quote: z.string(), firm: z.boolean() })),
  extra_requests: z.array(z.object({ type: z.enum(EXTRA_TYPES), quote: z.string() })),
  opt_out_quote: z.string().nullable(),
  is_auto_reply: z.boolean(),
  pressure: z.array(z.enum(["audience_size", "competing_offer", "other"])),
  language: z.string(),
  summary_for_manager: z.string(),
  confidence: z.number().min(0).max(1),
});
export type Reading = z.infer<typeof ReadingSchema>;

export type ReaderKind = "ai" | "rules" | "rules_fallback";

export interface ReplyContext {
  currentOffer: number;
  maxFee: number;
  deliverables: string;
  postDeadline: string;
  campaign: string;
  lastAsked: "invite" | "counter" | "clarification" | "reminder";
}

export interface InboundHeaders {
  [k: string]: string | undefined;
}
