ALTER TABLE "listings" ADD COLUMN "starts_at" timestamp;--> statement-breakpoint
ALTER TABLE "listings" ADD COLUMN "ends_at" timestamp;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "refunded_amount" integer DEFAULT 0 NOT NULL;
--> statement-breakpoint
UPDATE "listings" SET "starts_at" = s."starts_at", "ends_at" = s."ends_at" FROM "meet_greet_slots" s WHERE s."listing_id" = "listings"."id";
