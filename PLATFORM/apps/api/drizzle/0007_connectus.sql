CREATE TABLE "hs_codes" (
	"code" text PRIMARY KEY NOT NULL,
	"title" text NOT NULL,
	"chapter" text NOT NULL,
	"keywords" jsonb DEFAULT '[]'::jsonb NOT NULL
);
--> statement-breakpoint
CREATE TABLE "org_ai_documents" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"file_name" text NOT NULL,
	"sha256" text NOT NULL,
	"doc_type" text NOT NULL,
	"extract" jsonb NOT NULL,
	"consistency" jsonb NOT NULL,
	"source" text DEFAULT 'model' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "categories" ALTER COLUMN "sector" SET DEFAULT 'Mobilya';--> statement-breakpoint
ALTER TABLE "ai_runs" ADD COLUMN "provider" text;--> statement-breakpoint
ALTER TABLE "ai_runs" ADD COLUMN "tokens_in" integer;--> statement-breakpoint
ALTER TABLE "ai_runs" ADD COLUMN "tokens_out" integer;--> statement-breakpoint
ALTER TABLE "ai_runs" ADD COLUMN "cost_usd" real;--> statement-breakpoint
ALTER TABLE "ai_runs" ADD COLUMN "fallback" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "ai_runs" ADD COLUMN "source" text DEFAULT 'model' NOT NULL;--> statement-breakpoint
ALTER TABLE "ai_runs" ADD COLUMN "input" text;--> statement-breakpoint
ALTER TABLE "ai_runs" ADD COLUMN "output" text;--> statement-breakpoint
ALTER TABLE "organizations" ADD COLUMN "capability" jsonb;--> statement-breakpoint
ALTER TABLE "products" ADD COLUMN "hs6" text;--> statement-breakpoint
ALTER TABLE "rfqs" ADD COLUMN "hs6" text;--> statement-breakpoint
ALTER TABLE "rfqs" ADD COLUMN "specs" jsonb;--> statement-breakpoint
ALTER TABLE "org_ai_documents" ADD CONSTRAINT "org_ai_documents_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;