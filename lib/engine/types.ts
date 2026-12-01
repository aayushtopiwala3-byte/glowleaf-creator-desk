// Engine types. The engine is pure: no I/O, no clock reads, no randomness.

export const NON_TERMINAL = ["INVITED", "COUNTERED", "CLARIFYING"] as const;
export const TERMINAL = ["CONFIRMED", "DECLINED", "NO_RESPONSE", "ESCALATED"] as const;
export type NonTerminalState = (typeof NON_TERMINAL)[number];
export type FinalStatus = (typeof TERMINAL)[number];
export type InvState = NonTerminalState | FinalStatus;

export function isTerminal(s: InvState): s is FinalStatus {
  return (TERMINAL as readonly string[]).includes(s);
}

export type LastAsked = "invite" | "counter" | "clarification" | "reminder";
export type ExtraType = "exclusivity" | "usage_rights" | "deliverable_change" | "deadline_change" | "payment_terms" | "other";

export interface InvitationState {
  inviteId: string;
  state: InvState;
  standardFee: number;
  maxFee: number;
  currentOffer: number;
  counterUsed: boolean;
  clarificationUsed: boolean;
  reminderUsed: boolean;
  awaitingSince: Date | null;
  outboundCount: number;
  /** What our last creator email asked for (drives reminder wording). */
  lastAsked: LastAsked;
  /** Kind of clarification we asked (fee = "what fee did you have in mind"). */
  agreedFee: number | null;
  /** V5 B (D69): a late reply on this (closed) invitation has already been acknowledged. */
  lateAckSent?: boolean;
}

export interface EngineSettings {
  counterEnabled: boolean;
  holdingNoteEnabled: boolean;
  reminderAfterMin: number;
  noResponseAfterMin: number;
}

/** What the reply reader + checker hand to the engine. Everything here is already verified. */
export interface EngineReply {
  isAutoReply: boolean;
  optOut: boolean;
  optOutQuote: string | null;
  extraRequests: { type: ExtraType; quote: string }[];
  /** Clear "no" with no amount. */
  decline: boolean;
  /** Clear yes (to the current offer when no fee is named). */
  accept: boolean;
  /** Distinct firm amounts the creator proposes. Engine treats >1 as unclear. */
  fees: { value: number; quote: string }[];
  /** Pushes back (too low / audience / other offers) without accepting. */
  pushback: boolean;
  pressure: ("audience_size" | "competing_offer" | "other")[];
  unclear: boolean;
  unclearReason: string | null;
  /** Which clarification to ask if the reply is unclear. */
  clarifyAsk: "fee" | "confirm";
}

export type CreatorEmailKind = "counter" | "clarification" | "reminder" | "confirmation" | "polite_no" | "thanks" | "holding" | "late_ack";

export type Action =
  | { type: "send_creator"; kind: CreatorEmailKind; offer?: number; agreedFee?: number; clarifyAsk?: "fee" | "confirm"; waitingOn?: LastAsked; thanksVariant?: "decline" | "unclear"; topic?: ExtraType }
  | { type: "escalate"; category: ExtraType; quote: string; feeContext: string; feeAsk: number | null; holdingNoteSent: boolean }
  | { type: "suppress"; quote: string | null }
  | { type: "mark_late_reply" }
  /** V5 B (D69): tell the manager about a late reply (once per invitation, with the creator's acknowledgement). */
  | { type: "notify_manager"; kind: "late_notice" }
  | { type: "ignore"; reason: string };

export type RuleId =
  | "R-01" | "R-02" | "R-03" | "R-04" | "R-05" | "R-06" | "R-07" | "R-08" | "R-09" | "R-10"
  | "R-11" | "R-12" | "R-13" | "D13" | "NONE";

export interface Decision {
  nextState: InvitationState;
  actions: Action[];
  finalStatus?: FinalStatus;
  agreedFee?: number;
  ruleId: RuleId;
  explanation: string;
  /** Plain-English counterfactual for the Why panel. */
  whatWouldChange?: string;
  /** Short reason stored with a terminal status (e.g. "window closed"). */
  finalReason?: string;
}
