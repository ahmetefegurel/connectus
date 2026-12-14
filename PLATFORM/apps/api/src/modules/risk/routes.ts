import { eq } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { requireAuth } from "../../app";
import { tradeConversations } from "../../db/schema";
import { notFound } from "../../lib/core";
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
    return { ...explain(model, ctx), disclosure: DISCLOSURE };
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
}
