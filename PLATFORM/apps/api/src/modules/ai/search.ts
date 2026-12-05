import { createHash } from "node:crypto";
import { orderedAssortment } from "@tedarikhub/shared";
import { and, eq, inArray } from "drizzle-orm";
import { categories, organizations, priceTiers, productEmbeddings, products, productVariants } from "../../db/schema";
import type { DbOrTx } from "../../lib/core";
import type { Llm } from "./llm";

/**
 * Hibrit katalog araması (retrieval):
 *  skor = 0.7 · kosinüs benzerliği (embedding) + 0.3 · anahtar kelime örtüşmesi
 * Embedding modeli yapılandırılmamışsa yalnızca anahtar kelime skoru kullanılır.
 */

export interface SearchFilters {
  query: string;
  maxUnitPrice?: number; // kuruş, KDV hariç adet fiyatı
  manufacturerOnly?: boolean;
  categorySlug?: string;
  color?: string;
  limit?: number;
}

export interface CatalogDoc {
  id: string;
  title: string;
  description: string | null;
  categorySlug: string;
  categoryName: string;
  sector: string;
  unit: string;
  packName: string | null;
  images: string[];
  packType: "SERI" | "KOLI";
  piecesPerPack: number;
  assortment: Record<string, number> | null;
  moqPacks: number;
  vatRate: number;
  vatIncluded: boolean;
  attributes: Record<string, string>;
  tiers: { minPacks: number; unitPrice: number }[];
  variants: { id: string; color: string; stockPacks: number }[];
  seller: { id: string; legalName: string; district: string | null; sellerKind: string | null; manufacturerBadge: boolean; completedOrderCount: number };
}

export async function loadCatalog(db: DbOrTx, productIds?: string[]): Promise<CatalogDoc[]> {
  const where = and(
    eq(products.status, "ACTIVE"),
    eq(organizations.verificationStatus, "VERIFIED"),
    productIds ? inArray(products.id, productIds) : undefined,
  );
  const rows = await db
    .select({ p: products, o: organizations, c: categories })
    .from(products)
    .innerJoin(organizations, eq(products.sellerOrgId, organizations.id))
    .innerJoin(categories, eq(products.categoryId, categories.id))
    .where(where);
  if (rows.length === 0) return [];
  const ids = rows.map((r) => r.p.id);
  const [tiers, variants] = await Promise.all([
    db.select().from(priceTiers).where(inArray(priceTiers.productId, ids)),
    db.select().from(productVariants).where(inArray(productVariants.productId, ids)),
  ]);
  return rows.map(({ p, o, c }) => ({
    id: p.id,
    title: p.title,
    description: p.description,
    categorySlug: c.slug,
    categoryName: c.name,
    sector: c.sector,
    unit: p.unit,
    packName: p.packName,
    images: p.images,
    packType: p.packType,
    piecesPerPack: p.piecesPerPack,
    assortment: p.assortment,
    moqPacks: p.moqPacks,
    vatRate: p.vatRate,
    vatIncluded: p.vatIncluded,
    attributes: p.attributes,
    tiers: tiers.filter((t) => t.productId === p.id).map((t) => ({ minPacks: t.minPacks, unitPrice: t.unitPrice })).sort((a, b) => a.minPacks - b.minPacks),
    variants: variants.filter((v) => v.productId === p.id).map((v) => ({ id: v.id, color: v.color, stockPacks: v.stockPacks })),
    seller: {
      id: o.id,
      legalName: o.legalName,
      district: o.district,
      sellerKind: o.sellerKind,
      manufacturerBadge: o.manufacturerBadge,
      completedOrderCount: o.completedOrderCount,
    },
  }));
}

/** KDV hariç en düşük adet fiyatı (KDV dahil girilmiş fiyatları da nete çevirir) */
export function minNetUnitPrice(d: Pick<CatalogDoc, "tiers" | "vatIncluded" | "vatRate">): number {
  const min = Math.min(...d.tiers.map((t) => t.unitPrice));
  return d.vatIncluded ? Math.round((min * 10_000) / (10_000 + d.vatRate)) : min;
}

export function docText(d: CatalogDoc): string {
  return [
    d.title,
    `${d.sector} / ${d.categoryName}`,
    d.description ?? "",
    Object.entries(d.attributes)
      .map(([k, v]) => `${k}: ${v}`)
      .join(", "),
    `Seçenekler: ${d.variants.map((v) => v.color).join(", ")}`,
    d.assortment ? `Bedenler: ${orderedAssortment(d.assortment).map(([k]) => k).join(" ")}` : "",
    d.seller.manufacturerBadge ? "üretici fabrika" : "toptancı",
  ].join("\n");
}

// ── Türkçe normalizasyon + basit kök ayıklama (anahtar kelime skoru için) ──
const SUFFIXES = ["lerden", "lardan", "ler", "lar", "leri", "ları", "li", "lı", "lu", "lü", "si", "sı", "su", "sü", "in", "ın", "un", "ün"];
export function tokens(s: string): string[] {
  return s
    .toLocaleLowerCase("tr")
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .split(/\s+/)
    .filter((t) => t.length > 1)
    .map((t) => {
      for (const suf of SUFFIXES) if (t.length > suf.length + 3 && t.endsWith(suf)) return t.slice(0, -suf.length);
      return t;
    });
}

function keywordScore(query: string, text: string): number {
  const q = new Set(tokens(query));
  if (q.size === 0) return 0;
  const t = tokens(text);
  let hit = 0;
  for (const term of q) if (t.some((w) => w.startsWith(term) || term.startsWith(w))) hit++;
  return hit / q.size;
}

function cosine(a: number[], b: number[]): number {
  let dot = 0,
    na = 0,
    nb = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i]! * b[i]!;
    na += a[i]! * a[i]!;
    nb += b[i]! * b[i]!;
  }
  return na && nb ? dot / Math.sqrt(na * nb) : 0;
}

/** Eksik/eskimiş embedding'leri toplu olarak üretir (içerik özeti değişince yenilenir). */
async function ensureEmbeddings(db: DbOrTx, llm: Llm, docs: CatalogDoc[]): Promise<Map<string, number[]> | null> {
  if (!llm.embeddingModel) return null;
  const existing = docs.length
    ? await db.select().from(productEmbeddings).where(inArray(productEmbeddings.productId, docs.map((d) => d.id)))
    : [];
  const out = new Map<string, number[]>();
  const stale: { doc: CatalogDoc; text: string; hash: string }[] = [];
  for (const d of docs) {
    const text = docText(d);
    const hash = createHash("sha1").update(text).digest("hex");
    const row = existing.find((e) => e.productId === d.id);
    if (row && row.contentHash === hash && row.model === llm.embeddingModel) out.set(d.id, row.vector);
    else stale.push({ doc: d, text, hash });
  }
  for (let i = 0; i < stale.length; i += 64) {
    const batch = stale.slice(i, i + 64);
    const vecs = await llm.embed(batch.map((b) => b.text));
    if (!vecs) return null;
    for (const [j, b] of batch.entries()) {
      const vector = vecs[j]!;
      out.set(b.doc.id, vector);
      await db
        .insert(productEmbeddings)
        .values({ productId: b.doc.id, model: llm.embeddingModel, contentHash: b.hash, vector })
        .onConflictDoUpdate({
          target: productEmbeddings.productId,
          set: { model: llm.embeddingModel, contentHash: b.hash, vector, updatedAt: new Date() },
        });
    }
  }
  return out;
}

export async function hybridSearch(db: DbOrTx, llm: Llm | null, f: SearchFilters) {
  let docs = await loadCatalog(db);
  if (f.categorySlug) docs = docs.filter((d) => d.categorySlug === f.categorySlug);
  if (f.manufacturerOnly) docs = docs.filter((d) => d.seller.manufacturerBadge);
  if (f.maxUnitPrice) docs = docs.filter((d) => minNetUnitPrice(d) <= f.maxUnitPrice!);
  if (f.color) {
    const c = f.color.toLocaleLowerCase("tr");
    docs = docs.filter((d) => d.variants.some((v) => v.color.toLocaleLowerCase("tr").includes(c) && v.stockPacks > 0));
  }
  if (docs.length === 0) return [];

  let semantic: Map<string, number> | null = null;
  if (llm) {
    try {
      const vecs = await ensureEmbeddings(db, llm, docs);
      const qv = vecs ? (await llm.embed([f.query]))?.[0] : null;
      if (vecs && qv) semantic = new Map(docs.map((d) => [d.id, cosine(qv, vecs.get(d.id) ?? [])]));
    } catch {
      semantic = null; // embedding hatası aramayı durdurmaz
    }
  }
  const scored = docs
    .map((d) => {
      const kw = keywordScore(f.query, docText(d));
      const sem = semantic?.get(d.id);
      const score = sem === undefined ? kw : 0.7 * sem + 0.3 * kw;
      return { doc: d, score };
    })
    .filter((s) => s.score > (semantic ? 0.15 : 0))
    .sort((a, b) => b.score - a.score);
  return scored.slice(0, f.limit ?? 8);
}
