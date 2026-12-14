import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { AppError } from "../../lib/core";
import { hasConsent } from "../consent/service";
import { requireOrgType } from "../../app";
import { priceCart } from "../trade/service";
import { buildVadeOffer } from "./offer";
import { buyerPlans, startRepayment } from "./plans";
import { operatorTrust, verifyNumber } from "../operator/trust";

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

  /** Operatör güven profili (açık rızayla): numara doğrulaması, hat süresi ve türü, hat sahibi */
  app.get("/vade/operator", buyer, async (req) => operatorTrust(db, ctx.integrations.operator, req.user, ctx.clock.now()));

  /** "Numaramı operatörle doğrula": rıza yoksa sorgu yapılmaz */
  app.post("/vade/operator/dogrula", buyer, async (req) => {
    if (!(await hasConsent(db, req.user.userId, "operator_kredi")))
      throw new AppError(403, "OPERATOR_CONSENT_REQUIRED", "Operatör sorgusu için önce açık rıza vermeniz gerekiyor.");
    const r = await verifyNumber(db, ctx.integrations.operator, req.user);
    return { ...r, trust: await operatorTrust(db, ctx.integrations.operator, req.user, ctx.clock.now()) };
  });
}
