CREATE TABLE "creator_notes" (
	"email" text PRIMARY KEY NOT NULL,
	"notes" text,
	"tags" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"updated_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "escalation_resolutions" (
	"id" text PRIMARY KEY NOT NULL,
	"invitation_id" text NOT NULL,
	"decision" text NOT NULL,
	"note" text,
	"message_id" text,
	"decided_at" timestamp with time zone NOT NULL,
	"decided_by" text DEFAULT 'Brand manager' NOT NULL,
	CONSTRAINT "escalation_resolutions_invitation_id_unique" UNIQUE("invitation_id")
);
--> statement-breakpoint
CREATE TABLE "post_deal" (
	"id" text PRIMARY KEY NOT NULL,
	"invitation_id" text NOT NULL,
	"product_sent_at" timestamp with time zone,
	"posted_at" timestamp with time zone,
	"post_url" text,
	"paid_at" timestamp with time zone,
	"updated_at" timestamp with time zone NOT NULL,
	CONSTRAINT "post_deal_invitation_id_unique" UNIQUE("invitation_id")
);
--> statement-breakpoint
ALTER TABLE "brand_profile" ADD COLUMN "primary_color" text;--> statement-breakpoint
ALTER TABLE "brand_profile" ADD COLUMN "initials" text;--> statement-breakpoint
ALTER TABLE "messages" ADD COLUMN "read_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "runs" ADD COLUMN "display_name" text;--> statement-breakpoint
ALTER TABLE "runs" ADD COLUMN "budget" integer;