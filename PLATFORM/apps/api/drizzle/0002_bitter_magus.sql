ALTER TABLE "categories" ADD COLUMN "sector" text DEFAULT 'Tekstil' NOT NULL;--> statement-breakpoint
ALTER TABLE "products" ADD COLUMN "image_credit" jsonb;--> statement-breakpoint
ALTER TABLE "products" ADD COLUMN "unit" text DEFAULT 'adet' NOT NULL;--> statement-breakpoint
ALTER TABLE "products" ADD COLUMN "pack_name" text;