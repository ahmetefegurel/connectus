CREATE TABLE "consents" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"org_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"granted" boolean NOT NULL,
	"version" text NOT NULL,
	"channel" text NOT NULL,
	"ip" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "consents" ADD CONSTRAINT "consents_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "consents" ADD CONSTRAINT "consents_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "consents_user_kind_idx" ON "consents" USING btree ("user_id","kind","created_at");--> statement-breakpoint
CREATE INDEX "consents_org_kind_idx" ON "consents" USING btree ("org_id","kind");--> statement-breakpoint
-- Eski kayıt formundaki "Aydınlatma Metni'ni okudum" işaretini bilgilendirme kaydı olarak taşı. Açık rıza TAŞINMAZ:
-- eski form rızayı aydınlatmayla birleştirdiği için geçerli rıza sayılmaz; kullanıcıdan yeniden istenir.
INSERT INTO "consents" ("user_id", "org_id", "kind", "granted", "version", "channel", "created_at")
SELECT "id", "org_id", 'aydinlatma', true, 'eski kayıt formu', 'kayit', "kvkk_consent_at" FROM "users";
