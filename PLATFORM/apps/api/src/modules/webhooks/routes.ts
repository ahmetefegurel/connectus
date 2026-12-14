import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import { AppError } from "../../lib/core";
import { handlePaymentSucceeded } from "../trade/service";
import { handleRepayment } from "../vade/plans";

/**
 * Dış kurumların bildirimleri (ödeme kuruluşu, finansman ortağı).
 *
 * İmza ağdan gelen ham gövdeye atıldığı için bu kapsamda JSON ayrıştırıcı ham metni de saklar. Kapsam bu eklentiyle
 * sınırlı (Fastify kapsüllemesi): diğer uçların gövde işleyişi değişmez.
 */
export async function webhookRoutes(app: FastifyInstance) {
  const ctx = app.ctx;
  const raw = new WeakMap<FastifyRequest, string>();

  app.removeContentTypeParser("application/json");
  app.addContentTypeParser("application/json", { parseAs: "string" }, (req, body, done) => {
    const text = typeof body === "string" ? body : body.toString("utf8");
    raw.set(req, text);
    try {
      done(null, text.length ? JSON.parse(text) : {});
    } catch {
      done(new AppError(400, "INVALID_JSON", "Gövde geçerli JSON değil"), undefined);
    }
  });

  const verify = (req: FastifyRequest, header: string, check: (sig: string | undefined, body: string) => boolean) => {
    const sig = req.headers[header];
    if (!check(typeof sig === "string" ? sig : undefined, raw.get(req) ?? "")) throw new AppError(401, "BAD_SIGNATURE", "Geçersiz imza");
  };

  /** Ödeme kuruluşu: ödeme alındı (kart onayı ya da havale eşleşmesi) */
  app.post("/webhooks/psp", async (req) => {
    verify(req, "x-psp-signature", (s, b) => ctx.integrations.psp.verifyWebhook(s, b));
    const body = z
      .object({ event: z.literal("payment.succeeded"), pspPaymentId: z.string(), amount: z.number().int() })
      .parse(req.body);
    return handlePaymentSucceeded(ctx, body.pspPaymentId, body.amount);
  });

  /** Finansman ortağı: vadeli alımın geri ödemesi alındı */
  app.post("/webhooks/finansman", async (req) => {
    verify(req, "x-partner-signature", (s, b) => ctx.integrations.financing.verifyWebhook(s, b));
    const body = z.object({ event: z.literal("repayment.succeeded"), planId: z.uuid(), amount: z.number().int() }).parse(req.body);
    return handleRepayment(ctx, body.planId, body.amount);
  });
}
