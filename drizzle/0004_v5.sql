ALTER TABLE "messages" ADD COLUMN "reading_started_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "messages" ADD COLUMN "read_attempts" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "decisions_message_unique" ON "decisions" USING btree ("message_id");