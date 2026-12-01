import { boolean, doublePrecision, integer, jsonb, pgTable, real, text, timestamp, uniqueIndex, index } from "drizzle-orm/pg-core";

const ts = (name: string) => timestamp(name, { withTimezone: true, mode: "date" });

export const brandProfile = pgTable("brand_profile", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  senderName: text("sender_name").notNull(),
  signature: text("signature").notNull(),
  timezone: text("timezone").notNull(),
  isActive: boolean("is_active").notNull().default(true),
  /** V3: brand theme (primary colour must pass WCAG AA with white text) and logo initials. */
  primaryColor: text("primary_color"),
  initials: text("initials"),
});

export const runs = pgTable("runs", {
  id: text("id").primaryKey(),
  shortId: text("short_id").notNull().unique(),
  brandId: text("brand_id").notNull(),
  mode: text("mode").notNull(), // live | sandbox
  isDemo: boolean("is_demo").notNull().default(false),
  fileName: text("file_name").notNull(),
  fileSha256: text("file_sha256").notNull(),
  status: text("status").notNull(), // REJECTED | ACTIVE | COMPLETE
  uploadedAt: ts("uploaded_at").notNull(),
  deadlineAt: ts("deadline_at"),
  completedAt: ts("completed_at"),
  settingsSnapshot: jsonb("settings_snapshot").notNull(),
  errors: jsonb("errors").notNull(),
  warnings: jsonb("warnings").notNull(),
  managerNotified: jsonb("manager_notified").notNull(),
  sandboxClockOffsetMin: doublePrecision("sandbox_clock_offset_min").notNull().default(0),
  summaryCopyTo: text("summary_copy_to"),
  aiCostUsd: doublePrecision("ai_cost_usd").notNull().default(0),
  aiCeilingHit: boolean("ai_ceiling_hit").notNull().default(false),
  /** V3: human campaign name (most common `campaign` value) and an optional budget in ₹. */
  displayName: text("display_name"),
  budget: integer("budget"),
  /** V4 §1: "user" (a person, or the grader) or "test" (automated suites, header X-Creator-Desk-Source: test). */
  source: text("source").notNull().default("user"),
});

export const creators = pgTable("creators", {
  email: text("email").primaryKey(),
  name: text("name").notNull(),
  niche: text("niche").notNull(),
  firstSeen: ts("first_seen").notNull(),
  lastSeen: ts("last_seen").notNull(),
});

export const runCreators = pgTable("run_creators", {
  id: text("id").primaryKey(),
  runId: text("run_id").notNull(),
  creatorId: text("creator_id").notNull(),
  name: text("name").notNull(),
  email: text("email").notNull(),
  niche: text("niche").notNull(),
  standardFee: doublePrecision("standard_fee").notNull(),
  maxFee: doublePrecision("max_fee").notNull(),
  sheetRow: integer("sheet_row").notNull(),
});

export const invitations = pgTable(
  "invitations",
  {
    id: text("id").primaryKey(),
    runId: text("run_id").notNull(),
    inviteId: text("invite_id").notNull(),
    sheetOrder: integer("sheet_order").notNull(),
    sheetRow: integer("sheet_row").notNull(),
    runCreatorId: text("run_creator_id").notNull(),
    creatorId: text("creator_id").notNull(),
    creatorName: text("creator_name").notNull(),
    creatorEmail: text("creator_email").notNull(),
    standardFee: doublePrecision("standard_fee").notNull(),
    maxFee: doublePrecision("max_fee").notNull(),
    campaign: text("campaign").notNull(),
    deliverables: text("deliverables").notNull(),
    postDeadline: text("post_deadline").notNull(),
    managerEmail: text("manager_email").notNull(),
    state: text("state").notNull(),
    finalStatus: text("final_status"),
    finalReason: text("final_reason"),
    agreedFee: doublePrecision("agreed_fee"),
    currentOffer: doublePrecision("current_offer").notNull(),
    counterUsed: boolean("counter_used").notNull().default(false),
    clarificationUsed: boolean("clarification_used").notNull().default(false),
    reminderUsed: boolean("reminder_used").notNull().default(false),
    awaitingSince: ts("awaiting_since"),
    lastAsked: text("last_asked").notNull().default("invite"),
    outboundCount: integer("outbound_count").notNull().default(0),
    escalationReason: text("escalation_reason"),
    lateReply: boolean("late_reply").notNull().default(false),
    /** V5 B (D69): when the one acknowledgement of a late reply was sent (null = never). */
    lateAckAt: ts("late_ack_at"),
    bounced: boolean("bounced").notNull().default(false),
    lastOurMessageId: text("last_our_message_id"),
    threadReferences: text("thread_references"),
    replyToken: text("reply_token").notNull(),
    lastActivityAt: ts("last_activity_at").notNull(),
    createdAt: ts("created_at").notNull(),
    updatedAt: ts("updated_at").notNull(),
  },
  (t) => [uniqueIndex("inv_run_invite").on(t.runId, t.inviteId), index("inv_token").on(t.replyToken), index("inv_email").on(t.creatorEmail)],
);

export const messages = pgTable(
  "messages",
  {
    id: text("id").primaryKey(),
    runId: text("run_id"),
    invitationId: text("invitation_id"),
    direction: text("direction").notNull(), // out | in
    kind: text("kind").notNull(),
    toAddr: text("to_addr").notNull(),
    fromAddr: text("from_addr").notNull(),
    replyTo: text("reply_to"),
    subject: text("subject").notNull(),
    bodyText: text("body_text").notNull(),
    bodyHtml: text("body_html"),
    providerMessageId: text("provider_message_id").unique(),
    ourMessageId: text("our_message_id"),
    inReplyTo: text("in_reply_to"),
    referencesHdr: text("references_hdr"),
    headers: jsonb("headers"),
    status: text("status").notNull(),
    statusDetail: text("status_detail"),
    error: text("error"),
    guard: jsonb("guard"),
    attempts: integer("attempts").notNull().default(0),
    cleanedText: text("cleaned_text"),
    firstAiAttemptAt: ts("first_ai_attempt_at"),
    /** V3: when the manager first opened this reply (Messages "unread"). */
    readAt: ts("read_at"),
    /** V5 A2: when a worker claimed this inbound reply for reading (status "reading"). */
    readingStartedAt: ts("reading_started_at"),
    /** V5 A4: how many times a worker has claimed this reply for reading. */
    readAttempts: integer("read_attempts").notNull().default(0),
    createdAt: ts("created_at").notNull(),
    sentAt: ts("sent_at"),
  },
  (t) => [index("msg_inv").on(t.invitationId), index("msg_run").on(t.runId), index("msg_status").on(t.status)],
);

export const replyReadings = pgTable("reply_readings", {
  id: text("id").primaryKey(),
  messageId: text("message_id").notNull(),
  invitationId: text("invitation_id").notNull(),
  reader: text("reader").notNull(), // ai | rules | rules_fallback
  model: text("model"),
  rawOutput: jsonb("raw_output"),
  verified: jsonb("verified"),
  droppedItems: jsonb("dropped_items"),
  engineInput: jsonb("engine_input"),
  confidence: real("confidence"),
  createdAt: ts("created_at").notNull(),
});

export const decisions = pgTable(
  "decisions",
  {
  id: text("id").primaryKey(),
  runId: text("run_id").notNull(),
  invitationId: text("invitation_id").notNull(),
  ruleId: text("rule_id").notNull(),
  fromState: text("from_state").notNull(),
  toState: text("to_state").notNull(),
  inputs: jsonb("inputs"),
  explanation: text("explanation").notNull(),
  whatWouldChange: text("what_would_change"),
  actor: text("actor").notNull(), // system | manager
  note: text("note"),
  messageId: text("message_id"),
  createdAt: ts("created_at").notNull(),
},
// V5 A3 (D65): at most one decision per inbound message. Timer and manager decisions have no message_id (NULLs never collide).
(t) => [uniqueIndex("decisions_message_unique").on(t.messageId)],
);

export const escalations = pgTable("escalations", {
  id: text("id").primaryKey(),
  runId: text("run_id").notNull(),
  invitationId: text("invitation_id").notNull().unique(),
  category: text("category").notNull(),
  quote: text("quote").notNull(),
  feeContext: text("fee_context").notNull(),
  aiSummary: text("ai_summary"),
  status: text("status").notNull(), // open | resolved
  resolvedNote: text("resolved_note"),
  resolvedBy: text("resolved_by"),
  resolvedAt: ts("resolved_at"),
  createdAt: ts("created_at").notNull(),
});

export const summaries = pgTable(
  "summaries",
  {
    id: text("id").primaryKey(),
    runId: text("run_id").notNull(),
    managerEmail: text("manager_email").notNull(),
    body: text("body").notNull(),
    sentAt: ts("sent_at").notNull(),
    messageId: text("message_id"),
  },
  (t) => [uniqueIndex("summary_run_manager").on(t.runId, t.managerEmail)],
);

export const suppression = pgTable("suppression", {
  id: text("id").primaryKey(),
  email: text("email").notNull().unique(),
  reason: text("reason").notNull(),
  sourceMessageId: text("source_message_id"),
  createdAt: ts("created_at").notNull(),
  liftedAt: ts("lifted_at"),
  liftedReason: text("lifted_reason"),
});

export const aiCalls = pgTable("ai_calls", {
  id: text("id").primaryKey(),
  runId: text("run_id"),
  invitationId: text("invitation_id"),
  purpose: text("purpose").notNull(),
  provider: text("provider").notNull().default("gemini"),
  model: text("model").notNull(),
  promptVersion: text("prompt_version").notNull(),
  inputHash: text("input_hash").notNull(),
  tokensIn: integer("tokens_in").notNull(),
  tokensOut: integer("tokens_out").notNull(),
  costUsd: doublePrecision("cost_usd").notNull(),
  latencyMs: integer("latency_ms").notNull(),
  valid: boolean("valid").notNull(),
  retries: integer("retries").notNull(),
  error: text("error"),
  cached: boolean("cached").notNull().default(false),
  createdAt: ts("created_at").notNull(),
});

export const aiCache = pgTable("ai_cache", {
  hash: text("hash").primaryKey(),
  output: jsonb("output").notNull(),
  model: text("model").notNull(),
  createdAt: ts("created_at").notNull(),
});

export const settings = pgTable("settings", {
  key: text("key").primaryKey(),
  value: jsonb("value").notNull(),
  updatedAt: ts("updated_at").notNull(),
});

export const systemEvents = pgTable(
  "system_events",
  {
    id: text("id").primaryKey(),
    kind: text("kind").notNull(),
    ok: boolean("ok").notNull(),
    detail: jsonb("detail"),
    createdAt: ts("created_at").notNull(),
  },
  (t) => [index("sysev_kind_time").on(t.kind, t.createdAt)],
);

export const readingFeedback = pgTable("reading_feedback", {
  id: text("id").primaryKey(),
  readingId: text("reading_id").notNull(),
  correct: boolean("correct").notNull(),
  correctIntent: text("correct_intent"),
  correctFee: doublePrecision("correct_fee"),
  note: text("note"),
  createdAt: ts("created_at").notNull(),
});

export const scheduledReplies = pgTable("scheduled_replies", {
  id: text("id").primaryKey(),
  runId: text("run_id").notNull(),
  inviteId: text("invite_id").notNull(),
  body: text("body").notNull(),
  /** Minutes after the trigger event (upload, or our last email to this creator). */
  afterMin: doublePrecision("after_min").notNull(),
  /** Fires once the invitation has received this many of our emails (1 = invite). */
  afterOutbound: integer("after_outbound").notNull(),
  done: boolean("done").notNull().default(false),
  createdAt: ts("created_at").notNull(),
});

/** D36: opt-outs in sandbox runs are scoped to that run and never touch the global suppression list. */
export const runSuppression = pgTable(
  "run_suppression",
  {
    id: text("id").primaryKey(),
    runId: text("run_id").notNull(),
    email: text("email").notNull(),
    reason: text("reason").notNull(),
    sourceMessageId: text("source_message_id"),
    createdAt: ts("created_at").notNull(),
  },
  (t) => [uniqueIndex("run_supp_run_email").on(t.runId, t.email)],
);

/** D37: fixed-window rate limits (key = scope + client). */
export const rateLimits = pgTable("rate_limits", {
  key: text("key").primaryKey(),
  windowStart: ts("window_start").notNull(),
  count: integer("count").notNull(),
});

/** V3 §6.3: the manager's one-tap decision on an escalation. The summary status stays ESCALATED. */
export const escalationResolutions = pgTable("escalation_resolutions", {
  id: text("id").primaryKey(),
  invitationId: text("invitation_id").notNull().unique(),
  decision: text("decision").notNull(), // approved | declined | self
  note: text("note"),
  messageId: text("message_id"),
  decidedAt: ts("decided_at").notNull(),
  decidedBy: text("decided_by").notNull().default("Brand manager"),
});

/** V3 §6.4: after the yes — product sent → posted → paid. */
export const postDeal = pgTable("post_deal", {
  id: text("id").primaryKey(),
  invitationId: text("invitation_id").notNull().unique(),
  productSentAt: ts("product_sent_at"),
  postedAt: ts("posted_at"),
  postUrl: text("post_url"),
  paidAt: ts("paid_at"),
  updatedAt: ts("updated_at").notNull(),
});

/** V3 §6.1: the founder's notes and tags on a creator (keyed by email). */
export const creatorNotes = pgTable("creator_notes", {
  email: text("email").primaryKey(),
  notes: text("notes"),
  tags: jsonb("tags").notNull().default([]),
  updatedAt: ts("updated_at").notNull(),
});
