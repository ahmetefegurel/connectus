import { asc, eq } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { requireAuth } from "../../app";
import { conversations, messages, organizations, priceTiers, products, tradeConversations } from "../../db/schema";
import { forbidden, notFound } from "../../lib/core";
import { hasConsent, orgsWithConsent } from "../consent/service";
import { familyOf } from "../karne/vocab";
import { featuresAt, isLate, orderTime, type RiskRow } from "./features";
import { describe, explain } from "./model";
import { loadModel, loadRiskRows, loadValidation } from "./service";

const DISCLOSURE =
  "Risk skoru bu satıcıyla yapılan geçmiş siparişlerin sonucundan (iade, gecikme, platform dışı ödeme teklifi) ve bu sohbetin sipariş öncesi kısmından hesaplanır. Bir tahmindir, karar değildir; üyelik paketi skoru etkilemez.";

/**
 * Sipariş risk skoru (fintek: dolandırıcılık ve risk analizi): bir siparişin iade/itirazla ya da gecikmeyle bitme olasılığı,
 * nedenleri ve riski azaltacak adımlar. Model açıklanabilir lojistik regresyondur; ağırlıkları /risk/model ucunda açıktır.
 */
export async function riskRoutes(app: FastifyInstance) {
  const { db } = app.ctx;

  /** Henüz verilmemiş bir siparişi puanla (alıcı sipariş vermeden önce) */
  app.post("/risk/siparis", { preHandler: requireAuth }, async (req) => {
    const body = z
      .object({
        sellerOrgId: z.uuid(),
        productTitle: z.string().trim().min(2).max(200),
        quantity: z.number().int().positive().max(10_000_000),
        /** Birim fiyat, kuruş */
        unitPrice: z.number().int().nonnegative(),
        promisedDays: z.number().int().positive().max(365).optional(),
        messages: z
          .array(z.object({ from: z.enum(["buyer", "seller"]), text: z.string().max(2000), at: z.number().nonnegative().optional() }))
          .max(200)
          .default([]),
      })
      .parse(req.body);
    const { model, rows } = await loadModel(db);
    const target = {
      sellerOrgId: body.sellerOrgId,
      family: familyOf(body.productTitle) ?? "",
      productTitle: body.productTitle,
      quantity: body.quantity,
      unitPrice: body.unitPrice,
      messages: body.messages.map((m, i) => ({ from: m.from, text: m.text, at: m.at ?? i })),
      facts: { ordered: false, promisedDays: body.promisedDays ?? null, deliveredDays: null, returned: false },
    };
    const ctx = featuresAt(target, rows, Date.now());
    return { ...explain(model, ctx, { chat: body.messages.length > 0 }), disclosure: DISCLOSURE };
  });

  /** Geçmiş bir sipariş: sipariş verilirken model ne derdi, sonra ne oldu (demo ve denetim için) */
  app.get<{ Params: { id: string } }>("/risk/sohbet/:id", { preHandler: requireAuth }, async (req) => {
    const id = z.uuid().parse(req.params.id);
    const [exists] = await db.select({ id: tradeConversations.id }).from(tradeConversations).where(eq(tradeConversations.id, id));
    if (!exists) throw notFound("Sohbet");
    const { model, rows } = await loadModel(db);
    const row = rows.find((r) => r.id === id) as RiskRow | undefined;
    if (!row) throw notFound("Sohbet");
    if (!row.facts.ordered) return { ordered: false };
    const at = orderTime(row);
    return {
      ordered: true,
      orderedAt: new Date(at).toISOString(),
      ...explain(model, featuresAt(row, rows, at)),
      actual: { returned: row.facts.returned, late: isLate(row), delivered: row.facts.deliveredDays != null },
      note: "Canlı model tüm geçmişle eğitildiği için bu sipariş eğitim setinde olabilir; bağımsız ölçüm için /risk/dogrulama ucuna bakın.",
      disclosure: DISCLOSURE,
    };
  });

  /** Şeffaflık: modelin ağırlıkları */
  app.get("/risk/model", { preHandler: requireAuth }, async () => {
    const { model } = await loadModel(db);
    return { trainedOn: model.trainedOn, baseRate: Math.round(model.baseRate * 1000) / 1000, heads: describe(model), disclosure: DISCLOSURE };
  });

  /** Zaman bölmeli doğrulama: eski siparişlerle eğit, yenileri tahmin et; karne ve ortalamayla karşılaştır */
  app.get("/risk/dogrulama", { preHandler: requireAuth }, async () => ({ ...(await loadValidation(db)), conversations: (await loadRiskRows(db)).length }));

  /**
   * Canlı sohbette sipariş riski (yalnızca alıcıya): "şimdi sipariş versem ne olur?". Sohbetin şu ana kadarki mesajları,
   * satıcının geçmişi ve alıcının yazdığı adet/fiyat/terminle puanlanır. Yazışma analizi karnedeki gibi iki tarafın rızasına bağlı.
   */
  app.get<{ Params: { id: string }; Querystring: Record<string, string | undefined> }>("/conversations/:id/risk", { preHandler: requireAuth }, async (req) => {
    const convId = z.uuid().parse(req.params.id);
    const q = z
      .object({
        adet: z.coerce.number().int().positive().max(10_000_000).optional(),
        /** Birim fiyat, kuruş */
        fiyat: z.coerce.number().int().positive().optional(),
        termin: z.coerce.number().int().positive().max(365).optional(),
      })
      .parse(req.query);
    const [conv] = await db
      .select({
        id: conversations.id,
        buyerOrgId: conversations.buyerOrgId,
        sellerOrgId: conversations.sellerOrgId,
        productId: conversations.productId,
        productTitle: products.title,
        piecesPerPack: products.piecesPerPack,
        moqPacks: products.moqPacks,
        sellerName: organizations.legalName,
      })
      .from(conversations)
      .innerJoin(organizations, eq(conversations.sellerOrgId, organizations.id))
      .leftJoin(products, eq(conversations.productId, products.id))
      .where(eq(conversations.id, convId));
    if (!conv) throw notFound("Sohbet");
    if (conv.buyerOrgId !== req.user.orgId && conv.sellerOrgId !== req.user.orgId) throw forbidden();
    if (conv.buyerOrgId !== req.user.orgId) return { available: false };
    const [mine, sellerOk] = await Promise.all([hasConsent(db, req.user.userId, "sohbet_analizi"), orgsWithConsent(db, "sohbet_analizi", [conv.sellerOrgId])]);
    if (!mine || !sellerOk.has(conv.sellerOrgId)) return { available: false, consent: { mine, other: sellerOk.has(conv.sellerOrgId) } };

    // Alıcı adet/fiyat yazmadıysa ürünün en düşük kademesi ve en az sipariş adedi varsayılır (yanıtta "assumed" olarak döner)
    const tiers = conv.productId ? await db.select({ minPacks: priceTiers.minPacks, unitPrice: priceTiers.unitPrice }).from(priceTiers).where(eq(priceTiers.productId, conv.productId)).orderBy(asc(priceTiers.minPacks)) : [];
    const defaultQty = conv.moqPacks && conv.piecesPerPack ? conv.moqPacks * conv.piecesPerPack : null;
    const quantity = q.adet ?? defaultQty;
    const unitPrice = q.fiyat ?? tiers[0]?.unitPrice ?? null;
    const input = { quantity, unitPrice, promisedDays: q.termin ?? null, assumed: { quantity: q.adet == null, unitPrice: q.fiyat == null, promisedDays: q.termin == null } };
    if (!conv.productTitle || quantity == null || unitPrice == null) return { available: true, needsInput: true, seller: conv.sellerName, input };

    const msgs = await db.select({ senderOrgId: messages.senderOrgId, body: messages.body, createdAt: messages.createdAt }).from(messages).where(eq(messages.conversationId, conv.id)).orderBy(asc(messages.createdAt));
    const t0 = msgs[0]?.createdAt.getTime() ?? Date.now();
    const { model, rows } = await loadModel(db);
    const target = {
      sellerOrgId: conv.sellerOrgId,
      family: familyOf(conv.productTitle) ?? "",
      productTitle: conv.productTitle,
      quantity,
      unitPrice,
      messages: msgs.map((m) => ({ from: (m.senderOrgId === conv.sellerOrgId ? "seller" : "buyer") as "seller" | "buyer", at: Math.round((m.createdAt.getTime() - t0) / 60_000), text: m.body })),
      facts: { ordered: false, promisedDays: q.termin ?? null, deliveredDays: null, returned: false },
    };
    return { available: true, needsInput: false, seller: conv.sellerName, input, ...explain(model, featuresAt(target, rows, Date.now()), { chat: msgs.length > 0 }), disclosure: DISCLOSURE };
  });
}
