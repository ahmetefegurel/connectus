import { membershipRoutes } from "./modules/membership/routes";
import { requestScope } from "./modules/consent/gate";
import { consentRoutes } from "./modules/consent/routes";
import cors from "@fastify/cors";
import jwt from "@fastify/jwt";
import { DEFAULT_FEE_CONFIG, type FeeConfig } from "@tedarikhub/shared";
import Fastify, { type FastifyReply, type FastifyRequest } from "fastify";
import { ZodError } from "zod";
import { registerSecurity } from "./lib/security";
import type { Db } from "./db/client";
import type { Integrations } from "./integrations";
import { aiRoutes } from "./modules/ai/routes";
import type { Llm } from "./modules/ai/llm";
import { AppError, forbidden, systemClock, type Clock } from "./lib/core";
import { adminRoutes } from "./modules/admin/routes";
import { catalogRoutes } from "./modules/catalog/routes";
import { connectusRoutes } from "./modules/connectus/routes";
import { identityRoutes } from "./modules/identity/routes";
import { messagingRoutes } from "./modules/messaging/routes";
import { reviewRoutes } from "./modules/reviews/routes";
import { rfqRoutes } from "./modules/rfq/routes";
import { financeRoutes } from "./modules/finance/routes";
import { pnlRoutes } from "./modules/finance/pnl";
import { mediaRoutes } from "./modules/catalog-import/media";
import { catalogImportRoutes } from "./modules/catalog-import/routes";
import { karneRoutes } from "./modules/karne/routes";
import { riskRoutes } from "./modules/risk/routes";
import { vadeRoutes } from "./modules/vade/routes";
import { devRoutes } from "./modules/trade/dev-routes";
import { demoDevRoutes, impactRoutes } from "./modules/demo/routes";
import { notifyRoutes } from "./modules/notify/routes";
import { webhookRoutes } from "./modules/webhooks/routes";
import { tradeRoutes } from "./modules/trade/routes";

export interface AuthUser {
  userId: string;
  orgId: string;
  orgType: "BUYER" | "SELLER" | "PLATFORM";
  role: "OWNER" | "STAFF" | "ADMIN";
}

declare module "@fastify/jwt" {
  interface FastifyJWT {
    payload: AuthUser;
    user: AuthUser;
  }
}

export interface AppContext {
  db: Db;
  integrations: Integrations;
  clock: Clock;
  feeConfig: FeeConfig;
  enableDevRoutes: boolean;
  /** null: AI yapılandırılmamış; AI uçları 503 döner, mesaj kaçak sınıflandırması atlanır */
  llm: Llm | null;
}

declare module "fastify" {
  interface FastifyInstance {
    ctx: AppContext;
  }
}

export async function buildApp(opts: {
  db: Db;
  integrations: Integrations;
  jwtSecret: string;
  clock?: Clock;
  feeConfig?: FeeConfig;
  enableDevRoutes?: boolean;
  logger?: boolean;
  llm?: Llm | null;
  /** İstek sınırlama (main.ts açar; testler kendi kuralını sınar) */
  rateLimit?: boolean;
  production?: boolean;
  /** İzinli tarayıcı kökenleri; boşsa geliştirmede hepsi, prod'da hiçbiri */
  corsOrigins?: string[];
  trustProxy?: boolean;
}) {
  const app = Fastify({ logger: opts.logger ?? false, trustProxy: opts.trustProxy ?? false });
  app.decorate("ctx", {
    db: opts.db,
    integrations: opts.integrations,
    clock: opts.clock ?? systemClock,
    feeConfig: opts.feeConfig ?? DEFAULT_FEE_CONFIG,
    enableDevRoutes: opts.enableDevRoutes ?? false,
    llm: opts.llm ?? null,
  } satisfies AppContext);

  // @fastify/cors varsayılanı yalnızca GET/HEAD/POST; PUT/PATCH/DELETE de tarayıcıdan çağrılıyor
  // Belirteç çerezde değil Authorization başlığında taşındığı için CSRF yüzeyi yok; yine de prod'da yalnızca kendi sitemiz
  const origins = opts.corsOrigins ?? [];
  await app.register(cors, {
    origin: origins.length ? origins : !opts.production,
    methods: ["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
  });
  // Algoritma sabit: başlıkta "none" ya da başka algoritma ile gelen belirteç reddedilir
  await app.register(jwt, { secret: opts.jwtSecret, sign: { expiresIn: "7d", algorithm: "HS256" }, verify: { algorithms: ["HS256"] } });
  registerSecurity(app, { rateLimit: opts.rateLimit ?? false, production: opts.production ?? false });

  app.setErrorHandler((err, _req, reply) => {
    if (err instanceof ZodError) {
      return reply.status(400).send({
        code: "VALIDATION_ERROR",
        message: err.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; "),
      });
    }
    if (err instanceof AppError) {
      return reply.status(err.statusCode).send({ code: err.code, message: err.message });
    }
    const e = err as { statusCode?: number; message?: string };
    if (e.statusCode && e.statusCode < 500) {
      return reply.status(e.statusCode).send({ code: "REQUEST_ERROR", message: e.message });
    }
    app.log.error(err);
    return reply.status(500).send({ code: "INTERNAL", message: "Beklenmeyen bir hata oluştu" });
  });

  // Her istek kendi kapsamında: yapay zekâ çağrıları kimin adına yapıldığını buradan okur (açık rıza kontrolü)
  app.addHook("onRequest", (req, _reply, done) => requestScope.run({ req, db: opts.db }, done));

  app.get("/health", async () => ({ ok: true }));

  await app.register(identityRoutes);
  await app.register(catalogRoutes);
  await app.register(tradeRoutes);
  await app.register(messagingRoutes);
  await app.register(adminRoutes);
  await app.register(aiRoutes);
  await app.register(reviewRoutes);
  await app.register(financeRoutes);
  await app.register(pnlRoutes);
  await app.register(catalogImportRoutes);
  await app.register(mediaRoutes);
  await app.register(karneRoutes);
  await app.register(riskRoutes);
  await app.register(vadeRoutes);
  await app.register(rfqRoutes);
  await app.register(membershipRoutes);
  await app.register(connectusRoutes);
  await app.register(consentRoutes);
  await app.register(impactRoutes);
  await app.register(notifyRoutes);
  await app.register(webhookRoutes);
  if (opts.enableDevRoutes) {
    await app.register(devRoutes);
    await app.register(demoDevRoutes);
  }

  return app;
}

// ── Yetkilendirme yardımcıları ──
export async function requireAuth(req: FastifyRequest, _reply: FastifyReply) {
  try {
    await req.jwtVerify();
  } catch {
    throw new AppError(401, "UNAUTHORIZED", "Oturum açmanız gerekiyor");
  }
}

export function requireOrgType(...types: AuthUser["orgType"][]) {
  return async (req: FastifyRequest, reply: FastifyReply) => {
    await requireAuth(req, reply);
    if (!types.includes(req.user.orgType)) throw forbidden();
  };
}
