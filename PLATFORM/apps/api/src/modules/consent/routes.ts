import { CONSENT_KINDS, CONSENTS, LEGAL_VERSION, type ConsentKind } from "@tedarikhub/shared";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { requireAuth } from "../../app";
import { AppError } from "../../lib/core";
import { consentHistory, currentConsents, recordConsent } from "./service";

/** Gizlilik ve izinler: güncel onaylar, geçmiş, isteğe bağlı rızaları verme / geri alma */
export async function consentRoutes(app: FastifyInstance) {
  const { db } = app.ctx;

  app.get("/account/consents", { preHandler: requireAuth }, async (req) => {
    const [state, history] = await Promise.all([currentConsents(db, req.user.userId), consentHistory(db, req.user.userId)]);
    return {
      version: LEGAL_VERSION,
      items: CONSENT_KINDS.map((k) => {
        const s = state[k];
        return {
          ...CONSENTS[k],
          granted: s?.granted ?? false,
          at: s?.at ?? null,
          version: s?.version ?? null,
          /** Onay eski metin sürümüne verilmiş: yeniden gösterilmeli */
          outdated: !!s?.granted && s.version !== LEGAL_VERSION,
        };
      }),
      history,
    };
  });

  app.put("/account/consents", { preHandler: requireAuth }, async (req) => {
    const body = z
      .object({ kind: z.enum(CONSENT_KINDS), granted: z.boolean(), channel: z.enum(["ayarlar", "ai_istemi"]).default("ayarlar") })
      .parse(req.body);
    const info = CONSENTS[body.kind as ConsentKind];
    if (info.required && !body.granted)
      throw new AppError(400, "CONSENT_REQUIRED_KIND", `${info.title} üyeliğin şartıdır, ayrıca geri alınamaz. Üyeliğinizi kapatmak için bize yazın.`);
    await recordConsent(db, { userId: req.user.userId, orgId: req.user.orgId, kind: body.kind, granted: body.granted, channel: body.channel, ip: req.ip });
    return { ok: true, kind: body.kind, granted: body.granted };
  });
}
