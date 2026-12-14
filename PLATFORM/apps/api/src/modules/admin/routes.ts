import { and, desc, eq } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { requireOrgType } from "../../app";
import { disputes, messages, orders, organizations, orgAiDocuments, orgDocuments } from "../../db/schema";
import { withFraud } from "../docs/fraud";
import { audit, badRequest, notFound } from "../../lib/core";
import { resolveDispute } from "../trade/service";

/** Operasyon / back-office (Karar 14, 15, 17). */
export async function adminRoutes(app: FastifyInstance) {
  const ctx = app.ctx;
  const { db, integrations, clock } = ctx;
  const adminOnly = { preHandler: requireOrgType("PLATFORM") };

  app.get("/admin/sellers", adminOnly, async (req) => {
    const q = z.object({ status: z.enum(["PENDING", "VERIFIED", "REJECTED"]).optional() }).parse(req.query);
    const rows = await db
      .select()
      .from(organizations)
      .where(
        q.status
          ? and(eq(organizations.type, "SELLER"), eq(organizations.verificationStatus, q.status))
          : eq(organizations.type, "SELLER"),
      )
      .orderBy(desc(organizations.createdAt));
    return rows;
  });

  /** Belge sahteciliği kuyruğu: şüpheli ya da yüksek şüpheli AI belgeleri, en riskliler önce. */
  app.get("/admin/doc-fraud", adminOnly, async () => {
    const rows = await db
      .select({ doc: orgAiDocuments, orgName: organizations.legalName })
      .from(orgAiDocuments)
      .innerJoin(organizations, eq(organizations.id, orgAiDocuments.orgId))
      .orderBy(desc(orgAiDocuments.createdAt));
    const names = new Map(rows.map((r) => [r.doc.orgId, r.orgName]));
    const docs = await withFraud(db, rows.map((r) => r.doc));
    const order = { yuksek: 0, supheli: 1, temiz: 2 } as const;
    const flagged = docs
      .filter((d) => d.fraud.level !== "temiz")
      .sort((a, b) => order[a.fraud.level] - order[b.fraud.level])
      .map((d) => ({
        id: d.id,
        orgId: d.orgId,
        orgName: names.get(d.orgId) ?? "",
        docType: d.docType,
        fileName: d.fileName,
        documentNo: (d.extract.documentNo as string | null) ?? null,
        issuer: (d.extract.issuer as string | null) ?? null,
        validUntil: (d.extract.validUntil as string | null) ?? null,
        verdict: d.consistency.verdict,
        source: d.source,
        createdAt: d.createdAt,
        fraud: { level: d.fraud.level, rules: d.fraud.rules, summary: d.fraud.summary },
        sharedWith: [...new Set([...d.fraud.peers.sameFile, ...d.fraud.peers.sameNumber])].map((id) => names.get(id) ?? id),
      }));
    return { total: docs.length, flagged };
  });

  app.get<{ Params: { id: string } }>("/admin/sellers/:id/documents", adminOnly, async (req) =>
    db.select().from(orgDocuments).where(eq(orgDocuments.orgId, z.uuid().parse(req.params.id))),
  );

  /**
   * Karar 15: İstanbul pilotunda saha ekibi fiziksel dükkan doğrulaması, diğer illerde
   * belge + görüntülü görüşme. Onayla birlikte PSP alt üye işyeri kaydı açılır.
   */
  app.post<{ Params: { id: string } }>("/admin/sellers/:id/verify", adminOnly, async (req) => {
    const body = z
      .discriminatedUnion("approve", [
        z.object({
          approve: z.literal(true),
          method: z.enum(["FIELD_VISIT", "VIDEO_CALL"]),
          manufacturerBadge: z.boolean().default(false),
          platformFeeRateOverride: z.number().int().min(0).max(1000).optional(),
        }),
        z.object({ approve: z.literal(false), reason: z.string().min(3) }),
      ])
      .parse(req.body);
    const id = z.uuid().parse(req.params.id);
    const org = await db.query.organizations.findFirst({ where: eq(organizations.id, id) });
    if (!org || org.type !== "SELLER") throw notFound("Satıcı");

    if (!body.approve) {
      await db
        .update(organizations)
        .set({ verificationStatus: "REJECTED", rejectionReason: body.reason })
        .where(eq(organizations.id, id));
      await audit(db, req.user.userId, "REJECT_SELLER", "organization", id, { reason: body.reason });
      return { ok: true };
    }
    if (!org.iban) throw badRequest("IBAN_REQUIRED", "Satıcının IBAN bilgisi eksik");
    if (body.manufacturerBadge && org.sellerKind !== "MANUFACTURER") {
      throw badRequest("NOT_MANUFACTURER", "Üretici rozeti yalnızca üretici beyanlı firmalara verilir");
    }
    const sub = org.pspSubMerchantKey
      ? { subMerchantKey: org.pspSubMerchantKey }
      : await integrations.psp.createSubMerchant({ orgId: org.id, legalName: org.legalName, taxId: org.taxId, iban: org.iban });
    await db
      .update(organizations)
      .set({
        verificationStatus: "VERIFIED",
        verificationMethod: body.method,
        manufacturerBadge: body.manufacturerBadge,
        platformFeeRateOverride: body.platformFeeRateOverride ?? null,
        pspSubMerchantKey: sub.subMerchantKey,
        verifiedAt: clock.now(),
        verifiedBy: req.user.userId,
      })
      .where(eq(organizations.id, id));
    await audit(db, req.user.userId, "VERIFY_SELLER", "organization", id, { ...body });
    return { ok: true, subMerchantKey: sub.subMerchantKey };
  });

  app.get("/admin/disputes", adminOnly, async () =>
    db
      .select({ dispute: disputes, order: orders })
      .from(disputes)
      .innerJoin(orders, eq(disputes.orderId, orders.id))
      .where(eq(disputes.status, "OPEN"))
      .orderBy(desc(disputes.createdAt)),
  );

  app.post<{ Params: { orderId: string } }>("/admin/disputes/:orderId/resolve", adminOnly, async (req) => {
    const body = z.object({ refundGross: z.number().int().min(0), note: z.string().min(3) }).parse(req.body);
    return resolveDispute(ctx, req.user, z.uuid().parse(req.params.orderId), body);
  });

  /** Kaçak (WhatsApp'a geçiş) sinyalleri: maskelenmiş mesajlar */
  app.get("/admin/leakage", adminOnly, async () => {
    const rows = await db.select().from(messages).orderBy(desc(messages.createdAt)).limit(500);
    return rows.filter((m) => m.leakageFindings.length > 0);
  });
}
