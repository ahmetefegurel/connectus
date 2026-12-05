import { eq } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { checkouts, shipments } from "../../db/schema";
import { MockCarrier } from "../../integrations";
import { badRequest, notFound } from "../../lib/core";
import { autoReleaseDue, handlePaymentSucceeded, syncCarrierDeliveries } from "./service";

/**
 * YALNIZCA GELİŞTİRME ORTAMI: PSP ödeme sayfasını ve kargo teslimatını simüle eder.
 * Prod'da kayıtlı değildir (ENABLE_DEV_ROUTES).
 */
export async function devRoutes(app: FastifyInstance) {
  const ctx = app.ctx;

  /** Mock 3D Secure sayfasında "Öde" / havale geldi simülasyonu */
  app.post<{ Params: { checkoutId: string } }>("/dev/psp/complete/:checkoutId", async (req) => {
    const c = await ctx.db.query.checkouts.findFirst({
      where: eq(checkouts.id, z.uuid().parse(req.params.checkoutId)),
    });
    if (!c?.pspPaymentId) throw notFound("Ödeme");
    return handlePaymentSucceeded(ctx, c.pspPaymentId, c.total);
  });

  /** Kargo firmasından "teslim edildi" bilgisi gelmiş gibi yap, sonra senkron işini çalıştır */
  app.post<{ Params: { orderId: string } }>("/dev/carrier/deliver/:orderId", async (req) => {
    const s = await ctx.db.query.shipments.findFirst({
      where: eq(shipments.orderId, z.uuid().parse(req.params.orderId)),
    });
    if (!s?.trackingNumber) throw badRequest("NO_TRACKING", "Kargo takip numarası yok");
    if (!(ctx.integrations.carrier instanceof MockCarrier)) throw badRequest("NOT_MOCK", "Mock kargo değil");
    ctx.integrations.carrier.setStatus(s.carrierCode, s.trackingNumber, {
      status: "DELIVERED",
      deliveredAt: ctx.clock.now(),
      weightKg: "4.2",
      desi: "12",
    });
    return syncCarrierDeliveries(ctx);
  });

  app.post("/dev/jobs/auto-release", async () => autoReleaseDue(ctx));
}
