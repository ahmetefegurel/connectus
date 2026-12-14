import type { FastifyInstance } from "fastify";
import { requireOrgType } from "../../app";
import { integrationLabels } from "../../integrations/profile";
import { recentNotifications } from "./service";

export async function notifyRoutes(app: FastifyInstance) {
  const ctx = app.ctx;

  /** Arayüzün "ödemeyi kim tutuyor, vadeyi kim karşılıyor, bildirim nereden gidiyor" metinleri için adlar (gizli bilgi yok) */
  app.get("/entegrasyonlar", async () => integrationLabels(ctx.integrations));

  /** Operasyon: son bildirimler */
  app.get("/admin/bildirimler", { preHandler: requireOrgType("PLATFORM") }, async () => ({
    channel: integrationLabels(ctx.integrations).notifier,
    ...(await recentNotifications(ctx)),
  }));
}
