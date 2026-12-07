CREATE TABLE "rate_limit_blocks" (
	"event_id" uuid DEFAULT '00000000-0000-0000-0000-000000000000' NOT NULL,
	"tier" text NOT NULL,
	"hour" timestamp NOT NULL,
	"client_hash" text NOT NULL,
	"count" integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX "rate_limit_blocks_key" ON "rate_limit_blocks" USING btree ("event_id","tier","hour","client_hash");