import { BUYER_PLANS, buyerPlanFor, MEMBERSHIP_PLANS, planFor, type MembershipTier } from "@tedarikhub/shared";
import { and, count, eq, gte, inArray, sql } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { requireOrgType } from "../../app";
import { orders, organizations, products, rfqQuotes, rfqs } from "../../db/schema";
import { AppError, audit, type DbOrTx } from "../../lib/core";

const planLimit = (msg: string) => new AppError(403, "PLAN_LIMIT", msg);

const monthStart = (d: Date) => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1));

/** Paket limitlerini kontrol eden yardımcılar (katalog ve RFQ rotalarından çağrılır). */
export async function assertCanPublish(db: DbOrTx, orgId: string, adding = 1) {
  const org = await db.query.organizations.findFirst({ where: eq(organizations.id, orgId) });
  const plan = planFor(org?.membershipTier);
  if (plan.maxActiveProducts == null) return;
  const [r] = await db.select({ n: count() }).from(products).where(and(eq(products.sellerOrgId, orgId), eq(products.status, "ACTIVE")));
  if ((r?.n ?? 0) + adding > plan.maxActiveProducts)
    throw planLimit(`${plan.name} paketinde en fazla ${plan.maxActiveProducts} ürün yayında olabilir. Daha fazlası için paketinizi yükseltin.`);
}

export async function assertCanQuote(db: DbOrTx, orgId: string, now: Date) {
  const org = await db.query.organizations.findFirst({ where: eq(organizations.id, orgId) });
  const plan = planFor(org?.membershipTier);
  if (plan.monthlyQuotes == null) return;
  const [r] = await db.select({ n: count() }).from(rfqQuotes).where(and(eq(rfqQuotes.sellerOrgId, orgId), gte(rfqQuotes.createdAt, monthStart(now))));
  if ((r?.n ?? 0) >= plan.monthlyQuotes)
    throw planLimit(`${plan.name} paketinde ayda ${plan.monthlyQuotes} teklif verebilirsiniz. Bu ayın hakkı doldu; paketinizi yükseltebilirsiniz.`);
}

export async function membershipRoutes(app: FastifyInstance) {
  const { db, clock } = app.ctx;
  /**
   * Ücretli paket ancak ödeme alınabiliyorsa açılır. Demo/geliştirmede (mock PSP) ücret tahsil edilmiş sayılır;
   * gerçek ortamda PSP abonelik entegrasyonu gelene kadar ücretli pakete geçiş kapalıdır (ücretsiz yükseltme açığı).
   */
  const assertPaymentAvailable = (paid: boolean) => {
    if (paid && !app.ctx.enableDevRoutes) {
      throw new AppError(503, "SUBSCRIPTION_PAYMENT_UNAVAILABLE", "Ücretli paketler ödeme altyapısı bağlanınca açılacak.");
    }
  };

  app.get("/membership/plans", async () => MEMBERSHIP_PLANS);

  app.get("/membership/me", { preHandler: requireOrgType("SELLER") }, async (req) => {
    const org = (await db.query.organizations.findFirst({ where: eq(organizations.id, req.user.orgId) }))!;
    const plan = planFor(org.membershipTier);
    const now = clock.now();
    const since30 = new Date(now.getTime() - 30 * 86_400_000);
    const [[active], [quotes], [sales]] = await Promise.all([
      db.select({ n: count() }).from(products).where(and(eq(products.sellerOrgId, org.id), eq(products.status, "ACTIVE"))),
      db.select({ n: count() }).from(rfqQuotes).where(and(eq(rfqQuotes.sellerOrgId, org.id), gte(rfqQuotes.createdAt, monthStart(now)))),
      db
        .select({ gross: sql<number>`coalesce(sum(${orders.gross}), 0)`.mapWith(Number), net: sql<number>`coalesce(sum(${orders.net}), 0)`.mapWith(Number) })
        .from(orders)
        .where(and(eq(orders.sellerOrgId, org.id), gte(orders.paidAt, since30), inArray(orders.status, ["PAID_HELD", "SHIPPED", "DELIVERED", "COMPLETED", "DISPUTED"]))),
    ]);
    const gross30 = sales?.gross ?? 0;
    const net30 = sales?.net ?? 0;
    // Son 30 günlük satışla her paketin aylık maliyeti: üyelik + güvenli ödeme bedeli (KDV hariç satış üzerinden)
    const compare = MEMBERSHIP_PLANS.map((p) => ({
      tier: p.tier,
      monthlyCost: p.monthlyPrice + Math.round((net30 * p.feeRateBps) / 10_000),
    }));
    return {
      tier: plan.tier,
      period: org.membershipPeriod,
      renewsAt: org.membershipRenewsAt,
      feeRateBps: org.platformFeeRateOverride ?? plan.feeRateBps,
      usage: {
        activeProducts: active?.n ?? 0,
        maxActiveProducts: plan.maxActiveProducts,
        quotesThisMonth: quotes?.n ?? 0,
        monthlyQuotes: plan.monthlyQuotes,
      },
      last30DaysGross: gross30,
      compare,
    };
  });

  app.post("/membership/subscribe", { preHandler: requireOrgType("SELLER") }, async (req) => {
    const body = z.object({ tier: z.enum(["BASLANGIC", "GUMUS", "ALTIN"]), period: z.enum(["MONTHLY", "YEARLY"]).default("MONTHLY") }).parse(req.body);
    const plan = planFor(body.tier as MembershipTier);
    const now = clock.now();
    assertPaymentAvailable(plan.monthlyPrice > 0);
    const renewsAt = plan.monthlyPrice === 0 ? null : new Date(now.getTime() + (body.period === "YEARLY" ? 365 : 30) * 86_400_000);
    // Demo: üyelik ücreti kayıtlı kartla tahsil edilmiş sayılır (gerçekte PSP abonelik API'si)
    const [u] = await db
      .update(organizations)
      .set({
        membershipTier: plan.tier,
        membershipPeriod: plan.monthlyPrice === 0 ? null : body.period,
        membershipRenewsAt: renewsAt,
        platformFeeRateOverride: plan.feeRateBps,
      })
      .where(eq(organizations.id, req.user.orgId))
      .returning();
    await audit(db, req.user.userId, "MEMBERSHIP_CHANGE", "organization", req.user.orgId, { tier: plan.tier, period: body.period });
    const charged = plan.monthlyPrice === 0 ? 0 : body.period === "YEARLY" ? plan.yearlyMonthlyPrice * 12 : plan.monthlyPrice;
    return { tier: u!.membershipTier, period: u!.membershipPeriod, renewsAt: u!.membershipRenewsAt, charged };
  });

  // ── Alıcı paketleri ──
  app.get("/buyer-membership/plans", async () => BUYER_PLANS);

  app.get("/buyer-membership/me", { preHandler: requireOrgType("BUYER") }, async (req) => {
    const org = (await db.query.organizations.findFirst({ where: eq(organizations.id, req.user.orgId) }))!;
    const plan = buyerPlanFor(org.membershipTier);
    const [open] = await db.select({ n: count() }).from(rfqs).where(and(eq(rfqs.buyerOrgId, org.id), eq(rfqs.status, "OPEN")));
    return {
      tier: plan.tier,
      period: org.membershipPeriod,
      renewsAt: org.membershipRenewsAt,
      usage: { activeRfqs: open?.n ?? 0, maxActiveRfqs: plan.maxActiveRfqs, teamUsers: plan.teamUsers, maxQuotesPerRfq: plan.maxQuotesPerRfq },
    };
  });

  app.post("/buyer-membership/subscribe", { preHandler: requireOrgType("BUYER") }, async (req) => {
    const body = z.object({ tier: z.enum(["BASLANGIC", "GUMUS", "ALTIN"]), period: z.enum(["MONTHLY", "YEARLY"]).default("MONTHLY") }).parse(req.body);
    const plan = buyerPlanFor(body.tier);
    const now = clock.now();
    const free = plan.monthlyPrice === 0;
    assertPaymentAvailable(!free);
    const renewsAt = free ? null : new Date(now.getTime() + (body.period === "YEARLY" ? 365 : 30) * 86_400_000);
    // Demo: ücret kayıtlı kartla tahsil edilmiş sayılır
    const [u] = await db
      .update(organizations)
      .set({ membershipTier: plan.tier, membershipPeriod: free ? null : body.period, membershipRenewsAt: renewsAt })
      .where(eq(organizations.id, req.user.orgId))
      .returning();
    await audit(db, req.user.userId, "MEMBERSHIP_CHANGE", "organization", req.user.orgId, { tier: plan.tier, period: body.period, side: "BUYER" });
    const charged = free ? 0 : body.period === "YEARLY" ? plan.yearlyMonthlyPrice * 12 : plan.monthlyPrice;
    return { tier: u!.membershipTier, period: u!.membershipPeriod, renewsAt: u!.membershipRenewsAt, charged };
  });
}
