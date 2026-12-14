import { eq } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { requireOrgType } from "../../app";
import { organizations, orgDocuments, users, vadePlans } from "../../db/schema";
import { MockOperatorSignals } from "../../integrations";
import { audit, badRequest, notFound } from "../../lib/core";
import { operatorOverview } from "../operator/admin";
import { toE164 } from "../operator/signals";
import { resolveDispute } from "../trade/service";
import { handleRepayment, payoff, runVadeCollections, shiftPlan, vadePortfolio } from "../vade/plans";
import { disputeList, leakageList, opsSummary, orderList, recentOps, sellerDossier, sellerList } from "./ops";
import { fraudQueue, riskCenter } from "./riskcenter";

/** Operasyon / back-office (Karar 14, 15, 17). */
export async function adminRoutes(app: FastifyInstance) {
  const ctx = app.ctx;
  const { db, integrations, clock } = ctx;
  const adminOnly = { preHandler: requireOrgType("PLATFORM") };

  /** Menü rozetleri: bekleyen işlerin sayısı */
  app.get("/admin/ozet", adminOnly, async () => opsSummary(db, clock.now(), integrations.operator));

  /** Son operasyon işlemleri (denetim kaydı) */
  app.get("/admin/islemler", adminOnly, async () => recentOps(db));

  app.get("/admin/sellers", adminOnly, async (req) => {
    const q = z.object({ status: z.enum(["PENDING", "VERIFIED", "REJECTED"]).optional() }).parse(req.query);
    return sellerList(db, q.status);
  });

  /** Satıcı doğrulama dosyası: firma, kişiler, belgeler, kontrol listesi */
  app.get<{ Params: { id: string } }>("/admin/sellers/:id/dosya", adminOnly, async (req) => {
    const d = await sellerDossier(db, z.uuid().parse(req.params.id), integrations.operator, clock.now());
    if (!d) throw notFound("Satıcı");
    return d;
  });

  /** Tüm siparişler (en yeni 200), durum filtresiyle */
  app.get("/admin/orders", adminOnly, async (req) => {
    const q = z.object({ status: z.enum(["PENDING_PAYMENT", "PAID_HELD", "SHIPPED", "DELIVERED", "DISPUTED", "COMPLETED", "CANCELLED"]).optional() }).parse(req.query);
    return orderList(db, q.status);
  });

  /** Belge sahteciliği kuyruğu: şüpheli ya da yüksek şüpheli AI belgeleri, en riskliler önce. */
  app.get("/admin/doc-fraud", adminOnly, async () => fraudQueue(db));

  /** Risk merkezi: açık siparişlerin riski, dikkat isteyen satıcılar, alıcıların vade limiti, şüpheli belgeler, model sağlığı */
  app.get("/admin/risk-merkezi", adminOnly, async () => riskCenter(db, clock.now(), integrations.operator));

  app.get<{ Params: { id: string } }>("/admin/sellers/:id/documents", adminOnly, async (req) =>
    db.select().from(orgDocuments).where(eq(orgDocuments.orgId, z.uuid().parse(req.params.id))),
  );

  /**
   * Karar 15: İstanbul pilotunda saha ekibi fiziksel dükkan doğrulaması, diğer illerde
   * belge + görüntülü görüşme. Onayla birlikte PSP alt üye işyeri kaydı açılır.
   */
  app.post<{ Params: { id: string } }>("/admin/sellers/:id/verify", adminOnly, async (req) => {
    const body = z
      .discriminatedUnion("approve", [
        z.object({
          approve: z.literal(true),
          method: z.enum(["FIELD_VISIT", "VIDEO_CALL"]),
          manufacturerBadge: z.boolean().default(false),
          platformFeeRateOverride: z.number().int().min(0).max(1000).optional(),
        }),
        z.object({ approve: z.literal(false), reason: z.string().min(3) }),
      ])
      .parse(req.body);
    const id = z.uuid().parse(req.params.id);
    const org = await db.query.organizations.findFirst({ where: eq(organizations.id, id) });
    if (!org || org.type !== "SELLER") throw notFound("Satıcı");

    if (!body.approve) {
      await db
        .update(organizations)
        .set({ verificationStatus: "REJECTED", rejectionReason: body.reason })
        .where(eq(organizations.id, id));
      await audit(db, req.user.userId, "REJECT_SELLER", "organization", id, { reason: body.reason });
      return { ok: true };
    }
    if (!org.iban) throw badRequest("IBAN_REQUIRED", "Satıcının IBAN bilgisi eksik");
    // Yüksek şüpheli (başka firmanın kopyası ya da düzenlenmiş) belgesi olan satıcı önce belge incelemesinden geçer
    const dossier = await sellerDossier(db, id);
    const fraud = dossier?.documents.filter((d) => d.fraud.level === "yuksek") ?? [];
    if (fraud.length)
      throw badRequest("FRAUD_DOC", `${fraud.map((d) => d.docType).join(", ")} belgesi yüksek şüpheli; satıcı onaylanmadan önce belge incelenmeli ya da yeniden istenmeli`);
    if (body.manufacturerBadge && org.sellerKind !== "MANUFACTURER") {
      throw badRequest("NOT_MANUFACTURER", "Üretici rozeti yalnızca üretici beyanlı firmalara verilir");
    }
    const sub = org.pspSubMerchantKey
      ? { subMerchantKey: org.pspSubMerchantKey }
      : await integrations.psp.createSubMerchant({ orgId: org.id, legalName: org.legalName, taxId: org.taxId, iban: org.iban });
    await db
      .update(organizations)
      .set({
        verificationStatus: "VERIFIED",
        verificationMethod: body.method,
        manufacturerBadge: body.manufacturerBadge,
        platformFeeRateOverride: body.platformFeeRateOverride ?? null,
        pspSubMerchantKey: sub.subMerchantKey,
        verifiedAt: clock.now(),
        verifiedBy: req.user.userId,
      })
      .where(eq(organizations.id, id));
    await audit(db, req.user.userId, "VERIFY_SELLER", "organization", id, { ...body });
    return { ok: true, subMerchantKey: sub.subMerchantKey };
  });

  app.get("/admin/disputes", adminOnly, async () => disputeList(db));

  app.post<{ Params: { orderId: string } }>("/admin/disputes/:orderId/resolve", adminOnly, async (req) => {
    const body = z.object({ refundGross: z.number().int().min(0), note: z.string().min(3) }).parse(req.body);
    return resolveDispute(ctx, req.user, z.uuid().parse(req.params.orderId), body);
  });

  /** Operatör sinyalleri: hat durumları (SIM değişikliği, hat sahibi eşleşmesi) ve durdurulan işlemler */
  app.get("/admin/operator", adminOnly, async () => ({
    ...(await operatorOverview(db, integrations.operator, clock.now())),
    canSimulate: ctx.enableDevRoutes && integrations.operator instanceof MockOperatorSignals,
  }));

  /** Demo: bir kullanıcının hattında şimdi SIM değişikliği ya da arama yönlendirme olmuş gibi göster ya da geri al (yalnızca geliştirme, sahte operatörle) */
  app.post("/admin/operator/simule", adminOnly, async (req) => {
    if (!ctx.enableDevRoutes || !(integrations.operator instanceof MockOperatorSignals)) throw notFound("Uç");
    const body = z.object({ userId: z.uuid(), swapped: z.boolean().optional(), forwarding: z.boolean().optional() }).parse(req.body);
    const [u] = await db.select({ phone: users.phone }).from(users).where(eq(users.id, body.userId));
    const e164 = toE164(u?.phone);
    if (!e164) throw badRequest("NO_PHONE", "Kullanıcının cep telefonu yok");
    if (body.swapped !== undefined) integrations.operator.simulateSimSwap(e164, body.swapped ? clock.now() : null);
    if (body.forwarding !== undefined) integrations.operator.simulateForwarding(e164, body.forwarding);
    return { ok: true };
  });

  /** Vadeli alım portföyü: açık vadeler, yaklaşanlar, gecikenler, tahsilattakiler */
  app.get("/admin/vade", adminOnly, async () => ({ ...(await vadePortfolio(db, clock.now())), canSimulate: ctx.enableDevRoutes }));

  /** Hatırlatma ve gecikme işini şimdi çalıştır (normalde saatlik) */
  app.post("/admin/vade/calistir", adminOnly, async () => runVadeCollections(ctx));

  /** Demo: planın takvimini geri kaydırarak zamanı ileri sar, sonra işi çalıştır (yalnızca geliştirme) */
  app.post<{ Params: { id: string } }>("/admin/vade/:id/ileri-sar", adminOnly, async (req) => {
    if (!ctx.enableDevRoutes) throw notFound("Uç");
    const { days } = z.object({ days: z.number().int().min(1).max(120) }).parse(req.body);
    await shiftPlan(db, z.uuid().parse(req.params.id), days);
    return runVadeCollections(ctx);
  });

  /** Demo: finansman ortağından "geri ödeme alındı" bildirimi gelmiş gibi (yalnızca geliştirme) */
  app.post<{ Params: { id: string } }>("/admin/vade/:id/odendi", adminOnly, async (req) => {
    if (!ctx.enableDevRoutes) throw notFound("Uç");
    const id = z.uuid().parse(req.params.id);
    const [plan] = await db.select().from(vadePlans).where(eq(vadePlans.id, id));
    if (!plan) throw notFound("Vadeli alım");
    return handleRepayment(ctx, id, payoff(plan, clock.now()).total);
  });

  /** Kaçak (WhatsApp'a geçiş) sinyalleri: maskelenmiş mesajlar */
  app.get("/admin/leakage", adminOnly, async () => leakageList(db));
}
