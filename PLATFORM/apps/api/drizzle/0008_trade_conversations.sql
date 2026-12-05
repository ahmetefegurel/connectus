CREATE TABLE "trade_conversations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"external_id" text NOT NULL,
	"seller_org_id" uuid NOT NULL,
	"family" text NOT NULL,
	"category_slug" text NOT NULL,
	"product_title" text NOT NULL,
	"buyer_type" text NOT NULL,
	"buyer_city" text NOT NULL,
	"quantity" integer NOT NULL,
	"unit_price" integer NOT NULL,
	"messages" jsonb NOT NULL,
	"outcome" text NOT NULL,
	"reason" text NOT NULL,
	"turning_point" integer NOT NULL,
	"facts" jsonb NOT NULL,
	"synthetic" boolean DEFAULT true NOT NULL,
	"source" text DEFAULT 'sablon' NOT NULL,
	"started_at" timestamp with time zone NOT NULL,
	CONSTRAINT "trade_conversations_external_id_unique" UNIQUE("external_id")
);
--> statement-breakpoint
ALTER TABLE "trade_conversations" ADD CONSTRAINT "trade_conversations_seller_org_id_organizations_id_fk" FOREIGN KEY ("seller_org_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "trade_conv_seller_idx" ON "trade_conversations" USING btree ("seller_org_id");