import { planFor, PricingError, TIER_RANK, validateTiers, type MembershipTier } from "@tedarikhub/shared";
import { and, asc, count, desc, eq, inArray, sql, type SQL } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { requireOrgType } from "../../app";
import { categories, organizations, priceTiers, products, productVariants } from "../../db/schema";
import { audit, badRequest, forbidden, notFound } from "../../lib/core";
import { assertCanPublish } from "../membership/routes";
import { search, type SearchDoc } from "./search-engine";

const VAT_RATES = [100, 1000, 2000] as const;

const productInput = z
  .object({
    categoryId: z.uuid(),
    title: z.string().min(5).max(140),
    description: z.string().max(4000).optional(),
    packType: z.enum(["SERI", "KOLI"]),
    /** SERI: {"S":1,"M":2,"L":2,"XL":1} */
    assortment: z.record(z.string(), z.number().int().positive()).optional(),
    /** KOLI: koli içi adet */
    piecesPerPack: z.number().int().positive().optional(),
    moqPacks: z.number().int().positive(),
    vatRate: z
      .number()
      .int()
      .refine((v) => (VAT_RATES as readonly number[]).includes(v), "KDV oranı %1, %10 veya %20 olmalı")
      .optional(),
    vatIncluded: z.boolean().default(false),
    attributes: z.record(z.string(), z.string()).default({}),
    images: z.array(z.url()).max(12).default([]),
    unit: z.enum(["adet", "kg", "litre", "metre", "paket"]).default("adet"),
    packName: z.string().min(2).max(20).optional(),
    variants: z
      .array(z.object({ color: z.string().min(1), stockPacks: z.number().int().min(0), sku: z.string().optional() }))
      .min(1),
    /** unitPrice: adet fiyatı, kuruş */
    tiers: z.array(z.object({ minPacks: z.number().int().positive(), unitPrice: z.number().int().positive() })).min(1),
  })
  .superRefine((p, ctx) => {
    if (p.packType === "SERI" && (!p.assortment || Object.keys(p.assortment).length === 0)) {
      ctx.addIssue({ code: "custom", path: ["assortment"], message: "Seri satışta beden dağılımı zorunlu" });
    }
    if (p.packType === "KOLI" && !p.piecesPerPack) {
      ctx.addIssue({ code: "custom", path: ["piecesPerPack"], message: "Koli içi adet zorunlu" });
    }
  });

const listQuery = z.object({
  q: z.string().optional(),
  category: z.string().optional(),
  sector: z.string().optional(),
  manufacturerOnly: z.coerce.boolean().optional(),
  sellerId: z.uuid().optional(),
  sample: z.coerce.boolean().optional(),
  dropship: z.coerce.boolean().optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(60).default(24),
});

const variantUpdate = z.object({
  variants: z.array(z.object({ id: z.uuid(), stockPacks: z.number().int().min(0) })).optional(),
  tiers: productInput.shape.tiers.optional(),
  status: z.enum(["ACTIVE", "PASSIVE"]).optional(),
});

export async function catalogRoutes(app: FastifyInstance) {
  const { db, clock } = app.ctx;

  app.get("/categories", async () => {
    // Her kategoride yayındaki (doğrulanmış satıcıların) ürün sayısı: vitrin menüsü için
    const [cats, rows] = await Promise.all([
      db.select().from(categories).orderBy(asc(categories.name)),
      db
        .select({ categoryId: products.categoryId, n: count() })
        .from(products)
        .innerJoin(organizations, eq(organizations.id, products.sellerOrgId))
        .where(and(eq(products.status, "ACTIVE"), eq(organizations.verificationStatus, "VERIFIED")))
        .groupBy(products.categoryId),
    ]);
    const n = new Map(rows.map((r) => [r.categoryId, r.n]));
    return cats.map((c) => ({ ...c, productCount: n.get(c.id) ?? 0 }));
  });

  app.get("/catalog/stats", async () => {
    const [[p], [sl], [mf]] = await Promise.all([
      db.select({ n: count() }).from(products).innerJoin(organizations, eq(organizations.id, products.sellerOrgId)).where(and(eq(products.status, "ACTIVE"), eq(organizations.verificationStatus, "VERIFIED"))),
      db.select({ n: count() }).from(organizations).where(and(eq(organizations.type, "SELLER"), eq(organizations.verificationStatus, "VERIFIED"))),
      db.select({ n: count() }).from(organizations).where(and(eq(organizations.type, "SELLER"), eq(organizations.verificationStatus, "VERIFIED"), eq(organizations.manufacturerBadge, true))),
    ]);
    return { products: p?.n ?? 0, verifiedSellers: sl?.n ?? 0, manufacturers: mf?.n ?? 0 };
  });

  // ── Alıcı vitrini / arama ──
  // Filtreler SQL'de; serbest metin araması search-engine.ts'deki sıralayıcıda (BM25 + eş anlam + yazım toleransı).
  app.get("/products", async (req) => {
    const q = listQuery.parse(req.query);
    const conds: SQL[] = [eq(products.status, "ACTIVE"), eq(organizations.verificationStatus, "VERIFIED")];
    if (q.category) {
      const cat = await db.query.categories.findFirst({ where: eq(categories.slug, q.category) });
      if (!cat) return { items: [], total: 0, page: q.page, matchMode: null, corrections: {}, concepts: [] };
      conds.push(eq(products.categoryId, cat.id));
    }
    if (q.sector) conds.push(eq(categories.sector, q.sector));
    if (q.manufacturerOnly) conds.push(eq(organizations.manufacturerBadge, true));
    if (q.sellerId) conds.push(eq(products.sellerOrgId, q.sellerId));
    if (q.sample) conds.push(eq(products.sampleAvailable, true));
    if (q.dropship) conds.push(eq(products.dropshipAvailable, true));

    const minPrice = sql<number>`(select min(${priceTiers.unitPrice}) from ${priceTiers} where ${priceTiers.productId} = ${products.id})`;
    // Fiyatı 30 günden uzun süredir teyit edilmemiş ürünler sıralamada aşağı iner (Risk 4)
    const fresh = sql<boolean>`(${products.priceConfirmedAt} > now() - interval '30 days')`;
    const rows = await db
      .select({
        id: products.id,
        title: products.title,
        description: products.description,
        attributes: products.attributes,
        packType: products.packType,
        piecesPerPack: products.piecesPerPack,
        assortment: products.assortment,
        moqPacks: products.moqPacks,
        images: products.images,
        unit: products.unit,
        packName: products.packName,
        category: { name: categories.name, sector: categories.sector, slug: categories.slug },
        vatIncluded: products.vatIncluded,
        vatRate: products.vatRate,
        minUnitPrice: minPrice.mapWith(Number),
        sampleAvailable: products.sampleAvailable,
        dropshipAvailable: products.dropshipAvailable,
        leadTimeDays: products.leadTimeDays,
        fresh: fresh.mapWith(Boolean),
        createdAt: products.createdAt,
        seller: {
          id: organizations.id,
          legalName: organizations.legalName,
          city: organizations.city,
          district: organizations.district,
          sellerKind: organizations.sellerKind,
          manufacturerBadge: organizations.manufacturerBadge,
          membershipTier: organizations.membershipTier,
        },
      })
      .from(products)
      .innerJoin(organizations, eq(products.sellerOrgId, organizations.id))
      .innerJoin(categories, eq(products.categoryId, categories.id))
      .where(and(...conds))
      .orderBy(desc(fresh), desc(products.createdAt))
      .limit(2000);

    // Aramasız listede: önce üyelik paketi (Altın > Gümüş > Başlangıç), sonra güncellik
    let ordered = [...rows].sort((a, b) => (TIER_RANK[b.seller.membershipTier as MembershipTier] ?? 0) - (TIER_RANK[a.seller.membershipTier as MembershipTier] ?? 0));
    let meta: { matchMode: "all" | "any" | null; corrections: Record<string, string>; concepts: string[] } = { matchMode: null, corrections: {}, concepts: [] };
    if (q.q?.trim()) {
      const variants = await db
        .select({ productId: productVariants.productId, color: productVariants.color })
        .from(productVariants)
        .where(inArray(productVariants.productId, rows.length ? rows.map((r) => r.id) : ["00000000-0000-0000-0000-000000000000"]));
      const docs: SearchDoc[] = rows.map((r) => ({
        id: r.id,
        title: r.title,
        description: r.description,
        category: r.category.name,
        categorySlug: r.category.slug,
        sector: r.category.sector,
        attributes: r.attributes ?? {},
        options: variants.filter((v) => v.productId === r.id).map((v) => v.color),
        seller: r.seller.legalName,
        city: r.seller.city,
        district: r.seller.district,
        boost: planFor(r.seller.membershipTier).searchBoost,
      }));
      const res = search(docs, q.q);
      const byId = new Map(rows.map((r) => [r.id, r]));
      ordered = res.ids.map((id) => byId.get(id)!).filter(Boolean);
      meta = { matchMode: res.matchMode, corrections: res.corrections, concepts: res.concepts };
    }
    const start = (q.page - 1) * q.pageSize;
    const items = ordered.slice(start, start + q.pageSize).map(({ description: _d, attributes: _a, fresh: _f, createdAt: _c, ...rest }) => rest);
    return { items, total: ordered.length, page: q.page, ...meta };
  });

  /** Arama kutusu önerileri: ürün başlıkları + kategoriler */
  app.get("/search/suggest", async (req) => {
    const { q } = z.object({ q: z.string().max(80).default("") }).parse(req.query);
    if (q.trim().length < 2) return { products: [], categories: [] };
    const rows = await db
      .select({ id: products.id, title: products.title, description: products.description, attributes: products.attributes, image: sql<string | null>`${products.images}->>0`, category: categories.name, categorySlug: categories.slug, sector: categories.sector, seller: organizations.legalName, city: organizations.city, district: organizations.district })
      .from(products)
      .innerJoin(organizations, eq(products.sellerOrgId, organizations.id))
      .innerJoin(categories, eq(products.categoryId, categories.id))
      .where(and(eq(products.status, "ACTIVE"), eq(organizations.verificationStatus, "VERIFIED")));
    const res = search(rows.map((r) => ({ ...r, attributes: r.attributes ?? {}, options: [] })), q);
    const top = res.ids.slice(0, 6).map((id) => rows.find((r) => r.id === id)!);
    const cats = [...new Map(top.map((r) => [r.categorySlug, { slug: r.categorySlug, name: r.category, sector: r.sector }])).values()].slice(0, 3);
    return { products: top.map((r) => ({ id: r.id, title: r.title, image: r.image, category: r.category })), categories: cats, corrections: res.corrections, concepts: res.concepts };
  });

  app.get<{ Params: { id: string } }>("/products/:id", async (req) => {
    const id = z.uuid().parse(req.params.id);
    const product = await db.query.products.findFirst({ where: eq(products.id, id) });
    if (!product || product.status !== "ACTIVE") throw notFound("Ürün");
    const seller = await db.query.organizations.findFirst({ where: eq(organizations.id, product.sellerOrgId) });
    if (!seller || seller.verificationStatus !== "VERIFIED") throw notFound("Ürün");
    const [variants, tiers, category] = await Promise.all([
      db.select().from(productVariants).where(eq(productVariants.productId, id)),
      db.select().from(priceTiers).where(eq(priceTiers.productId, id)).orderBy(asc(priceTiers.minPacks)),
      db.query.categories.findFirst({ where: eq(categories.id, product.categoryId) }),
    ]);
    const { unitCost: _cost, ...publicProduct } = product; // maliyet yalnızca satıcıya
    return {
      ...publicProduct,
      category,
      variants: variants.map((v) => ({ id: v.id, color: v.color, stockPacks: v.stockPacks })),
      tiers: tiers.map((t) => ({ minPacks: t.minPacks, unitPrice: t.unitPrice })),
      seller: {
        id: seller.id,
        legalName: seller.legalName,
        city: seller.city,
        district: seller.district,
        sellerKind: seller.sellerKind,
        manufacturerBadge: seller.manufacturerBadge,
        membershipTier: seller.membershipTier,
        verificationMethod: seller.verificationMethod,
        completedOrderCount: seller.completedOrderCount,
        memberSince: seller.createdAt,
      },
    };
  });

  // ── Satıcı ürün yönetimi (mobil uygulama) ──
  app.get("/seller/products", { preHandler: requireOrgType("SELLER") }, async (req) => {
    const rows = await db
      .select()
      .from(products)
      .where(eq(products.sellerOrgId, req.user.orgId))
      .orderBy(desc(products.createdAt));
    const ids = rows.map((r) => r.id);
    const [variants, tiers] = ids.length
      ? await Promise.all([
          db.select().from(productVariants).where(inArray(productVariants.productId, ids)),
          db.select().from(priceTiers).where(inArray(priceTiers.productId, ids)),
        ])
      : [[], []];
    return rows.map((p) => ({
      ...p,
      variants: variants.filter((v) => v.productId === p.id),
      tiers: tiers.filter((t) => t.productId === p.id).sort((a, b) => a.minPacks - b.minPacks),
    }));
  });

  app.post("/seller/products", { preHandler: requireOrgType("SELLER") }, async (req, reply) => {
    const body = productInput.parse(req.body);
    await assertCanPublish(db, req.user.orgId);
    const category = await db.query.categories.findFirst({ where: eq(categories.id, body.categoryId) });
    if (!category) throw badRequest("INVALID_CATEGORY", "Kategori bulunamadı");
    const piecesPerPack =
      body.packType === "SERI" ? Object.values(body.assortment!).reduce((a, b) => a + b, 0) : body.piecesPerPack!;
    try {
      validateTiers(body.tiers, body.moqPacks);
    } catch (e) {
      if (e instanceof PricingError) throw badRequest("INVALID_TIERS", e.message);
      throw e;
    }
    const created = await db.transaction(async (tx) => {
      const [p] = await tx
        .insert(products)
        .values({
          sellerOrgId: req.user.orgId,
          categoryId: body.categoryId,
          title: body.title,
          description: body.description,
          packType: body.packType,
          piecesPerPack,
          assortment: body.packType === "SERI" ? body.assortment : null,
          moqPacks: body.moqPacks,
          vatRate: body.vatRate ?? category.defaultVatRate,
          vatIncluded: body.vatIncluded,
          attributes: body.attributes,
          images: body.images,
          unit: body.unit,
          packName: body.packName,
        })
        .returning();
      await tx.insert(productVariants).values(body.variants.map((v) => ({ ...v, productId: p!.id })));
      await tx.insert(priceTiers).values(body.tiers.map((t) => ({ ...t, productId: p!.id })));
      await audit(tx, req.user.userId, "CREATE_PRODUCT", "product", p!.id);
      return p!;
    });
    return reply.status(201).send(created);
  });

  app.patch<{ Params: { id: string } }>(
    "/seller/products/:id",
    { preHandler: requireOrgType("SELLER") },
    async (req) => {
      const id = z.uuid().parse(req.params.id);
      const body = variantUpdate.parse(req.body);
      const product = await db.query.products.findFirst({ where: eq(products.id, id) });
      if (!product) throw notFound("Ürün");
      if (product.sellerOrgId !== req.user.orgId) throw forbidden();
      if (body.status === "ACTIVE" && product.status !== "ACTIVE") await assertCanPublish(db, req.user.orgId);
      if (body.tiers) {
        try {
          validateTiers(body.tiers, product.moqPacks);
        } catch (e) {
          if (e instanceof PricingError) throw badRequest("INVALID_TIERS", e.message);
          throw e;
        }
      }
      await db.transaction(async (tx) => {
        for (const v of body.variants ?? []) {
          await tx
            .update(productVariants)
            .set({ stockPacks: v.stockPacks })
            .where(and(eq(productVariants.id, v.id), eq(productVariants.productId, id)));
        }
        if (body.tiers) {
          await tx.delete(priceTiers).where(eq(priceTiers.productId, id));
          await tx.insert(priceTiers).values(body.tiers.map((t) => ({ ...t, productId: id })));
        }
        await tx
          .update(products)
          .set({ status: body.status ?? product.status, updatedAt: clock.now(), priceConfirmedAt: clock.now() })
          .where(eq(products.id, id));
      });
      return { ok: true };
    },
  );

  /** "Fiyatlarım ve stoklarım güncel" tek tık teyidi (WhatsApp/push hatırlatmasından gelir) */
  app.post("/seller/products/confirm-prices", { preHandler: requireOrgType("SELLER") }, async (req) => {
    const res = await db
      .update(products)
      .set({ priceConfirmedAt: clock.now() })
      .where(and(eq(products.sellerOrgId, req.user.orgId), eq(products.status, "ACTIVE")))
      .returning({ id: products.id });
    return { confirmed: res.length };
  });
}
