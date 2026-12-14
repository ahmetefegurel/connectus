CREATE TABLE "vade_plans" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"checkout_id" uuid NOT NULL,
	"buyer_org_id" uuid NOT NULL,
	"status" text DEFAULT 'PENDING' NOT NULL,
	"term_days" integer NOT NULL,
	"financed" bigint DEFAULT 0 NOT NULL,
	"fee" bigint DEFAULT 0 NOT NULL,
	"principal_reduced" bigint DEFAULT 0 NOT NULL,
	"allocations" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"monthly_rate" text NOT NULL,
	"partner" text NOT NULL,
	"partner_ref" text,
	"start_at" timestamp with time zone,
	"due_date" timestamp with time zone,
	"reminders" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"repayment_ref" text,
	"repayment_iban" text,
	"paid_at" timestamp with time zone,
	"paid_amount" bigint DEFAULT 0 NOT NULL,
	"fee_paid" bigint DEFAULT 0 NOT NULL,
	"late_fee_paid" bigint DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "vade_plans_checkout_id_unique" UNIQUE("checkout_id")
);
--> statement-breakpoint
ALTER TABLE "checkouts" ADD COLUMN "financed" bigint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "vade_plans" ADD CONSTRAINT "vade_plans_checkout_id_checkouts_id_fk" FOREIGN KEY ("checkout_id") REFERENCES "public"."checkouts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vade_plans" ADD CONSTRAINT "vade_plans_buyer_org_id_organizations_id_fk" FOREIGN KEY ("buyer_org_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "vade_plans_buyer_idx" ON "vade_plans" USING btree ("buyer_org_id");--> statement-breakpoint
CREATE INDEX "vade_plans_status_due_idx" ON "vade_plans" USING btree ("status","due_date");