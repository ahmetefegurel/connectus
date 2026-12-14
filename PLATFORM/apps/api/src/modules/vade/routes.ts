import { and, eq, gte, inArray } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { requireOrgType } from "../../app";
import { checkouts, disputes, orders, organizations } from "../../db/schema";
import { latestChat, scoreOrder } from "../risk/service";
import { checkUserLine } from "../operator/signals";
import { priceCart } from "../trade/service";
import { vadeOffer, type BuyerHistory, type OrderForVade } from "./policy";

const YEAR = 365 * 86_400_000;

/** Alıcının son 12 aydaki ödeme ve sipariş geçmişi (vadeli alım limiti için) */
export async function buyerHistory(db: FastifyInstance["ctx"]["db"], orgId: string, now = new Date()): Promise<BuyerHistory> {
  const since = new Date(now.getTime() - YEAR);
  const [org] = await db.select({ verificationStatus: organizations.verificationStatus }).from(organizations).where(eq(organizations.id, orgId));
  const done = await db
    .select({ gross: orders.gross })
    .from(orders)
    .where(and(eq(orders.buyerOrgId, orgId), eq(orders.status, "COMPLETED"), gte(orders.createdAt, since)));
  const mine = await db.select({ id: orders.id }).from(orders).where(and(eq(orders.buyerOrgId, orgId), gte(orders.createdAt, since)));
  const disputed = mine.length ? await db.select({ id: disputes.id }).from(disputes).where(inArray(disputes.orderId, mine.map((o) => o.id))) : [];
  const unpaid = await db
    .select({ id: checkouts.id })
    .from(checkouts)
    .where(and(eq(checkouts.buyerOrgId, orgId), inArray(checkouts.status, ["EXPIRED", "FAILED"]), gte(checkouts.createdAt, since)));
  return {
    verified: org?.verificationStatus === "VERIFIED",
    completedOrders: done.length,
    completedVolume: done.reduce((s, o) => s + o.gross, 0),
    disputes: disputed.length,
    unpaidCheckouts: unpaid.length,
  };
}

/**
 * Vadeli alım teklifi: sepet için limit, açık vadeler ve satıcı başına karar. Sipariş riski risk modelinden gelir
 * (her satıcının sepetteki en büyük kalemi ve, rıza varsa, alıcının o satıcıyla son sohbeti).
 */
export async function vadeRoutes(app: FastifyInstance) {
  const { db } = app.ctx;

  app.post("/vade/teklif", { preHandler: requireOrgType("BUYER") }, async (req) => {
    const body = z
      .object({ items: z.array(z.object({ variantId: z.uuid(), packs: z.number().int().positive() })).min(1).max(100) })
      .parse(req.body);
    const priced = await priceCart(db, body.items);
    const history = await buyerHistory(db, req.user.orgId);
    const line = await checkUserLine(db, app.ctx.integrations.operator, req.user.userId, app.ctx.clock.now());
    history.line = { level: line.level, text: line.text };
    const forVade: OrderForVade[] = [];
    for (const g of priced.sellerGroups) {
      const main = [...g.lines].sort((a, b) => b.price.gross - a.price.gross)[0]!;
      const risk = await scoreOrder(db, {
        sellerOrgId: g.seller.id,
        productTitle: main.product.title,
        quantity: main.price.pieces,
        unitPrice: main.price.unitPrice,
        messages: await latestChat(db, { userId: req.user.userId, orgId: req.user.orgId }, g.seller.id),
      });
      forVade.push({
        sellerId: g.seller.id,
        sellerName: g.seller.legalName,
        gross: g.totals.gross,
        risk: { probability: risk.probability, level: risk.level, levelLabel: risk.levelLabel, baseRate: risk.baseRate, actions: risk.actions },
      });
    }
    return vadeOffer(history, forVade);
  });
}
