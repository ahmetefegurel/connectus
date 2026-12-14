import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { requireOrgType } from "../../app";
import { AppError } from "../../lib/core";
import { priceCart } from "../trade/service";
import { buildVadeOffer } from "./offer";
import { buyerPlans, handleRepayment, startRepayment } from "./plans";

export { buyerHistory } from "./offer";

/**
 * Vadeli alım: sepet için teklif, alıcının vadeli alımları ve geri ödeme. Siparişin vadeli kurulması /checkout'ta
 * (trade/service createCheckout, `vade: { days }`).
 */
export async function vadeRoutes(app: FastifyInstance) {
  const ctx = app.ctx;
  const { db } = ctx;
  const buyer = { preHandler: requireOrgType("BUYER") };

  app.post("/vade/teklif", buyer, async (req) => {
    const body = z
      .object({ items: z.array(z.object({ variantId: z.uuid(), packs: z.number().int().positive() })).min(1).max(100) })
      .parse(req.body);
    const priced = await priceCart(db, body.items);
    return buildVadeOffer({ db, operator: ctx.integrations.operator, now: ctx.clock.now() }, req.user, priced);
  });

  app.get("/vade/planlar", buyer, async (req) => ({ ...(await buyerPlans(db, req.user.orgId, ctx.clock.now())), canSimulate: ctx.enableDevRoutes }));

  /** "Şimdi öde": finansman ortağından bu plana özel IBAN ve bugünkü kapama tutarı */
  app.post<{ Params: { id: string } }>("/vade/planlar/:id/odeme", buyer, async (req) => startRepayment(ctx, req.user, z.uuid().parse(req.params.id)));

  /** Finansman ortağı webhook'u (imzalı): geri ödeme alındı */
  app.post("/webhooks/finansman", async (req) => {
    const signature = req.headers["x-partner-signature"] as string | undefined;
    if (!ctx.integrations.financing.verifyWebhook(signature, JSON.stringify(req.body))) throw new AppError(401, "BAD_SIGNATURE", "Geçersiz imza");
    const body = z.object({ event: z.literal("repayment.succeeded"), planId: z.uuid(), amount: z.number().int() }).parse(req.body);
    return handleRepayment(ctx, body.planId, body.amount);
  });
}
