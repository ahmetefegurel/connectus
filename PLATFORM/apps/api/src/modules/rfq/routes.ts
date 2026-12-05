import { assertCanQuote } from "../membership/routes";
import { and, desc, eq, inArray, ne } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { requireAuth, requireOrgType } from "../../app";
import { categories, organizations, products, rfqQuotes, rfqs } from "../../db/schema";
import { badRequest, conflict, forbidden, notFound } from "../../lib/core";
import { fitFor, rfqToRequest } from "../match/engine";
import { loadSellers } from "../match/load";
import { CERT_CODES } from "../match/types";

/**
 * Teklif talebi (RFQ): alıcı bir kez yazar, ilgili sektördeki satıcılar teklif verir,
 * alıcı tekliflerden birini kabul eder (diğerleri reddedilir, talep AWARDED olur).
 */

const RFQ_UNITS = ["adet", "kg", "litre", "metre", "paket"] as const;

const rfqInput = z.object({
  title: z.string().trim().min(5).max(140),
  description: z.string().trim().max(4000).optional(),
  categoryId: z.uuid().optional(),
  quantity: z.number().int().positive(),
  unit: z.enum(RFQ_UNITS),
  targetUnitPrice: z.number().int().positive().optional(),
  deliveryCity: z.string().trim().max(80).optional(),
  neededBy: z.iso.date().or(z.iso.datetime()).optional(),
  /** AI ile yazıldıysa: HS kodu ve eşleştirme ayrıntıları */
  hs6: z.string().regex(/^\d{6}$/).optional(),
  specs: z
    .object({
      period: z.enum(["tek_seferlik", "aylik", "yillik"]).optional(),
      certifications: z.array(z.enum(CERT_CODES as [string, ...string[]])).max(6).optional(),
      leadTimeDays: z.number().int().min(1).max(365).nullable().optional(),
      detail: z.string().max(300).nullable().optional(),
      sourceText: z.string().max(1500).nullable().optional(),
      hsTitle: z.string().max(200).nullable().optional(),
      parsedBy: z.string().max(20).optional(),
    })
    .optional(),
});

const quoteInput = z.object({
  unitPrice: z.number().int().positive(),
  leadTimeDays: z.number().int().min(0).max(90),
  note: z.string().trim().max(1000).optional(),
  productId: z.uuid().optional(),
});

/** "Ayşe Yılmaz Butik" → "A*** Y*** B***" */
export function maskName(name: string): string {
  return name
    .split(/\s+/)
    .map((w) => w.match(/\p{L}/u)?.[0])
    .filter((c): c is string => !!c)
    .map((c) => `${c.toLocaleUpperCase("tr-TR")}***`)
    .join(" ");
}

export async function rfqRoutes(app: FastifyInstance) {
  const { db } = app.ctx;
  const idParam = z.uuid();

  async function categoryInfo(ids: (string | null)[]) {
    const uniq = [...new Set(ids.filter((x): x is string => !!x))];
    if (!uniq.length) return new Map<string, { id: string; name: string; sector: string }>();
    const rows = await db
      .select({ id: categories.id, name: categories.name, sector: categories.sector })
      .from(categories)
      .where(inArray(categories.id, uniq));
    return new Map(rows.map((r) => [r.id, r]));
  }

  // ── Alıcı: talep oluştur ──
  app.post("/rfqs", { preHandler: requireOrgType("BUYER") }, async (req, reply) => {
    const body = rfqInput.parse(req.body);
    if (body.categoryId) {
      const cat = await db.query.categories.findFirst({ where: eq(categories.id, body.categoryId) });
      if (!cat) throw badRequest("INVALID_CATEGORY", "Kategori bulunamadı");
    }
    let neededBy: Date | undefined;
    if (body.neededBy) {
      neededBy = new Date(body.neededBy);
      if (Number.isNaN(neededBy.getTime())) throw badRequest("INVALID_DATE", "Termin tarihi geçersiz");
    }
    const [created] = await db
      .insert(rfqs)
      .values({
        buyerOrgId: req.user.orgId,
        categoryId: body.categoryId,
        title: body.title,
        description: body.description || null,
        quantity: body.quantity,
        unit: body.unit,
        targetUnitPrice: body.targetUnitPrice,
        deliveryCity: body.deliveryCity || null,
        neededBy,
        hs6: body.hs6 ?? null,
        specs: (body.specs as typeof rfqs.$inferInsert["specs"]) ?? null,
      })
      .returning();
    return reply.status(201).send(created);
  });

  // ── Alıcı: taleplerim ──
  app.get("/rfqs/mine", { preHandler: requireOrgType("BUYER") }, async (req) => {
    const rows = await db.select().from(rfqs).where(eq(rfqs.buyerOrgId, req.user.orgId)).orderBy(desc(rfqs.createdAt));
    const ids = rows.map((r) => r.id);
    const quotes = ids.length
      ? await db
          .select({ rfqId: rfqQuotes.rfqId, unitPrice: rfqQuotes.unitPrice, status: rfqQuotes.status })
          .from(rfqQuotes)
          .where(inArray(rfqQuotes.rfqId, ids))
      : [];
    const cats = await categoryInfo(rows.map((r) => r.categoryId));
    return rows.map((r) => {
      const qs = quotes.filter((q) => q.rfqId === r.id);
      return {
        ...r,
        category: r.categoryId ? (cats.get(r.categoryId) ?? null) : null,
        quoteCount: qs.length,
        bestUnitPrice: qs.length ? Math.min(...qs.map((q) => q.unitPrice)) : null,
      };
    });
  });

  // ── Satıcı: açık talepler ──
  app.get("/seller/rfqs", { preHandler: requireOrgType("SELLER") }, async (req) => {
    const rows = await db
      .select({ rfq: rfqs, buyerName: organizations.legalName, buyerCity: organizations.city })
      .from(rfqs)
      .innerJoin(organizations, eq(rfqs.buyerOrgId, organizations.id))
      .where(eq(rfqs.status, "OPEN"))
      .orderBy(desc(rfqs.createdAt));
    const ids = rows.map((r) => r.rfq.id);
    const quotes = ids.length
      ? await db
          .select({
            id: rfqQuotes.id,
            rfqId: rfqQuotes.rfqId,
            sellerOrgId: rfqQuotes.sellerOrgId,
            productId: rfqQuotes.productId,
            unitPrice: rfqQuotes.unitPrice,
            leadTimeDays: rfqQuotes.leadTimeDays,
            note: rfqQuotes.note,
            status: rfqQuotes.status,
            createdAt: rfqQuotes.createdAt,
          })
          .from(rfqQuotes)
          .where(inArray(rfqQuotes.rfqId, ids))
      : [];
    const mySectors = new Set(
      (
        await db
          .selectDistinct({ sector: categories.sector })
          .from(products)
          .innerJoin(categories, eq(products.categoryId, categories.id))
          .where(and(eq(products.sellerOrgId, req.user.orgId), eq(products.status, "ACTIVE")))
      ).map((r) => r.sector),
    );
    const cats = await categoryInfo(rows.map((r) => r.rfq.categoryId));
    // ConnectUs: bu satıcının her talebe uygunluğu (HS/kategori, kapasite, MOQ, belge, termin) ve S skoru
    const [me] = await loadSellers(db, { onlyOrgIds: [req.user.orgId] });
    const items = rows.map(({ rfq, buyerName, buyerCity }) => {
      const qs = quotes.filter((q) => q.rfqId === rfq.id);
      const category = rfq.categoryId ? (cats.get(rfq.categoryId) ?? null) : null;
      const fit = me ? fitFor(rfqToRequest(rfq), me) : null;
      return {
        ...rfq,
        buyerOrgId: undefined,
        category,
        buyer: { masked: maskName(buyerName), city: buyerCity },
        quoteCount: qs.length,
        myQuote: qs.find((q) => q.sellerOrgId === req.user.orgId) ?? null,
        sectorMatch: !!category && mySectors.has(category.sector),
        fit: fit ? { pass: fit.pass, score: fit.score, reasons: fit.reasons, facts: fit.facts } : null,
      };
    });
    // Stabil sıralama: sektör eşleşenler önce, kendi içinde en yeni önce
    return items
      .map((x, i) => ({ x, i }))
      .sort((a, b) => Number(b.x.sectorMatch) - Number(a.x.sectorMatch) || a.i - b.i)
      .map(({ x }) => x);
  });

  // ── Talep detayı ──
  app.get<{ Params: { id: string } }>("/rfqs/:id", { preHandler: requireAuth }, async (req) => {
    const rfq = await db.query.rfqs.findFirst({ where: eq(rfqs.id, idParam.parse(req.params.id)) });
    if (!rfq) throw notFound("Teklif talebi");
    const isOwner = req.user.orgType === "BUYER" && rfq.buyerOrgId === req.user.orgId;
    const isSeller = req.user.orgType === "SELLER";
    if (!isOwner && !isSeller) throw forbidden();
    if (isSeller && rfq.status !== "OPEN") {
      // Satıcı kapanmış talebi yalnızca kendi teklifi varsa görebilir
      const mine = await db.query.rfqQuotes.findFirst({
        where: and(eq(rfqQuotes.rfqId, rfq.id), eq(rfqQuotes.sellerOrgId, req.user.orgId)),
      });
      if (!mine) throw notFound("Teklif talebi");
    }

    const quoteRows = await db
      .select({
        quote: rfqQuotes,
        seller: {
          id: organizations.id,
          legalName: organizations.legalName,
          city: organizations.city,
          manufacturerBadge: organizations.manufacturerBadge,
          sellerKind: organizations.sellerKind,
          completedOrderCount: organizations.completedOrderCount,
          responseRateBps: organizations.responseRateBps,
        },
      })
      .from(rfqQuotes)
      .innerJoin(organizations, eq(rfqQuotes.sellerOrgId, organizations.id))
      .where(
        isOwner
          ? eq(rfqQuotes.rfqId, rfq.id)
          : and(eq(rfqQuotes.rfqId, rfq.id), eq(rfqQuotes.sellerOrgId, req.user.orgId)),
      )
      .orderBy(rfqQuotes.unitPrice);
    const productIds = [...new Set(quoteRows.map((r) => r.quote.productId).filter((x): x is string => !!x))];
    const prods = productIds.length
      ? await db.select({ id: products.id, title: products.title }).from(products).where(inArray(products.id, productIds))
      : [];
    const cats = await categoryInfo([rfq.categoryId]);
    const quotes = quoteRows.map(({ quote, seller }) => ({
      ...quote,
      seller,
      product: quote.productId ? (prods.find((p) => p.id === quote.productId) ?? null) : null,
    }));

    const base = { ...rfq, category: rfq.categoryId ? (cats.get(rfq.categoryId) ?? null) : null };
    if (isOwner) return { ...base, quotes, quoteCount: quotes.length };

    const buyer = await db.query.organizations.findFirst({ where: eq(organizations.id, rfq.buyerOrgId) });
    const all = await db.select({ id: rfqQuotes.id }).from(rfqQuotes).where(eq(rfqQuotes.rfqId, rfq.id));
    return {
      ...base,
      buyerOrgId: undefined,
      buyer: buyer ? { masked: maskName(buyer.legalName), city: buyer.city } : null,
      quoteCount: all.length,
      myQuote: quotes[0] ?? null,
    };
  });

  async function loadOwned(id: string, orgId: string) {
    const rfq = await db.query.rfqs.findFirst({ where: eq(rfqs.id, idParam.parse(id)) });
    if (!rfq) throw notFound("Teklif talebi");
    if (rfq.buyerOrgId !== orgId) throw forbidden();
    return rfq;
  }

  // ── Alıcı: teklif kabul ──
  app.post<{ Params: { id: string; quoteId: string } }>(
    "/rfqs/:id/quotes/:quoteId/accept",
    { preHandler: requireOrgType("BUYER") },
    async (req) => {
      const rfq = await loadOwned(req.params.id, req.user.orgId);
      const quoteId = idParam.parse(req.params.quoteId);
      if (rfq.status !== "OPEN") throw conflict("RFQ_NOT_OPEN", "Bu talep artık teklif kabul etmiyor");
      const quote = await db.query.rfqQuotes.findFirst({
        where: and(eq(rfqQuotes.id, quoteId), eq(rfqQuotes.rfqId, rfq.id)),
      });
      if (!quote) throw notFound("Teklif");
      await db.transaction(async (tx) => {
        // Yarış koşuluna karşı: yalnızca hâlâ OPEN ise güncelle
        const updated = await tx
          .update(rfqs)
          .set({ status: "AWARDED" })
          .where(and(eq(rfqs.id, rfq.id), eq(rfqs.status, "OPEN")))
          .returning({ id: rfqs.id });
        if (!updated.length) throw conflict("RFQ_NOT_OPEN", "Bu talep artık teklif kabul etmiyor");
        await tx.update(rfqQuotes).set({ status: "ACCEPTED" }).where(eq(rfqQuotes.id, quote.id));
        await tx
          .update(rfqQuotes)
          .set({ status: "REJECTED" })
          .where(and(eq(rfqQuotes.rfqId, rfq.id), ne(rfqQuotes.id, quote.id)));
      });
      return {
        ok: true,
        rfqId: rfq.id,
        quoteId: quote.id,
        sellerOrgId: quote.sellerOrgId,
        productId: quote.productId,
        status: "AWARDED" as const,
      };
    },
  );

  // ── Alıcı: talebi kapat ──
  app.post<{ Params: { id: string } }>("/rfqs/:id/close", { preHandler: requireOrgType("BUYER") }, async (req) => {
    const rfq = await loadOwned(req.params.id, req.user.orgId);
    if (rfq.status !== "OPEN") throw conflict("RFQ_NOT_OPEN", "Yalnızca açık talepler kapatılabilir");
    const [updated] = await db.update(rfqs).set({ status: "CLOSED" }).where(eq(rfqs.id, rfq.id)).returning();
    return updated;
  });

  // ── Satıcı: teklif ver ──
  app.post<{ Params: { id: string } }>("/rfqs/:id/quotes", { preHandler: requireOrgType("SELLER") }, async (req, reply) => {
    const rfq = await db.query.rfqs.findFirst({ where: eq(rfqs.id, idParam.parse(req.params.id)) });
    if (!rfq) throw notFound("Teklif talebi");
    if (rfq.status !== "OPEN") throw conflict("RFQ_NOT_OPEN", "Bu talep artık teklif kabul etmiyor");
    const body = quoteInput.parse(req.body);
    await assertCanQuote(db, req.user.orgId, app.ctx.clock.now());
    if (body.productId) {
      const p = await db.query.products.findFirst({ where: eq(products.id, body.productId) });
      if (!p || p.sellerOrgId !== req.user.orgId) throw badRequest("INVALID_PRODUCT", "Ürün size ait değil");
    }
    const [created] = await db
      .insert(rfqQuotes)
      .values({
        rfqId: rfq.id,
        sellerOrgId: req.user.orgId,
        productId: body.productId,
        unitPrice: body.unitPrice,
        leadTimeDays: body.leadTimeDays,
        note: body.note || null,
      })
      .onConflictDoNothing()
      .returning();
    if (!created) throw conflict("DUPLICATE_QUOTE", "Bu talebe zaten geri teklif verdiniz");
    return reply.status(201).send(created);
  });
}
