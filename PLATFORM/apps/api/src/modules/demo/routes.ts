import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { requireOrgType } from "../../app";
import { organizations, users } from "../../db/schema";
import { eq } from "drizzle-orm";
import { badRequest, notFound } from "../../lib/core";
import { DEMO_ACCOUNTS } from "../../seed-data";
import { impactReport } from "./impact";
import { demoPointers, demoPrepared, DEMO_FRESH_BUYER, DEMO_LATE_BUYER, prepareJuryDemo } from "./prepare";

/** Jüri demosunda kullanılan hesaplar (kurgusal, yalnızca yerel geliştirme) */
export const JURY_ACCOUNTS = {
  alici: DEMO_ACCOUNTS.buyer,
  satici: DEMO_ACCOUNTS.seller1,
  aksesuar: DEMO_ACCOUNTS.seller2,
  atolye: DEMO_ACCOUNTS.seller3,
  gecikmis: DEMO_LATE_BUYER.email,
  yeni: DEMO_FRESH_BUYER.email,
  operasyon: DEMO_ACCOUNTS.admin,
} as const;

/** Etki ölçümü: operasyon ekibine açık, prod'da da çalışır */
export async function impactRoutes(app: FastifyInstance) {
  const { db, clock, integrations } = app.ctx;
  app.get("/admin/etki", { preHandler: requireOrgType("PLATFORM") }, async () => impactReport(db, integrations.operator, clock.now()));
}

/**
 * YALNIZCA GELİŞTİRME ORTAMI (ENABLE_DEV_ROUTES): jüri sunumu için demo verisini hazırlar ve kurgusal demo
 * hesapları arasında şifresiz geçiş sağlar. Prod'da kayıtlı değildir.
 */
export async function demoDevRoutes(app: FastifyInstance) {
  const db = app.ctx.db as Parameters<typeof prepareJuryDemo>[0];

  app.get("/dev/demo", async () => {
    const accounts = await Promise.all(
      Object.entries(JURY_ACCOUNTS).map(async ([key, email]) => {
        const u = await db.query.users.findFirst({ where: eq(users.email, email) });
        return { key, email, name: u?.fullName ?? null, exists: !!u };
      }),
    );
    return { prepared: await demoPrepared(db), accounts, ...(await demoPointers(db)) };
  });

  app.post("/dev/demo/hazirla", async () => prepareJuryDemo(db, app.ctx.integrations));

  app.post("/dev/demo/giris", async (req) => {
    const { account } = z.object({ account: z.string() }).parse(req.body);
    const email = JURY_ACCOUNTS[account as keyof typeof JURY_ACCOUNTS];
    if (!email) throw badRequest("DEMO_ACCOUNT", "Bilinmeyen demo hesabı");
    const u = await db.query.users.findFirst({ where: eq(users.email, email) });
    if (!u) throw notFound("Demo hesabı");
    const o = await db.query.organizations.findFirst({ where: eq(organizations.id, u.orgId) });
    if (!o) throw notFound("Firma");
    return { token: app.jwt.sign({ userId: u.id, orgId: o.id, orgType: o.type, role: u.role }), orgType: o.type };
  });
}
