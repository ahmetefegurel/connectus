/** Satıcı karnesi: veritabanından teklif ve karne yükleme, klasik arama (karşılaştırma tabanı), önbellek */
import { planFor } from "@tedarikhub/shared";
import { orgsWithConsent } from "../consent/service";
import { and, eq, inArray, sql } from "drizzle-orm";
import { categories, organizations, priceTiers, products, productVariants, tradeConversations } from "../../db/schema";
import type { DbOrTx } from "../../lib/core";
import { search, type SearchDoc } from "../catalog/search-engine";
import type { SellerOffer } from "./engine";
import type { MatchIntent } from "./intent";
import { buildCards, platformStats, type ConvRow, type PlatformStats, type SellerCard } from "./score";
import { familyOf } from "./vocab";

/** Karne eşleştirmesinin baktığı kategoriler (mobilya hırdavatı ve yan sanayi) */
export const KARNE_CATEGORIES = ["mobilya-aksesuar", "baglanti", "levha-panel", "sunger-doseme"];
const TTL = 5 * 60_000;

export interface Catalog {
  offers: (SellerOffer & { tiers: { minPacks: number; unitPrice: number }[] })[];
  docs: SearchDoc[];
}
export interface Knowledge {
  cards: Map<string, SellerCard>;
  stats: PlatformStats;
  rows: number;
  synthetic: number;
}

const cache = new WeakMap<object, { at: number; catalog?: Catalog; knowledge?: Knowledge }>();
const slot = (db: DbOrTx) => {
  let s = cache.get(db);
  if (!s || Date.now() - s.at > TTL) cache.set(db, (s = { at: Date.now() }));
  return s;
};
export const clearMatchCache = (db: DbOrTx) => cache.delete(db);

export async function loadCatalog(db: DbOrTx): Promise<Catalog> {
  const s = slot(db);
  if (s.catalog) return s.catalog;
  const rows = await db
    .select({
      id: products.id,
      title: products.title,
      description: products.description,
      attributes: products.attributes,
      piecesPerPack: products.piecesPerPack,
      packName: products.packName,
      image: sql<string | null>`${products.images}->>0`,
      category: categories.name,
      categorySlug: categories.slug,
      sector: categories.sector,
      sellerOrgId: organizations.id,
      sellerName: organizations.legalName,
      city: organizations.city,
      district: organizations.district,
      manufacturer: organizations.manufacturerBadge,
      tier: organizations.membershipTier,
    })
    .from(products)
    .innerJoin(organizations, eq(products.sellerOrgId, organizations.id))
    .innerJoin(categories, eq(products.categoryId, categories.id))
    .where(and(eq(products.status, "ACTIVE"), eq(organizations.verificationStatus, "VERIFIED"), inArray(categories.slug, KARNE_CATEGORIES)));
  const ids = rows.length ? rows.map((r) => r.id) : ["00000000-0000-0000-0000-000000000000"];
  const [variants, tiers] = await Promise.all([
    db.select({ productId: productVariants.productId, color: productVariants.color, stockPacks: productVariants.stockPacks }).from(productVariants).where(inArray(productVariants.productId, ids)),
    db.select({ productId: priceTiers.productId, minPacks: priceTiers.minPacks, unitPrice: priceTiers.unitPrice }).from(priceTiers).where(inArray(priceTiers.productId, ids)),
  ]);
  const offers: Catalog["offers"] = [];
  const docs: SearchDoc[] = [];
  for (const r of rows) {
    const family = familyOf(r.title);
    if (!family) continue;
    const vs = variants.filter((v) => v.productId === r.id);
    const ts = tiers.filter((t) => t.productId === r.id).sort((a, b) => a.minPacks - b.minPacks);
    offers.push({
      sellerOrgId: r.sellerOrgId,
      sellerName: r.sellerName,
      city: r.city,
      district: r.district,
      manufacturer: r.manufacturer,
      membershipTier: r.tier,
      productId: r.id,
      productTitle: r.title,
      family,
      unitPrice: ts[0]?.unitPrice ?? 0,
      piecesPerPack: r.piecesPerPack,
      packName: r.packName,
      stockPieces: vs.reduce((s, v) => s + v.stockPacks, 0) * r.piecesPerPack,
      image: r.image,
      tiers: ts,
    });
    docs.push({
      id: r.id,
      title: r.title,
      description: r.description,
      category: r.category,
      categorySlug: r.categorySlug,
      sector: r.sector,
      attributes: r.attributes ?? {},
      options: vs.map((v) => v.color),
      seller: r.sellerName,
      city: r.city,
      district: r.district,
      boost: planFor(r.tier).searchBoost,
    });
  }
  return (s.catalog = { offers, docs });
}

export async function loadKnowledge(db: DbOrTx): Promise<Knowledge> {
  const s = slot(db);
  if (s.knowledge) return s.knowledge;
  const all = await db
    .select({
      sellerOrgId: tradeConversations.sellerOrgId,
      family: tradeConversations.family,
      productTitle: tradeConversations.productTitle,
      quantity: tradeConversations.quantity,
      unitPrice: tradeConversations.unitPrice,
      messages: tradeConversations.messages,
      facts: tradeConversations.facts,
      outcome: tradeConversations.outcome,
      reason: tradeConversations.reason,
      synthetic: tradeConversations.synthetic,
    })
    .from(tradeConversations);
  // Gerçek yazışmalar yalnızca satıcı firması "sohbet_analizi" rızası verdiyse karneye girer (sentetik demo kayıtları hariç).
  // Gerçek kayıtları üretecek gece işi de alıcı tarafın rızasını aramalıdır.
  const realSellers = [...new Set(all.filter((r) => !r.synthetic).map((r) => r.sellerOrgId))];
  const allowed = await orgsWithConsent(db, "sohbet_analizi", realSellers);
  const rows = all.filter((r) => r.synthetic || allowed.has(r.sellerOrgId));
  const cards = buildCards(rows as ConvRow[]);
  return (s.knowledge = { cards, stats: platformStats(rows, cards), rows: rows.length, synthetic: rows.filter((r) => r.synthetic).length });
}

/** İstenen adet için geçerli kademe fiyatı */
export function priceFor(offer: Catalog["offers"][number], quantity: number | null) {
  if (!quantity || !offer.tiers.length) return offer.unitPrice;
  const packs = Math.ceil(quantity / offer.piecesPerPack);
  return [...offer.tiers].reverse().find((t) => t.minPacks <= packs)?.unitPrice ?? offer.tiers[0]!.unitPrice;
}

/** Aday teklifler: aile biliniyorsa o ailedeki ürünler (arama alaka sırasıyla), değilse metinle en alakalı ürünlerin ailesi */
export function candidates(cat: Catalog, intent: MatchIntent) {
  const res = search(cat.docs, intent.text);
  const order = new Map(res.ids.map((id, i) => [id, i]));
  let family = intent.family;
  if (!family) family = cat.offers.find((o) => o.productId === res.ids[0])?.family ?? null;
  const offers = cat.offers
    .filter((o) => !family || o.family === family)
    .sort((a, b) => (order.get(a.productId) ?? 1e9) - (order.get(b.productId) ?? 1e9))
    .map((o) => ({ ...o, unitPrice: priceFor(o, intent.quantity) }));
  // Karşılaştırma tabanı: bugünkü anahtar kelime araması (alaka + üyelik çarpanı), satıcı başına ilk ürün
  const seen = new Set<string>();
  const baseline = res.ids
    .map((id) => cat.offers.find((o) => o.productId === id))
    .filter((o): o is Catalog["offers"][number] => !!o && (!family || o.family === family))
    .filter((o) => (seen.has(o.sellerOrgId) ? false : (seen.add(o.sellerOrgId), true)))
    .map((o) => o.sellerOrgId);
  return { family, offers, baseline };
}
