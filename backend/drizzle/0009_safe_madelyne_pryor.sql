ALTER TABLE "events" ADD COLUMN "crowd_level" text DEFAULT 'normal' NOT NULL;--> statement-breakpoint
ALTER TABLE "events" ADD COLUMN "max_open_orders" integer DEFAULT 3 NOT NULL;