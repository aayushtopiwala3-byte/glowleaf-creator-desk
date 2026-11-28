CREATE TABLE "ai_cache" (
	"hash" text PRIMARY KEY NOT NULL,
	"output" jsonb NOT NULL,
	"model" text NOT NULL,
	"created_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "ai_calls" (
	"id" text PRIMARY KEY NOT NULL,
	"run_id" text,
	"invitation_id" text,
	"purpose" text NOT NULL,
	"model" text NOT NULL,
	"prompt_version" text NOT NULL,
	"input_hash" text NOT NULL,
	"tokens_in" integer NOT NULL,
	"tokens_out" integer NOT NULL,
	"cost_usd" double precision NOT NULL,
	"latency_ms" integer NOT NULL,
	"valid" boolean NOT NULL,
	"retries" integer NOT NULL,
	"error" text,
	"cached" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "brand_profile" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"sender_name" text NOT NULL,
	"signature" text NOT NULL,
	"timezone" text NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL
);
--> statement-breakpoint
CREATE TABLE "creators" (
	"email" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"niche" text NOT NULL,
	"first_seen" timestamp with time zone NOT NULL,
	"last_seen" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "decisions" (
	"id" text PRIMARY KEY NOT NULL,
	"run_id" text NOT NULL,
	"invitation_id" text NOT NULL,
	"rule_id" text NOT NULL,
	"from_state" text NOT NULL,
	"to_state" text NOT NULL,
	"inputs" jsonb,
	"explanation" text NOT NULL,
	"what_would_change" text,
	"actor" text NOT NULL,
	"note" text,
	"message_id" text,
	"created_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "escalations" (
	"id" text PRIMARY KEY NOT NULL,
	"run_id" text NOT NULL,
	"invitation_id" text NOT NULL,
	"category" text NOT NULL,
	"quote" text NOT NULL,
	"fee_context" text NOT NULL,
	"ai_summary" text,
	"status" text NOT NULL,
	"resolved_note" text,
	"resolved_by" text,
	"resolved_at" timestamp with time zone,
	"created_at" timestamp with time zone NOT NULL,
	CONSTRAINT "escalations_invitation_id_unique" UNIQUE("invitation_id")
);
--> statement-breakpoint
CREATE TABLE "invitations" (
	"id" text PRIMARY KEY NOT NULL,
	"run_id" text NOT NULL,
	"invite_id" text NOT NULL,
	"sheet_order" integer NOT NULL,
	"sheet_row" integer NOT NULL,
	"run_creator_id" text NOT NULL,
	"creator_id" text NOT NULL,
	"creator_name" text NOT NULL,
	"creator_email" text NOT NULL,
	"standard_fee" double precision NOT NULL,
	"max_fee" double precision NOT NULL,
	"campaign" text NOT NULL,
	"deliverables" text NOT NULL,
	"post_deadline" text NOT NULL,
	"manager_email" text NOT NULL,
	"state" text NOT NULL,
	"final_status" text,
	"final_reason" text,
	"agreed_fee" double precision,
	"current_offer" double precision NOT NULL,
	"counter_used" boolean DEFAULT false NOT NULL,
	"clarification_used" boolean DEFAULT false NOT NULL,
	"reminder_used" boolean DEFAULT false NOT NULL,
	"awaiting_since" timestamp with time zone,
	"last_asked" text DEFAULT 'invite' NOT NULL,
	"outbound_count" integer DEFAULT 0 NOT NULL,
	"escalation_reason" text,
	"late_reply" boolean DEFAULT false NOT NULL,
	"bounced" boolean DEFAULT false NOT NULL,
	"last_our_message_id" text,
	"thread_references" text,
	"reply_token" text NOT NULL,
	"last_activity_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	"updated_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "messages" (
	"id" text PRIMARY KEY NOT NULL,
	"run_id" text,
	"invitation_id" text,
	"direction" text NOT NULL,
	"kind" text NOT NULL,
	"to_addr" text NOT NULL,
	"from_addr" text NOT NULL,
	"reply_to" text,
	"subject" text NOT NULL,
	"body_text" text NOT NULL,
	"body_html" text,
	"provider_message_id" text,
	"our_message_id" text,
	"in_reply_to" text,
	"references_hdr" text,
	"headers" jsonb,
	"status" text NOT NULL,
	"status_detail" text,
	"error" text,
	"guard" jsonb,
	"attempts" integer DEFAULT 0 NOT NULL,
	"cleaned_text" text,
	"first_ai_attempt_at" timestamp with time zone,
	"created_at" timestamp with time zone NOT NULL,
	"sent_at" timestamp with time zone,
	CONSTRAINT "messages_provider_message_id_unique" UNIQUE("provider_message_id")
);
--> statement-breakpoint
CREATE TABLE "reading_feedback" (
	"id" text PRIMARY KEY NOT NULL,
	"reading_id" text NOT NULL,
	"correct" boolean NOT NULL,
	"correct_intent" text,
	"correct_fee" double precision,
	"note" text,
	"created_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "reply_readings" (
	"id" text PRIMARY KEY NOT NULL,
	"message_id" text NOT NULL,
	"invitation_id" text NOT NULL,
	"reader" text NOT NULL,
	"model" text,
	"raw_output" jsonb,
	"verified" jsonb,
	"dropped_items" jsonb,
	"engine_input" jsonb,
	"confidence" real,
	"created_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "run_creators" (
	"id" text PRIMARY KEY NOT NULL,
	"run_id" text NOT NULL,
	"creator_id" text NOT NULL,
	"name" text NOT NULL,
	"email" text NOT NULL,
	"niche" text NOT NULL,
	"standard_fee" double precision NOT NULL,
	"max_fee" double precision NOT NULL,
	"sheet_row" integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE "runs" (
	"id" text PRIMARY KEY NOT NULL,
	"short_id" text NOT NULL,
	"brand_id" text NOT NULL,
	"mode" text NOT NULL,
	"is_demo" boolean DEFAULT false NOT NULL,
	"file_name" text NOT NULL,
	"file_sha256" text NOT NULL,
	"status" text NOT NULL,
	"uploaded_at" timestamp with time zone NOT NULL,
	"deadline_at" timestamp with time zone,
	"completed_at" timestamp with time zone,
	"settings_snapshot" jsonb NOT NULL,
	"errors" jsonb NOT NULL,
	"warnings" jsonb NOT NULL,
	"manager_notified" jsonb NOT NULL,
	"sandbox_clock_offset_min" double precision DEFAULT 0 NOT NULL,
	"summary_copy_to" text,
	"ai_cost_usd" double precision DEFAULT 0 NOT NULL,
	"ai_ceiling_hit" boolean DEFAULT false NOT NULL,
	CONSTRAINT "runs_short_id_unique" UNIQUE("short_id")
);
--> statement-breakpoint
CREATE TABLE "scheduled_replies" (
	"id" text PRIMARY KEY NOT NULL,
	"run_id" text NOT NULL,
	"invite_id" text NOT NULL,
	"body" text NOT NULL,
	"after_min" double precision NOT NULL,
	"after_outbound" integer NOT NULL,
	"done" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "settings" (
	"key" text PRIMARY KEY NOT NULL,
	"value" jsonb NOT NULL,
	"updated_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "summaries" (
	"id" text PRIMARY KEY NOT NULL,
	"run_id" text NOT NULL,
	"manager_email" text NOT NULL,
	"body" text NOT NULL,
	"sent_at" timestamp with time zone NOT NULL,
	"message_id" text
);
--> statement-breakpoint
CREATE TABLE "suppression" (
	"id" text PRIMARY KEY NOT NULL,
	"email" text NOT NULL,
	"reason" text NOT NULL,
	"source_message_id" text,
	"created_at" timestamp with time zone NOT NULL,
	"lifted_at" timestamp with time zone,
	"lifted_reason" text,
	CONSTRAINT "suppression_email_unique" UNIQUE("email")
);
--> statement-breakpoint
CREATE TABLE "system_events" (
	"id" text PRIMARY KEY NOT NULL,
	"kind" text NOT NULL,
	"ok" boolean NOT NULL,
	"detail" jsonb,
	"created_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX "inv_run_invite" ON "invitations" USING btree ("run_id","invite_id");--> statement-breakpoint
CREATE INDEX "inv_token" ON "invitations" USING btree ("reply_token");--> statement-breakpoint
CREATE INDEX "inv_email" ON "invitations" USING btree ("creator_email");--> statement-breakpoint
CREATE INDEX "msg_inv" ON "messages" USING btree ("invitation_id");--> statement-breakpoint
CREATE INDEX "msg_run" ON "messages" USING btree ("run_id");--> statement-breakpoint
CREATE INDEX "msg_status" ON "messages" USING btree ("status");--> statement-breakpoint
CREATE UNIQUE INDEX "summary_run_manager" ON "summaries" USING btree ("run_id","manager_email");--> statement-breakpoint
CREATE INDEX "sysev_kind_time" ON "system_events" USING btree ("kind","created_at");