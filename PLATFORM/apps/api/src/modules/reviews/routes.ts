import { and, count, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { requireOrgType } from "../../app";
import { orderItems, orders, organizations, products, reviews } from "../../db/schema";
import { badRequest, conflict, forbidden, notFound } from "../../lib/core";

/**
 * Değerlendirme sistemi ve satıcı mağaza profili.
 * Yalnızca tamamlanmış siparişler değerlendirilebilir (sahte yorumu önler: her yorum gerçek bir ödemeye bağlı).
 */
const reviewInput = z.object({
  ratingQuality: z.number().int().min(1).max(5),
  ratingService: z.number().int().min(1).max(5),
  ratingDelivery: z.number().int().min(1).max(5),
  comment: z.string().trim().max(1000).optional(),
});

const avg = (r: { ratingQuality: number; ratingService: number; ratingDelivery: number }) =>
  Math.round(((r.ratingQuality + r.ratingService + r.ratingDelivery) / 3) * 10) / 10;

/** "Ayşe Yılmaz Butik" → "A*** Y*** B***" */
export const maskName = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 3)
    .map((w) => `${w[0]}***`)
    .join(" ");

export async function reviewRoutes(app: FastifyInstance) {
  const { db, clock } = app.ctx;

  async function hydrate(rows: (typeof reviews.$inferSelect)[], side: "buyer" | "seller" | "public") {
    if (!rows.length) return [];
    const orgIds = [...new Set(rows.flatMap((r) => [r.buyerOrgId, r.sellerOrgId]))];
    const productIds = [...new Set(rows.map((r) => r.productId).filter((x): x is string => !!x))];
    const orderIds = rows.map((r) => r.orderId).filter((x): x is string => !!x);
    const [orgs, prods, ords] = await Promise.all([
      db.select({ id: organizations.id, legalName: organizations.legalName, city: organizations.city }).from(organizations).where(inArray(organizations.id, orgIds)),
      productIds.length ? db.select({ id: products.id, title: products.title }).from(products).where(inArray(products.id, productIds)) : [],
      orderIds.length ? db.select({ id: orders.id, orderNo: orders.orderNo }).from(orders).where(inArray(orders.id, orderIds)) : [],
    ]);
    return rows.map((r) => {
      const buyer = orgs.find((o) => o.id === r.buyerOrgId);
      const seller = orgs.find((o) => o.id === r.sellerOrgId);
      return {
        id: r.id,
        orderId: r.orderId,
        orderNo: ords.find((o) => o.id === r.orderId)?.orderNo ?? null,
        seller: seller ? { id: seller.id, legalName: seller.legalName } : null,
        buyer: side === "buyer" ? null : buyer ? { legalName: maskName(buyer.legalName), city: buyer.city } : null,
        product: prods.find((p) => p.id === r.productId) ?? null,
        ratingQuality: r.ratingQuality,
        ratingService: r.ratingService,
        ratingDelivery: r.ratingDelivery,
        rating: avg(r),
        comment: r.comment,
        sellerReply: r.sellerReply,
        sellerRepliedAt: r.sellerRepliedAt,
        createdAt: r.createdAt,
        verifiedPurchase: !!r.orderId,
      };
    });
  }

  // ── Alıcı ──
  app.post<{ Params: { id: string } }>("/orders/:id/review", { preHandler: requireOrgType("BUYER") }, async (req, reply) => {
    const orderId = z.uuid().parse(req.params.id);
    const body = reviewInput.parse(req.body);
    const order = await db.query.orders.findFirst({ where: eq(orders.id, orderId) });
    if (!order) throw notFound("Sipariş");
    if (order.buyerOrgId !== req.user.orgId) throw forbidden();
    if (order.status !== "COMPLETED") throw badRequest("ORDER_NOT_COMPLETED", "Yalnızca tamamlanan siparişler değerlendirilebilir");
    const existing = await db.query.reviews.findFirst({ where: eq(reviews.orderId, orderId) });
    if (existing) throw conflict("ALREADY_REVIEWED", "Bu siparişi zaten değerlendirdiniz");
    const [first] = await db.select({ productId: orderItems.productId }).from(orderItems).where(eq(orderItems.orderId, orderId)).limit(1);
    const [created] = await db
      .insert(reviews)
      .values({ orderId, buyerOrgId: order.buyerOrgId, sellerOrgId: order.sellerOrgId, productId: first?.productId ?? null, ...body, comment: body.comment || null })
      .returning();
    return reply.status(201).send((await hydrate([created!], "buyer"))[0]);
  });

  app.get("/reviews/mine", { preHandler: requireOrgType("BUYER") }, async (req) => {
    const rows = await db.select().from(reviews).where(eq(reviews.buyerOrgId, req.user.orgId)).orderBy(desc(reviews.createdAt));
    return hydrate(rows, "buyer");
  });

  app.get("/reviews/pending", { preHandler: requireOrgType("BUYER") }, async (req) => {
    const rows = await db
      .select({ orderId: orders.id, orderNo: orders.orderNo, completedAt: orders.completedAt, sellerId: organizations.id, sellerName: organizations.legalName })
      .from(orders)
      .innerJoin(organizations, eq(orders.sellerOrgId, organizations.id))
      .leftJoin(reviews, eq(reviews.orderId, orders.id))
      .where(and(eq(orders.buyerOrgId, req.user.orgId), eq(orders.status, "COMPLETED"), isNull(reviews.id)))
      .orderBy(desc(orders.completedAt));
    const items = rows.length
      ? await db
          .select({ orderId: orderItems.orderId, productId: orderItems.productId, title: orderItems.titleSnapshot })
          .from(orderItems)
          .where(inArray(orderItems.orderId, rows.map((r) => r.orderId)))
      : [];
    return rows.map((r) => {
      const it = items.find((i) => i.orderId === r.orderId);
      return {
        orderId: r.orderId,
        orderNo: r.orderNo,
        completedAt: r.completedAt,
        seller: { id: r.sellerId, legalName: r.sellerName },
        firstProduct: it ? { id: it.productId, title: it.title } : null,
      };
    });
  });

  // ── Satıcı ──
  app.get("/reviews/received", { preHandler: requireOrgType("SELLER") }, async (req) => {
    const rows = await db.select().from(reviews).where(eq(reviews.sellerOrgId, req.user.orgId)).orderBy(desc(reviews.createdAt));
    return hydrate(rows, "seller");
  });

  app.post<{ Params: { id: string } }>("/reviews/:id/reply", { preHandler: requireOrgType("SELLER") }, async (req) => {
    const id = z.uuid().parse(req.params.id);
    const { reply } = z.object({ reply: z.string().trim().min(2).max(1000) }).parse(req.body);
    const r = await db.query.reviews.findFirst({ where: eq(reviews.id, id) });
    if (!r) throw notFound("Değerlendirme");
    if (r.sellerOrgId !== req.user.orgId) throw forbidden();
    if (r.sellerReply) throw conflict("ALREADY_REPLIED", "Bu değerlendirmeye zaten cevap verdiniz");
    const [u] = await db.update(reviews).set({ sellerReply: reply, sellerRepliedAt: clock.now() }).where(eq(reviews.id, id)).returning();
    return (await hydrate([u!], "seller"))[0];
  });

  // ── Herkese açık ──
  async function stats(sellerId: string) {
    const [agg] = await db
      .select({
        n: count(reviews.id),
        q: sql<number>`coalesce(avg(${reviews.ratingQuality}), 0)`.mapWith(Number),
        s: sql<number>`coalesce(avg(${reviews.ratingService}), 0)`.mapWith(Number),
        d: sql<number>`coalesce(avg(${reviews.ratingDelivery}), 0)`.mapWith(Number),
      })
      .from(reviews)
      .where(eq(reviews.sellerOrgId, sellerId));
    const r1 = (x: number) => Math.round(x * 10) / 10;
    const n = agg?.n ?? 0;
    return {
      reviewCount: n,
      ratingAvg: n ? r1(((agg!.q + agg!.s + agg!.d) / 3)) : null,
      ratingQuality: n ? r1(agg!.q) : null,
      ratingService: n ? r1(agg!.s) : null,
      ratingDelivery: n ? r1(agg!.d) : null,
    };
  }

  app.get<{ Params: { id: string } }>("/sellers/:id/profile", async (req) => {
    const id = z.uuid().parse(req.params.id);
    const s = await db.query.organizations.findFirst({ where: eq(organizations.id, id) });
    if (!s || s.type !== "SELLER" || s.verificationStatus !== "VERIFIED") throw notFound("Satıcı");
    const [pc] = await db
      .select({ n: count(products.id) })
      .from(products)
      .where(and(eq(products.sellerOrgId, id), eq(products.status, "ACTIVE")));
    return {
      id: s.id,
      legalName: s.legalName,
      city: s.city,
      district: s.district,
      sellerKind: s.sellerKind,
      manufacturerBadge: s.manufacturerBadge,
      membershipTier: s.membershipTier,
      verificationMethod: s.verificationMethod,
      verifiedAt: s.verifiedAt,
      profile: s.profile ?? {},
      stats: {
        ...(await stats(id)),
        completedOrderCount: s.completedOrderCount,
        productCount: pc?.n ?? 0,
        memberSince: s.createdAt,
        responseRate: s.responseRateBps != null ? s.responseRateBps / 100 : null,
        onTimeRate: s.onTimeRateBps != null ? s.onTimeRateBps / 100 : null,
        avgResponseMinutes: s.avgResponseMinutes,
      },
    };
  });

  app.get<{ Params: { id: string } }>("/sellers/:id/reviews", async (req) => {
    const id = z.uuid().parse(req.params.id);
    const rows = await db.select().from(reviews).where(eq(reviews.sellerOrgId, id)).orderBy(desc(reviews.createdAt)).limit(50);
    return hydrate(rows, "public");
  });

  app.get<{ Params: { id: string } }>("/products/:id/reviews", async (req) => {
    const id = z.uuid().parse(req.params.id);
    const rows = await db.select().from(reviews).where(eq(reviews.productId, id)).orderBy(desc(reviews.createdAt)).limit(30);
    const p = await db.query.products.findFirst({ where: eq(products.id, id) });
    return { items: await hydrate(rows, "public"), seller: p ? await stats(p.sellerOrgId) : null };
  });

}
