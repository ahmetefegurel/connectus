import { detectTaxId } from "@tedarikhub/shared";
import { OPTIONAL_CONSENTS, type ConsentKind } from "@tedarikhub/shared";
import { recordConsent } from "../consent/service";
import { eq, sql } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { requireAuth } from "../../app";
import { organizations, orgDocuments, users } from "../../db/schema";
import { checkUserLine, LINE_POLICY } from "../operator/signals";
import { AppError, audit, badRequest, conflict, hashPassword, isValidTrIban, notFound, verifyPassword } from "../../lib/core";

const registerSchema = z.object({
  orgType: z.enum(["BUYER", "SELLER"]),
  legalName: z.string().min(2),
  taxId: z.string().regex(/^\d{10,11}$/, "VKN 10, TCKN 11 haneli olmalı"),
  taxOffice: z.string().min(2),
  mersisNo: z.string().optional(),
  city: z.string().min(2),
  district: z.string().optional(),
  address: z.string().optional(),
  sellerKind: z.enum(["MANUFACTURER", "WHOLESALER"]).optional(),
  email: z.email(),
  password: z.string().min(8, "Şifre en az 8 karakter olmalı"),
  fullName: z.string().min(2),
  phone: z.string().optional(),
  /** Aydınlatma Metni okundu (bilgilendirme kaydı; rıza değildir) */
  kvkkConsent: z.literal(true, { message: "KVKK Aydınlatma Metni’ni okuduğunuzu işaretleyin" }),
  termsAccepted: z.literal(true, { message: "Üyelik ve Kullanım Koşulları’nı kabul etmeniz gerekiyor" }),
  /** İsteğe bağlı açık rızalar: verilmemesi kaydı engellemez */
  consents: z.object({ ai_yurtdisi: z.boolean(), sohbet_analizi: z.boolean(), operator_kredi: z.boolean(), ticari_ileti: z.boolean() }).partial().optional(),
});

/** Var olmayan kullanıcıda karşılaştırılan sahte özet (zamanlama ile kullanıcı sızdırmamak için) */
const DUMMY_HASH = "scrypt$AAAAAAAAAAAAAAAAAAAAAA==$" + "A".repeat(86) + "==";
const loginSchema = z.object({ email: z.string().min(1).max(320), password: z.string().max(200) });

/**
 * YALNIZCA GELİŞTİRME (enableDevRoutes): hızlı test girişleri. Prod'da kapalı.
 * admin/admin → demo alıcı (Kerem, proje firması), satici/satici → demo satıcı (Demir Ahşap Mobilya),
 * uretici/uretici → doğrulama bekleyen atölye (Ayşe; profil asistanı ve belge kontrolü demosu)
 */
const DEV_LOGINS: Record<string, { password: string; email: string }> = {
  admin: { password: "admin", email: "proje@tedarikhub.test" },
  satici: { password: "satici", email: "demir-ahsap@tedarikhub.test" },
  uretici: { password: "uretici", email: "ozturk-atolye@tedarikhub.test" },
};

const updateOrgSchema = z.object({
  iban: z.string().optional(),
  eInvoiceProvider: z.string().optional(),
  address: z.string().optional(),
  district: z.string().optional(),
});

const documentSchema = z.object({
  kind: z.enum(["VERGI_LEVHASI", "IMZA_SIRKULERI", "MERSIS", "TICARET_SICIL", "DUKKAN_FOTO"]),
  url: z.url(),
});

export async function identityRoutes(app: FastifyInstance) {
  const { db, integrations } = app.ctx;

  app.post("/auth/register", async (req, reply) => {
    const body = registerSchema.parse(req.body);
    // Karar 7: yalnızca vergi levhalı tacirler (VKN'li şirket veya TCKN'li şahıs şirketi)
    const taxIdType = detectTaxId(body.taxId);
    if (!taxIdType) throw badRequest("INVALID_TAX_ID", "Geçersiz VKN/TCKN");
    if (body.orgType === "SELLER" && !body.sellerKind) {
      throw badRequest("SELLER_KIND_REQUIRED", "Satıcı tipi (Üretici/Toptancı) seçilmeli");
    }
    const taxpayer = await integrations.taxpayer.verify(body.taxId);
    if (!taxpayer.active) {
      throw badRequest("TAXPAYER_NOT_ACTIVE", "GİB kayıtlarında aktif mükellefiyet bulunamadı");
    }
    body.email = body.email.trim().toLowerCase();
    const existingUser = await db.query.users.findFirst({ where: sql`lower(${users.email}) = ${body.email}` });
    if (existingUser) throw conflict("EMAIL_TAKEN", "Bu e-posta ile kayıtlı bir hesap var");

    const passwordHash = await hashPassword(body.password);
    const result = await db.transaction(async (tx) => {
      const [org] = await tx
        .insert(organizations)
        .values({
          type: body.orgType,
          legalName: body.legalName,
          taxIdType,
          taxId: body.taxId,
          taxOffice: body.taxOffice,
          mersisNo: body.mersisNo,
          city: body.city,
          district: body.district,
          address: body.address,
          sellerKind: body.orgType === "SELLER" ? body.sellerKind : null,
          // Alıcı: GİB aktif mükellef sorgusu yeterli. Satıcı: saha/görüntülü doğrulama bekler (Karar 15)
          verificationStatus: body.orgType === "BUYER" ? "VERIFIED" : "PENDING",
          verifiedAt: body.orgType === "BUYER" ? new Date() : null,
        })
        .onConflictDoNothing()
        .returning();
      if (!org) throw conflict("ORG_EXISTS", "Bu vergi numarasıyla kayıtlı bir firma var");
      const [user] = await tx
        .insert(users)
        .values({
          orgId: org.id,
          email: body.email,
          passwordHash,
          fullName: body.fullName,
          phone: body.phone,
          role: "OWNER",
          kvkkConsentAt: new Date(),
        })
        .returning();
      await audit(tx, user!.id, "REGISTER", "organization", org.id, { orgType: body.orgType });
      const rec = (kind: ConsentKind, granted: boolean) => recordConsent(tx, { userId: user!.id, orgId: org.id, kind, granted, channel: "kayit", ip: req.ip });
      await rec("aydinlatma", true);
      await rec("uyelik", true);
      for (const k of OPTIONAL_CONSENTS) await rec(k, body.consents?.[k as keyof NonNullable<typeof body.consents>] === true);
      return { org, user: user! };
    });

    const token = app.jwt.sign({
      userId: result.user.id,
      orgId: result.org.id,
      orgType: result.org.type,
      role: result.user.role,
    });
    return reply.status(201).send({ token, orgId: result.org.id, verificationStatus: result.org.verificationStatus });
  });

  app.post("/auth/login", async (req) => {
    const body = loginSchema.parse(req.body);
    const dev = app.ctx.enableDevRoutes ? DEV_LOGINS[body.email.trim().toLowerCase()] : undefined;
    if (dev && dev.password === body.password) {
      const u = await db.query.users.findFirst({ where: eq(users.email, dev.email) });
      const o = u && (await db.query.organizations.findFirst({ where: eq(organizations.id, u.orgId) }));
      if (u && o) return { token: app.jwt.sign({ userId: u.id, orgId: o.id, orgType: o.type, role: u.role }), orgType: o.type };
    }
    const user = await db.query.users.findFirst({ where: sql`lower(${users.email}) = ${body.email.trim().toLowerCase()}` });
    // Kullanıcı yoksa da aynı süre harca: yanıt süresinden kayıtlı e-posta çıkarılamasın
    const ok = await verifyPassword(body.password, user?.passwordHash ?? DUMMY_HASH);
    if (!user || !ok) {
      throw new AppError(401, "INVALID_CREDENTIALS", "E-posta veya şifre hatalı");
    }
    const org = await db.query.organizations.findFirst({ where: eq(organizations.id, user.orgId) });
    if (!org) throw notFound("Firma");
    const token = app.jwt.sign({ userId: user.id, orgId: org.id, orgType: org.type, role: user.role });
    return { token, orgType: org.type };
  });

  app.get("/me", { preHandler: requireAuth }, async (req) => {
    const user = await db.query.users.findFirst({ where: eq(users.id, req.user.userId) });
    const org = await db.query.organizations.findFirst({ where: eq(organizations.id, req.user.orgId) });
    if (!user || !org) throw notFound("Kullanıcı");
    return {
      user: { id: user.id, email: user.email, fullName: user.fullName, role: user.role },
      org: {
        id: org.id,
        type: org.type,
        legalName: org.legalName,
        taxIdType: org.taxIdType,
        city: org.city,
        sellerKind: org.sellerKind,
        manufacturerBadge: org.manufacturerBadge,
        verificationStatus: org.verificationStatus,
        hasIban: Boolean(org.iban),
        hasPspAccount: Boolean(org.pspSubMerchantKey),
        completedOrderCount: org.completedOrderCount,
        membershipTier: org.membershipTier,
      },
    };
  });

  app.patch("/orgs/me", { preHandler: requireAuth }, async (req) => {
    const body = updateOrgSchema.parse(req.body);
    if (body.iban !== undefined) {
      const iban = body.iban.replace(/\s+/g, "").toUpperCase();
      if (!isValidTrIban(iban)) throw badRequest("INVALID_IBAN", "Geçersiz IBAN");
      // Not: Unvan-IBAN eşleşmesi PSP alt üye işyeri kaydında banka tarafından doğrulanır
      body.iban = iban;
      const [current] = await db.select({ iban: organizations.iban }).from(organizations).where(eq(organizations.id, req.user.orgId));
      if (current?.iban !== iban) {
        // Operatör sinyali: SIM'i yeni değişen hatla ele geçirilmiş hesapta ödemelerin başka hesaba çevrilmesini durdurur
        const line = await checkUserLine(db, app.ctx.integrations.operator, req.user.userId, app.ctx.clock.now());
        if (line.level === "yuksek") {
          await audit(db, req.user.userId, "OPERATOR_HOLD", "organization", req.user.orgId, { action: "IBAN_CHANGE", cause: line.cause ?? "sim", hoursSinceSwap: line.hoursSinceSwap });
          if (line.cause === "yonlendirme")
            throw conflict(
              "CALL_FORWARDING_HOLD",
              `${line.text}. IBAN değişikliğini doğrulamak için sizi arıyoruz; yönlendirme açıkken bu arama başka bir numaraya gidebilir. Telefonunuzdan arama yönlendirmeyi kapatıp tekrar deneyin.`,
            );
          throw conflict(
            "SIM_SWAP_HOLD",
            `${line.text}. Hesabınızı korumak için SIM değişikliğinden sonraki ${LINE_POLICY.holdHours} saat IBAN değiştirilemez. SIM değişikliğini siz yaptıysanız bu süre sonunda tekrar deneyin ya da operasyon ekibiyle görüşün.`,
          );
        }
      }
    }
    await db.update(organizations).set(body).where(eq(organizations.id, req.user.orgId));
    await audit(db, req.user.userId, "UPDATE_ORG", "organization", req.user.orgId, {
      fields: Object.keys(body),
    });
    return { ok: true };
  });

  app.post("/orgs/me/documents", { preHandler: requireAuth }, async (req, reply) => {
    const body = documentSchema.parse(req.body);
    const [doc] = await db
      .insert(orgDocuments)
      .values({ orgId: req.user.orgId, kind: body.kind, url: body.url })
      .returning();
    return reply.status(201).send(doc);
  });
}
