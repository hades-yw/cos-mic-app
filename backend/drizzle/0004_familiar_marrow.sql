CREATE TABLE "stamp_rally_cards" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"event_id" uuid NOT NULL,
	"order_id" uuid,
	"token" text NOT NULL,
	"completed_at" timestamp,
	"prize_redeemable_id" uuid,
	"prize_collected_at" timestamp,
	"created_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "stamp_rally_cards_token_unique" UNIQUE("token")
);
--> statement-breakpoint
CREATE TABLE "stamp_rally_stamps" (
	"card_id" uuid NOT NULL,
	"station_participation_id" uuid NOT NULL,
	"stamped_by" text NOT NULL,
	"stamped_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "stamp_rally_stamps_card_id_station_participation_id_pk" PRIMARY KEY("card_id","station_participation_id")
);
--> statement-breakpoint
ALTER TABLE "stamp_rally_cards" ADD CONSTRAINT "stamp_rally_cards_event_id_events_id_fk" FOREIGN KEY ("event_id") REFERENCES "public"."events"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stamp_rally_cards" ADD CONSTRAINT "stamp_rally_cards_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stamp_rally_cards" ADD CONSTRAINT "stamp_rally_cards_prize_redeemable_id_redeemables_id_fk" FOREIGN KEY ("prize_redeemable_id") REFERENCES "public"."redeemables"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stamp_rally_stamps" ADD CONSTRAINT "stamp_rally_stamps_card_id_stamp_rally_cards_id_fk" FOREIGN KEY ("card_id") REFERENCES "public"."stamp_rally_cards"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stamp_rally_stamps" ADD CONSTRAINT "stamp_rally_stamps_station_participation_id_participations_id_fk" FOREIGN KEY ("station_participation_id") REFERENCES "public"."participations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "stamp_rally_cards_order" ON "stamp_rally_cards" USING btree ("order_id");