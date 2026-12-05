import { mkdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { planFor } from "@tedarikhub/shared";
import { and, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { categories, organizations, priceTiers, products, productVariants } from "../../db/schema";
import { audit, type DbOrTx } from "../../lib/core";
import { track } from "../ai/features";
import { chatJson, type ChatMessage, type Llm } from "../ai/llm";
import { fold, search, type SearchDoc } from "../catalog/search-engine";
import { categoryQuery, keywordCategory, parsePack, parsePrice, parseTextCatalog, type RawProduct } from "./parse";

const here = path.dirname(fileURLToPath(import.meta.url));
export const MAX_IMPORT = 2500;

/* ───────────── Model ile yapılandırma (Muse) ───────────── */

export const catalogExtractSchema = z.object({
  products: z
    .array(
      z.object({
        title: z.string().describe("Ürün adı, katalogdaki gibi; kısaltmaları açabilirsin, pazarlama sıfatı ekleme"),
        description: z.string().optional().describe("Katalogda varsa kısa açıklama/özellikler"),
        price: z.number().nullable().optional().describe("Adet (veya kg/litre/metre) fiyatı, TL, sayı. Yoksa null"),
        sku: z.string().optional().describe("Ürün/stok kodu varsa"),
        packText: z.string().optional().describe("Paket bilgisi aynen: 'Koli 24', '12'li', 'S-M-L-XL seri', '25 kg çuval'"),
        stock: z.number().nullable().optional(),
        category: z.string().optional().describe("Katalogdaki bölüm/kategori başlığı"),
      }),
    )
    .max(80),
});

const SYSTEM = `Sen Türkiye'de toptan ticaret katalog uzmanısın. Sana bir üreticinin/toptancının katalog sayfası, fiyat listesi
veya web sitesi metni verilecek. İçindeki SATILAN ÜRÜNLERİ eksiksiz listele.
- Her satır/kutu bir ürünse ayrı ürün yaz; başlık, adres, iletişim, kampanya metni ürün değildir.
- Fiyatı TL cinsinden sayı yaz ("1.250,00 TL" → 1250). Birden fazla fiyat varsa en düşük miktar için olanı (liste/adet fiyatı) al.
- Paket bilgisini (koli içi adet, seri, kg) packText'e aynen kopyala; uydurma.
- Okuyamadığın değeri boş bırak, tahmin etme.`;

function chunks(text: string, size = 7000, max = 12): string[] {
  const lines = text.split("\n");
  const out: string[] = [];
  let cur = "";
  for (const l of lines) {
    if (cur.length + l.length > size && cur) {
      out.push(cur);
      cur = "";
      if (out.length >= max) break;
    }
    cur += `${l}\n`;
  }
  if (cur && out.length < max) out.push(cur);
  return out;
}

const fromModel = (p: z.infer<typeof catalogExtractSchema>["products"][number]): RawProduct => ({
  title: p.title.trim(),
  description: p.description?.trim() || undefined,
  price: p.price != null ? parsePrice(p.price) : null,
  sku: p.sku || undefined,
  packText: p.packText || undefined,
  stock: p.stock ?? null,
  category: p.category || undefined,
});

/** Metni model ile ürün listesine çevirir (uzun kataloglar parçalara bölünüp paralel işlenir) */
export async function extractFromText(db: DbOrTx, llm: Llm, orgId: string, text: string, source: string) {
  return track(db, llm, "CATALOG_IMPORT", orgId, async () => {
    const parts = chunks(text);
    const results = await Promise.all(
      parts.map((t) =>
        chatJson(llm, catalogExtractSchema, "catalog_extract", [
          { role: "system", content: SYSTEM },
          { role: "user", content: `Kaynak: ${source}\n---\n${t}` },
        ]),
      ),
    );
    return { products: results.flatMap((r) => r.products.map(fromModel)) };
  });
}

const polishSchema = z.object({
  items: z.array(
    z.object({
      i: z.number().int(),
      title: z.string().describe("Pazaryeri ilan başlığı: koleksiyon + ürün + belirleyici özellik. En fazla 90 karakter"),
      description: z.string().describe("2-3 cümle, toptan alıcıya yönelik; ölçüleri aynen kullan"),
      skip: z.boolean().optional().describe("Satılan bir ürün değilse (malzeme örneği, kumaş kartelası, sayfa başlığı) true"),
    }),
  ),
});

/**
 * Kurallı okunan katalog satırlarını model (Muse) düzenler: ilan başlığı, açıklama, ürün olmayan satırları eleme.
 * Ölçü, fiyat ve kategori modele bırakılmaz; model yalnızca dili düzenler. Hata olursa satırlar olduğu gibi kalır.
 */
export async function polishWithModel(db: DbOrTx, llm: Llm, orgId: string, raws: RawProduct[]): Promise<RawProduct[]> {
  const batches: { i: number; p: RawProduct }[][] = [];
  raws.forEach((p, i) => {
    if (!batches.length || batches[batches.length - 1]!.length >= 40) batches.push([]);
    batches[batches.length - 1]!.push({ i, p });
  });
  const out = raws.map((p) => ({ ...p }));
  const drop = new Set<number>();
  await track(db, llm, "CATALOG_IMPORT", orgId, async () => {
    for (let b = 0; b < batches.length; b += 4) {
      const results = await Promise.all(
        batches.slice(b, b + 4).map((batch) =>
          chatJson(llm, polishSchema, "catalog_polish", [
            {
              role: "system",
              content:
                "Toptan mobilya pazaryeri editörüsün. Üretici kataloğundan okunmuş satırları ilan başlığı ve kısa açıklamaya çevir. Ölçüleri, koleksiyon adını ve ürün türünü değiştirme; fiyat, malzeme ya da renk uydurma. Türkçe yaz.",
            },
            { role: "user", content: batch.map(({ i, p }) => `${i}: ${p.title} | ${p.description ?? ""} | ${Object.entries(p.attributes ?? {}).map(([k, v]) => `${k}: ${v}`).join(", ")}`).join("\n") },
          ]).catch(() => ({ items: [] })),
        ),
      );
      for (const r of results.flatMap((x) => x.items)) {
        const t = out[r.i];
        if (!t) continue;
        if (r.skip) drop.add(r.i);
        if (r.title?.trim().length >= 5) t.title = r.title.trim().slice(0, 140);
        if (r.description?.trim()) t.description = r.description.trim().slice(0, 1000);
      }
    }
    return { batches: batches.length };
  });
  return out.filter((_, i) => !drop.has(i));
}

/** Katalog fotoğrafı: gerçek modelde görsel doğrudan modele gider; test modunda önce OCR yapılır */
export async function extractFromImage(db: DbOrTx, llm: Llm | null, orgId: string, dataUrl: string) {
  if (llm && !("isMock" in llm)) {
    return track(db, llm, "CATALOG_IMPORT", orgId, async () => {
      const r = await chatJson(
        llm,
        catalogExtractSchema,
        "catalog_extract",
        [
          { role: "system", content: SYSTEM },
          {
            role: "user",
            content: [
              { type: "text", text: "Bu katalog/fiyat listesi görselindeki tüm ürünleri çıkar." },
              { type: "image_url", image_url: { url: dataUrl } },
            ],
          } satisfies ChatMessage,
        ],
        { vision: true, maxTokens: 4000 },
      );
      return { products: r.products.map(fromModel), method: `Görsel okuma (${llm.visionModel})` };
    });
  }
  const text = await ocr(dataUrl);
  const products = llm ? (await extractFromText(db, llm, orgId, text, "katalog görseli (OCR)")).products : parseTextCatalog(text);
  return { products, method: "OCR (Tesseract, Türkçe)", text };
}

/** Yerel OCR: model yokken ya da test modunda */
export async function ocr(dataUrl: string): Promise<string> {
  const { createWorker } = await import("tesseract.js");
  // Dil verisi ilk kullanımda indirilir ve buraya yazılır (klasör yoksa tesseract sessizce önbelleklemez)
  const cachePath = path.resolve(here, "../../../.data/tesseract");
  await mkdir(cachePath, { recursive: true });
  const worker = await createWorker("tur", 1, { cachePath });
  try {
    const buf = Buffer.from(dataUrl.slice(dataUrl.indexOf(",") + 1), "base64");
    const { data } = await worker.recognize(buf);
    return data.text;
  } finally {
    await worker.terminate();
  }
}

export async function pdfText(buf: Buffer): Promise<string> {
  const { extractText, getDocumentProxy } = await import("unpdf");
  const pdf = await getDocumentProxy(new Uint8Array(buf));
  const { text } = await extractText(pdf, { mergePages: false });
  return (text as string[]).slice(0, 40).join("\n");
}

/* ───────────── Eşleştirme: kategori, paket, piyasa fiyatı, mükerrer ───────────── */

export interface ImportDraft {
  key: string;
  title: string;
  description?: string;
  price: number | null;
  vatIncluded: boolean;
  categoryId: string | null;
  categoryName: string | null;
  categoryConfidence: number;
  categoryAlternatives: { id: string; name: string }[];
  packType: "SERI" | "KOLI";
  piecesPerPack: number;
  assortment?: Record<string, number>;
  unit: "adet" | "kg" | "litre" | "metre" | "paket";
  packName: string;
  moqPacks: number;
  stockPacks: number;
  sku?: string;
  imageUrl?: string;
  images?: string[];
  sourceUrl?: string;
  /** Kaynak sitedeki kategori yolu (gözden geçirme ekranında gruplama) */
  siteCategory?: string;
  attributes: Record<string, string>;
  /** n=0: benzer ilan yok, kategori geneli aralığı (yalnızca öneri) */
  market: { min: number; max: number; n: number; scope?: "benzer" | "kategori" } | null;
  duplicateOf: { id: string; title: string } | null;
  warnings: string[];
}

const NOISE = new Set(["seri", "koli", "paket", "adet", "li", "lu", "xs", "xl", "xxl", "3xl", "kadin", "erkek", "toptan"]);
const tokens = (s: string) => new Set(fold(s).split(/[^a-z0-9]+/).filter((t) => t.length > 1 && !NOISE.has(t) && !/^\d+$/.test(t)));
/** Benzerlik: ortak kelime / kısa başlığın kelime sayısı (en az 3 ortak kelime) */
function similar(a: Set<string>, b: Set<string>) {
  let i = 0;
  for (const t of a) if (b.has(t)) i++;
  return i >= 3 && i / Math.min(a.size, b.size) >= 0.75;
}

const categorizeSchema = z.object({
  items: z.array(z.object({ i: z.number().int(), categorySlug: z.string().describe("Listeden slug; uygun yoksa boş") })),
});

/**
 * Arama motorunun emin olmadığı ürünleri modele sınıflandırtır (yalnızca gerçek model; test modunda atlanır).
 * Önce deterministik eşleştirme, belirsiz kalanlar için tek bir model çağrısı.
 */
async function categorizeUncertain(db: DbOrTx, llm: Llm, orgId: string, drafts: ImportDraft[], cats: { id: string; slug: string; name: string }[]) {
  const unsure = drafts.map((d, i) => ({ d, i })).filter(({ d }) => !d.categoryId || d.categoryConfidence < 0.5).slice(0, 60);
  if (!unsure.length) return;
  const r = await track(db, llm, "CATALOG_CATEGORIZE", orgId, () =>
    chatJson(llm, categorizeSchema, "catalog_categorize", [
      {
        role: "system",
        content: `Toptan pazaryeri kategori uzmanısın. Her ürünü şu kategorilerden birine ata (yalnızca slug): ${cats.map((c) => `${c.slug} (${c.name})`).join(", ")}`,
      },
      { role: "user", content: unsure.map(({ d, i }) => `${i}: ${d.title}`).join("\n") },
    ]),
  );
  for (const { i, categorySlug } of r.items) {
    const c = cats.find((x) => x.slug === categorySlug);
    const d = drafts[i];
    if (!c || !d) continue;
    if (c.id !== d.categoryId && d.categoryId && d.categoryName) d.categoryAlternatives = [{ id: d.categoryId, name: d.categoryName }, ...d.categoryAlternatives.filter((a) => a.id !== c.id)].slice(0, 3);
    d.categoryId = c.id;
    d.categoryName = c.name;
    d.categoryConfidence = 0.8;
    d.warnings = d.warnings.filter((w) => !/Kategori/.test(w));
  }
}

export async function enrich(
  db: DbOrTx,
  orgId: string,
  raws: (RawProduct & { moq?: number })[],
  opts: { vatIncluded: boolean; llm?: Llm | null },
): Promise<ImportDraft[]> {
  const drafts = await enrichDeterministic(db, orgId, raws, opts);
  if (opts.llm && !("isMock" in opts.llm)) {
    const cats = await db.select({ id: categories.id, slug: categories.slug, name: categories.name }).from(categories);
    await categorizeUncertain(db, opts.llm, orgId, drafts, cats).catch(() => undefined); // model hatası içe aktarmayı durdurmaz
  }
  return drafts;
}

async function enrichDeterministic(db: DbOrTx, orgId: string, raws: (RawProduct & { moq?: number })[], opts: { vatIncluded: boolean }): Promise<ImportDraft[]> {
  const list = raws.slice(0, MAX_IMPORT);
  const cats = await db.select().from(categories);
  const catById = new Map(cats.map((c) => [c.id, c]));
  const rows = await db
    .select({
      id: products.id,
      title: products.title,
      description: products.description,
      attributes: products.attributes,
      categoryId: products.categoryId,
      sellerOrgId: products.sellerOrgId,
      seller: organizations.legalName,
      city: organizations.city,
      district: organizations.district,
    })
    .from(products)
    .innerJoin(organizations, eq(organizations.id, products.sellerOrgId))
    .where(and(eq(products.status, "ACTIVE"), eq(organizations.verificationStatus, "VERIFIED")));
  const docs: SearchDoc[] = rows.map((r) => {
    const c = catById.get(r.categoryId)!;
    return { id: r.id, title: r.title, description: r.description, category: c.name, categorySlug: c.slug, sector: c.sector, attributes: r.attributes ?? {}, options: [], seller: r.seller, city: r.city, district: r.district };
  });
  const byId = new Map(rows.map((r) => [r.id, r]));
  const tiers = rows.length ? await db.select().from(priceTiers).where(inArray(priceTiers.productId, rows.map((r) => r.id))) : [];
  const minPrice = new Map<string, number>();
  for (const t of tiers) minPrice.set(t.productId, Math.min(minPrice.get(t.productId) ?? Infinity, t.unitPrice));

  // Satıcının mevcut ürünleri (taslak/pasif dahil) ve stok kodları: mükerrer kontrolü
  const own = await db.select({ id: products.id, title: products.title }).from(products).where(eq(products.sellerOrgId, orgId));
  const ownSku = own.length
    ? await db.select({ productId: productVariants.productId, sku: productVariants.sku }).from(productVariants).where(inArray(productVariants.productId, own.map((o) => o.id)))
    : [];
  const ownTok = own.map((o) => ({ ...o, tok: tokens(o.title) }));

  return list.map((raw, i) => {
    const warnings: string[] = [];
    const title = raw.title.replace(/\s+/g, " ").trim().slice(0, 140);
    if (title.length < 5) warnings.push("Başlık çok kısa");

    // Kategori: kaynaktaki kategori adı doğrudan eşleşirse o; yoksa arama motorunda ilk sonuçların oylaması
    let categoryId: string | null = null;
    let confidence = 0;
    let alternatives: { id: string; name: string }[] = [];
    const catHint = raw.category ?? raw.siteCategory?.split(" › ").pop();
    const direct = catHint ? cats.find((c) => fold(c.name) === fold(catHint) || c.slug === fold(catHint).replace(/\s+/g, "-")) : undefined;
    const q = categoryQuery(title) || title;
    const res = search(docs, q);
    let top = res.ids.slice(0, 8);
    if (!top.length) {
      // Tam başlık bulunmazsa ilk iki kelimeyle tekrar dene
      top = search(docs, q.split(/\s+/).slice(0, 2).join(" ")).ids.slice(0, 8);
    }
    const votes = new Map<string, number>();
    top.forEach((id, r) => {
      const c = byId.get(id)!.categoryId;
      votes.set(c, (votes.get(c) ?? 0) + 1 / (r + 1));
    });
    const ranked = [...votes.entries()].sort((a, b) => b[1] - a[1]);
    const total = ranked.reduce((s, [, v]) => s + v, 0);
    // Mobilya anahtar kelimesi (komodin, berjer, orta sehpa…): önce başlık, sonra kaynaktaki bölüm adı
    // Sitenin kendi kategorisi (breadcrumb'ın son halkası: "Karyola") başlıktaki kelimelerden güvenilir: önce o
    const siteLeaf = raw.siteCategory?.split(" › ").pop();
    const kwSlug = (siteLeaf ? keywordCategory(siteLeaf) : null) ?? keywordCategory(title) ?? (raw.category ? keywordCategory(raw.category) : null);
    const kw = kwSlug ? cats.find((c) => c.slug === kwSlug) : undefined;
    if (direct) {
      categoryId = direct.id;
      confidence = 1;
    } else if (kw) {
      categoryId = kw.id;
      confidence = 0.9;
    } else if (ranked.length) {
      categoryId = ranked[0]![0];
      confidence = Math.round((ranked[0]![1] / total) * 100) / 100;
    }
    alternatives = ranked
      .map(([id]) => id)
      .filter((id) => id !== categoryId)
      .slice(0, 3)
      .map((id) => ({ id, name: catById.get(id)!.name }));
    if (!categoryId) warnings.push("Kategori seçin");
    else if (confidence < 0.5) warnings.push("Kategoriyi kontrol edin");

    // Piyasa: aynı kategorideki benzer ilanların en iyi adet fiyatı aralığı
    const peer = top.filter((id) => byId.get(id)!.categoryId === categoryId && byId.get(id)!.sellerOrgId !== orgId).map((id) => minPrice.get(id)).filter((x): x is number => x != null).slice(0, 6);
    let market: ImportDraft["market"] = peer.length ? { min: Math.min(...peer), max: Math.max(...peer), n: peer.length, scope: "benzer" } : null;
    if (!market && categoryId) {
      // Benzer ilan yoksa kategorideki tüm ilanların fiyat aralığı (yalnızca öneri; satıcı fiyatını kendisi girer)
      const all = rows.filter((r) => r.categoryId === categoryId && r.sellerOrgId !== orgId).map((r) => minPrice.get(r.id)).filter((x): x is number => x != null).sort((a, b) => a - b);
      if (all.length >= 2) market = { min: all[Math.floor(all.length * 0.25)]!, max: all[Math.floor(all.length * 0.75)]!, n: all.length, scope: "kategori" };
    }

    const pack: ReturnType<typeof parsePack> = raw.single ? { packType: "KOLI", piecesPerPack: 1, packName: "adet", unit: "adet" } : parsePack(title, raw.packText);
    const piecesPerPack = pack.piecesPerPack;
    // Kg/litre/metre ambalajlarda listedeki fiyat paketindir ("25 kg çuval 1.625 TL"); pazaryeri birim (kg) fiyatı ister
    let price = raw.price ?? null;
    if (price != null && pack.unit !== "adet" && piecesPerPack > 1) {
      price = Math.round(price / piecesPerPack);
      warnings.push(`Paket fiyatı ${pack.unit} fiyatına çevrildi (÷${piecesPerPack})`);
    }
    const stockPacks = raw.stock ? Math.max(1, Math.floor(raw.stock / (pack.unit === "adet" ? piecesPerPack : 1))) : 20;

    const tok = tokens(title);
    const dupe =
      (raw.sku && ownSku.find((s) => s.sku && s.sku === raw.sku) && own.find((o) => o.id === ownSku.find((s) => s.sku === raw.sku)!.productId)) ||
      ownTok.find((o) => similar(o.tok, tok));
    if (dupe) warnings.push("Mağazanızda benzeri var");
    if (price == null) warnings.push("Fiyat girin");
    else if (market?.scope === "benzer" && price > market.max * 2.5) warnings.push("Fiyat piyasanın çok üstünde (perakende fiyat olabilir)");

    const category = categoryId ? catById.get(categoryId)! : null;
    const attributes = { ...(raw.attributes ?? {}) };
    for (const k of Object.keys(attributes)) if (!attributes[k]) delete attributes[k];
    return {
      key: `${i}-${raw.sku ?? ""}`,
      title,
      description: raw.description,
      price,
      vatIncluded: opts.vatIncluded,
      categoryId,
      categoryName: category?.name ?? null,
      categoryConfidence: confidence,
      categoryAlternatives: alternatives,
      packType: pack.packType,
      piecesPerPack,
      assortment: pack.assortment,
      unit: pack.unit,
      packName: pack.packName,
      moqPacks: raw.moq && raw.moq > 0 ? raw.moq : 1,
      stockPacks,
      sku: raw.sku,
      imageUrl: raw.imageUrl,
      images: raw.images?.length ? raw.images : raw.imageUrl ? [raw.imageUrl] : undefined,
      sourceUrl: raw.sourceUrl,
      siteCategory: raw.siteCategory,
      attributes,
      market,
      duplicateOf: dupe ? { id: dupe.id, title: dupe.title } : null,
      warnings,
    };
  });
}

/* ───────────── Toplu yayın ───────────── */

export const publishItem = z.object({
  categoryId: z.uuid(),
  title: z.string().min(5).max(140),
  description: z.string().max(4000).optional(),
  price: z.number().int().positive(),
  vatIncluded: z.boolean().default(false),
  packType: z.enum(["SERI", "KOLI"]),
  piecesPerPack: z.number().int().positive().max(100_000),
  assortment: z.record(z.string(), z.number().int().positive()).optional(),
  unit: z.enum(["adet", "kg", "litre", "metre", "paket"]),
  packName: z.string().min(2).max(20).optional(),
  moqPacks: z.number().int().positive().max(10_000),
  stockPacks: z.number().int().min(0).max(1_000_000),
  sku: z.string().max(60).optional(),
  imageUrl: z.url().optional(),
  images: z.array(z.url()).max(8).optional(),
  attributes: z.record(z.string(), z.string()).default({}),
  autoTiers: z.boolean().default(true),
});

/** Kademe önerisi: MOQ'da liste fiyatı, 5×MOQ'da %4, 10×MOQ'da %8 indirim */
export function suggestTiers(moq: number, price: number) {
  return [
    { minPacks: moq, unitPrice: price },
    { minPacks: moq * 5, unitPrice: Math.round(price * 0.96) },
    { minPacks: moq * 10, unitPrice: Math.round(price * 0.92) },
  ];
}

export async function publishImport(db: DbOrTx, orgId: string, userId: string, items: z.infer<typeof publishItem>[], publish: boolean) {
  const org = (await db.query.organizations.findFirst({ where: eq(organizations.id, orgId) }))!;
  const plan = planFor(org.membershipTier);
  const cats = new Map((await db.select().from(categories)).map((c) => [c.id, c]));
  const active = (await db.select({ id: products.id }).from(products).where(and(eq(products.sellerOrgId, orgId), eq(products.status, "ACTIVE")))).length;
  let room = plan.maxActiveProducts == null ? Infinity : Math.max(0, plan.maxActiveProducts - active);
  const created: { id: string; title: string; status: "ACTIVE" | "DRAFT" }[] = [];
  await db.transaction(async (tx) => {
    for (const it of items) {
      const cat = cats.get(it.categoryId);
      if (!cat) continue;
      const status = publish && room > 0 ? "ACTIVE" : "DRAFT";
      if (status === "ACTIVE") room--;
      const pieces = it.packType === "SERI" && it.assortment ? Object.values(it.assortment).reduce((a, b) => a + b, 0) : it.piecesPerPack;
      const [p] = await tx
        .insert(products)
        .values({
          sellerOrgId: orgId,
          categoryId: it.categoryId,
          title: it.title,
          description: it.description,
          packType: it.packType,
          piecesPerPack: pieces,
          assortment: it.packType === "SERI" ? (it.assortment ?? null) : null,
          moqPacks: it.moqPacks,
          vatRate: cat.defaultVatRate,
          vatIncluded: it.vatIncluded,
          attributes: it.attributes,
          images: it.images?.length ? it.images : it.imageUrl ? [it.imageUrl] : [],
          unit: it.unit,
          packName: it.packName,
          status,
        })
        .returning({ id: products.id });
      await tx.insert(productVariants).values({ productId: p!.id, color: "Standart", stockPacks: it.stockPacks, sku: it.sku });
      await tx.insert(priceTiers).values((it.autoTiers ? suggestTiers(it.moqPacks, it.price) : [{ minPacks: it.moqPacks, unitPrice: it.price }]).map((t) => ({ ...t, productId: p!.id })));
      created.push({ id: p!.id, title: it.title, status });
    }
    await audit(tx, userId, "IMPORT_CATALOG", "organization", orgId, { count: created.length });
  });
  const nActive = created.filter((c) => c.status === "ACTIVE").length;
  return {
    created: created.length,
    active: nActive,
    draft: created.length - nActive,
    limitHit: publish && nActive < created.length,
    plan: { name: plan.name, maxActiveProducts: plan.maxActiveProducts },
    items: created,
  };
}
