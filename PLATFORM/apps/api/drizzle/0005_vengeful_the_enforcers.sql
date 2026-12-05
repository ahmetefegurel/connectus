ALTER TABLE "organizations" ADD COLUMN "membership_tier" text DEFAULT 'BASLANGIC' NOT NULL;--> statement-breakpoint
ALTER TABLE "organizations" ADD COLUMN "membership_period" text;--> statement-breakpoint
ALTER TABLE "organizations" ADD COLUMN "membership_renews_at" timestamp with time zone;