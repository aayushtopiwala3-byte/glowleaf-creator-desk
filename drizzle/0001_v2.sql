CREATE TABLE "rate_limits" (
	"key" text PRIMARY KEY NOT NULL,
	"window_start" timestamp with time zone NOT NULL,
	"count" integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE "run_suppression" (
	"id" text PRIMARY KEY NOT NULL,
	"run_id" text NOT NULL,
	"email" text NOT NULL,
	"reason" text NOT NULL,
	"source_message_id" text,
	"created_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
ALTER TABLE "ai_calls" ADD COLUMN "provider" text DEFAULT 'gemini' NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "run_supp_run_email" ON "run_suppression" USING btree ("run_id","email");