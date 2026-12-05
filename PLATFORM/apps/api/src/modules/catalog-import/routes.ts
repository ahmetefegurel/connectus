import { randomUUID } from "node:crypto";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { requireOrgType } from "../../app";
import { AppError, badRequest } from "../../lib/core";
import { AiError } from "../ai/llm";
import { safeFetch, tryJson } from "./fetch";
import { blockedReason, dedupe, extractFromHtml, fromShopify, fromWoo, parseTextCatalog, productLinks, rowsToProducts, type RawProduct } from "./parse";
import { crawlProducts, homepageCandidates, homepageCategories, listingPrices, sitemapProductUrls, titleFromUrl } from "./crawl";
import { saveJpeg } from "./media";
import { layoutToProducts, readLayoutCatalog } from "./pdf-layout";
import { enrich, extractFromImage, extractFromText, MAX_IMPORT, pdfText, polishWithModel, publishImport, publishItem } from "./service";

/** Base64 dahil; basılı kataloglar (InDesign PDF) 60-70 MB olabiliyor */
interface Progress {
  phase?: string;
  /** Site haritasındaki ürün adresi sayısı */
  total?: number;
  visited?: number;
  found?: number;
}
interface Job {
  id: string;
  orgId: string;
  status: "running" | "done" | "error";
  progress: Progress;
  started: number;
  result?: unknown;
  error?: string;
}
/** Süreç içi iş listesi (demo ölçeği; çok sunuculu kurulumda kuyruk/Redis) */
const jobs = new Map<string, Job>();

const FILE_LIMIT = 100 * 1024 * 1024;

/**
 * Katalog içe aktarma: satıcı web sitesini, PDF/fotoğraf kataloğunu ya da Excel listesini verir;
 * ürünler çıkarılır, kategori/paket/piyasa fiyatı/mükerrer eşleştirmesi yapılır, kontrol ekranında düzenlenip toplu yayınlanır.
 */
export async function catalogImportRoutes(app: FastifyInstance) {
  const { db } = app.ctx;
  const seller = { preHandler: requireOrgType("SELLER") };
  const wrap = async <T>(fn: () => Promise<T>) => {
    try {
      return await fn();
    } catch (e) {
      if (e instanceof AiError) throw new AppError(502, "AI_ERROR", e.message);
      throw e;
    }
  };

  /** Web sitesinden aktarma. Uzun sürebildiği için arka plan işi olarak da çalışır; `progress` canlı durum yazar. */
  const importFromUrl = async (url: string, orgId: string, progress: (p: Progress) => void = () => undefined) => {
    progress({ phase: "Site açılıyor" });
    const page = await safeFetch(url);
    const blocked = blockedReason(page.status, page.body);
    if (blocked && /bot korumalı/.test(blocked)) throw badRequest("SITE_BLOCKED", blocked);
    if (page.status >= 400) throw badRequest("FETCH_FAILED", `Site ${page.status} döndü`);
    const origin = new URL(page.url).origin;
    let products: RawProduct[] = [];
    let method = "";

    // 1) Doğrudan ürün akışı (JSON adresi verilmişse)
    if (/json/.test(page.contentType)) {
      const j = JSON.parse(page.body);
      products = Array.isArray(j) ? fromWoo(j) : fromShopify(j, origin);
      method = Array.isArray(j) ? "WooCommerce API" : "Shopify ürün akışı";
    }
    // 2) Bilinen e-ticaret altyapıları: tüm ürünler sayfa sayfa (Shopify 250'lik, WooCommerce 100'lük)
    if (!products.length && /shopify|\/cdn\/shop\//i.test(page.body)) {
      const coll = new URL(page.url).pathname.match(/^\/collections\/[^/]+/)?.[0] ?? "";
      for (let p = 1; p <= 8; p++) {
        const got = fromShopify(await tryJson(`${origin}${coll}/products.json?limit=250&page=${p}`), origin);
        products.push(...got);
        if (got.length < 250) break;
      }
      progress({ found: products.length });
      if (products.length) method = `Shopify ürün akışı${coll ? ` (${coll.split("/")[2]})` : ", tüm mağaza"}`;
    }
    if (!products.length && /woocommerce|wp-content/i.test(page.body)) {
      for (let p = 1; p <= 4; p++) {
        const got = fromWoo(await tryJson(`${origin}/wp-json/wc/store/v1/products?per_page=100&page=${p}`));
        products.push(...got);
        if (got.length < 100) break;
      }
      if (products.length) method = "WooCommerce mağaza API'si";
    }
    const html = extractFromHtml(page.body, page.url);
    const real = app.ctx.llm && !("isMock" in app.ctx.llm) ? app.ctx.llm : null;
    // 3) Tüm site: site haritasındaki TÜM ürünler. Sayfalar süre elverdiğince açılıp fiyat/açıklama okunur;
    //    açılamayanlar site haritasındaki ad + görselle listeye girer (fiyatı satıcı tamamlar)
    if (!products.length) {
      progress({ phase: "Site haritası okunuyor" });
      const sm = await sitemapProductUrls(origin);
      if (sm.entries.length >= 3) {
        // a) Kategori sayfalarından toplu fiyat (bir istekte onlarca ürün)
        const pathOf = (u: string) => new URL(u).pathname;
        const productPaths = new Set(sm.entries.map((e) => pathOf(e.url)));
        const categories = sm.categories.length ? sm.categories : homepageCategories(page.body, page.url);
        let listing = new Map<string, { price: number; category?: string }>();
        if (categories.length) {
          progress({ phase: `${categories.length} kategori sayfasından fiyatlar okunuyor`, total: sm.entries.length, visited: 0, found: 0 });
          listing = await listingPrices(categories, (p) => productPaths.has(p), {
            parallel: sm.crawlDelay ? 3 : 5,
            budgetMs: 90_000,
            onProgress: (pages, priced) => progress({ phase: `Kategori sayfaları: ${pages} sayfa`, found: priced }),
          });
        }
        // b) Ürün sayfaları: fiyatı hâlâ bilinmeyenler önce
        const urls = sm.entries.map((e) => e.url).sort((x, y) => Number(listing.has(pathOf(x))) - Number(listing.has(pathOf(y))));
        progress({ phase: "Ürün sayfaları okunuyor", total: sm.entries.length, visited: 0, found: listing.size });
        const crawl = await crawlProducts(urls, {
          parallel: sm.crawlDelay ? 6 : 10,
          // Fiyatların çoğu liste sayfalarından geldiyse ayrıntı (açıklama, kategori yolu) için kısa bir tur yeter
          budgetMs: listing.size >= sm.entries.length * 0.8 ? 45_000 : 200_000,
          maxPages: 2500,
          firstOnly: true,
          onProgress: (visited, found) => progress({ visited, found }),
        });
        if (real && crawl.textOnly.length) progress({ phase: `Veri içermeyen ${Math.min(40, crawl.textOnly.length)} sayfayı ${real.model} okuyor` });
        products = crawl.products;
        let viaModel = 0;
        // Gömülü ürün verisi olmayan sayfaları model okur (en fazla 40 sayfa, 6'şar paralel)
        if (real && crawl.textOnly.length) {
          const pages = crawl.textOnly.slice(0, 40);
          for (let k = 0; k < pages.length; k += 6) {
            const got = await Promise.all(
              pages.slice(k, k + 6).map((pg) =>
                extractFromText(db, real, orgId, pg.text, pg.url)
                  .then((r) => r.products.slice(0, 1).map((x) => ({ ...x, sourceUrl: pg.url })))
                  .catch(() => []),
              ),
            );
            got.forEach((g, n) => g.length && (viaModel++, crawl.done.add(pages[k + n]!.url), products.push(...g)));
          }
        }
        // Açılamayan / okunamayan ürün sayfaları: site haritasındaki bilgiyle (fiyatsız)
        const byUrl = new Map(sm.entries.map((e) => [e.url, e]));
        let fromMap = 0;
        for (const e of sm.entries) {
          if (crawl.done.has(e.url)) continue;
          products.push({ title: e.title || titleFromUrl(e.url), imageUrl: e.image, sourceUrl: e.url, price: null });
          fromMap++;
        }
        // Marka adı ya da tekrar eden genel başlıklar ("Bellona"): adresten okunan ada çevrilir; eksik görsel site haritasından
        const brand = new URL(origin).hostname.replace(/^www\./, "").split(".")[0]!.toLocaleLowerCase("tr");
        const count = new Map<string, number>();
        for (const p of products) count.set(p.title.toLocaleLowerCase("tr").trim(), (count.get(p.title.toLocaleLowerCase("tr").trim()) ?? 0) + 1);
        for (const p of products) {
          const t = p.title.toLocaleLowerCase("tr").trim();
          const generic = t === brand || t.length < 4 || ((count.get(t) ?? 0) >= 5 && t.split(/\s+/).length <= 3);
          if (generic && p.sourceUrl) p.title = titleFromUrl(p.sourceUrl);
          if (!p.imageUrl && p.sourceUrl) p.imageUrl = byUrl.get(p.sourceUrl.split("?")[0]!)?.image;
        }
        // Liste sayfasından gelen fiyat ve kategori: ürün sayfasında fiyat bulunamayanlara
        let pricedFromList = 0;
        for (const p of products) {
          const l = p.sourceUrl ? listing.get(pathOf(p.sourceUrl)) : undefined;
          if (!l) continue;
          if (p.price == null) (p.price = l.price), pricedFromList++;
          p.siteCategory ??= l.category;
        }
        products = dedupe(products.filter((p) => p.title.length >= 4));
        if (products.length)
          method = `Tüm site: ${sm.entries.length} ürün adresi (site haritası), ${listing.size} fiyat kategori sayfalarından, ${crawl.done.size} ürün sayfası ayrıntılı okundu${viaModel ? ` (${viaModel}'i ${real!.model} ile)` : ""}${fromMap ? `, ${fromMap} ürün ad + görselle${pricedFromList ? ` (${pricedFromList}'i liste fiyatıyla)` : ""}` : ""}`;
      }
    }
    // 4) Sayfadaki yapılandırılmış veri (schema.org JSON-LD / Open Graph)
    if (!products.length && html.products.length > 1) (products = html.products), (method = html.method);
    // 5) Liste sayfası: ürün bağlantılarını gez
    if (!products.length) {
      const links = [...new Set([...productLinks(page.body, page.url, 60), ...homepageCandidates(page.body, page.url)])].slice(0, 80);
      if (links.length >= 2) {
        const crawl = await crawlProducts(links);
        products = crawl.products;
        if (real && crawl.textOnly.length) {
          const got = await Promise.all(crawl.textOnly.slice(0, 20).map((pg) => extractFromText(db, real, orgId, pg.text, pg.url).then((r) => r.products.slice(0, 3).map((x) => ({ ...x, sourceUrl: pg.url }))).catch(() => [])));
          products = dedupe([...products, ...got.flat()]);
        }
        if (products.length) method = `Ana sayfadaki ${crawl.visited} ürün sayfası tarandı${real ? `, metinler ${real.model} ile` : ""}`;
      }
    }
    if (!products.length && html.products.length) (products = html.products), (method = html.method);
    // 6) Hiçbiri yoksa: sayfa metnini model yapılandırır
    if (!products.length && html.text.length > 40) {
      if (app.ctx.llm) {
        products = (await wrap(() => extractFromText(db, app.ctx.llm!, orgId, html.text, page.url))).products;
        method = `AI ile sayfa metninden (${app.ctx.llm.model})`;
      } else {
        products = parseTextCatalog(html.text);
        method = "Sayfa metninden fiyat listesi";
      }
    }
    if (real && products.length) progress({ phase: `${real.model} ilan başlıklarını yazıyor`, found: products.length });
    // Muse ilan dilini düzenler (başlık, açıklama, ürün olmayanı eleme); fiyat ve ölçüye dokunmaz
    if (real && products.length) {
      // İlk 200 ürün (süre): kalanlar kaynak başlığıyla
      const head = await polishWithModel(db, real, orgId, products.slice(0, 200)).catch(() => products.slice(0, 200));
      products = [...head, ...products.slice(200)];
      method += ` · başlıklar ${real.model} ile`;
    }
    if (!products.length)
      throw badRequest("NO_PRODUCTS", blocked ?? (real ? "Bu sitede ürün bulunamadı. Bir kategori sayfasının adresini deneyin." : "Bu sitede gömülü ürün verisi bulunamadı. Muse bağlıyken sayfa metinleri de okunur; ya da bir kategori sayfasının adresini deneyin."));
    progress({ phase: "Kategoriler ve fiyatlar eşleştiriliyor", found: products.length });
    const items = await enrich(db, orgId, products, { vatIncluded: true, llm: app.ctx.llm });
    return { source: page.url, method, total: products.length, items };
  };

  // Eski tek istekli uç (site testi betiği): sonuna kadar bekler
  app.post("/seller/catalog-import/url", seller, async (req) => {
    const { url } = z.object({ url: z.string().min(4).max(500) }).parse(req.body);
    return importFromUrl(url, req.user.orgId);
  });

  // Arka plan işi: başlat → durum sorgula (arayüz 1,5 sn'de bir sorar; büyük sitelerde zaman aşımı olmaz)
  app.post("/seller/catalog-import/url/start", seller, async (req) => {
    const { url } = z.object({ url: z.string().min(4).max(500) }).parse(req.body);
    const id = randomUUID();
    const job: Job = { id, orgId: req.user.orgId, status: "running", progress: { phase: "Başlıyor" }, started: Date.now() };
    jobs.set(id, job);
    for (const [k, j] of jobs) if (Date.now() - j.started > 30 * 60_000) jobs.delete(k);
    importFromUrl(url, job.orgId, (p) => (job.progress = { ...job.progress, ...p }))
      .then((r) => ((job.status = "done"), (job.result = r)))
      .catch((e: unknown) => ((job.status = "error"), (job.error = e instanceof Error ? e.message : String(e))));
    return { jobId: id };
  });
  app.get("/seller/catalog-import/jobs/:id", seller, async (req) => {
    const job = jobs.get((req.params as { id: string }).id);
    if (!job || job.orgId !== req.user.orgId) throw badRequest("NO_JOB", "İş bulunamadı (sunucu yeniden başlamış olabilir). Tekrar deneyin.");
    return { status: job.status, progress: job.progress, seconds: Math.round((Date.now() - job.started) / 1000), result: job.result, error: job.error };
  });

  app.post("/seller/catalog-import/file", { ...seller, bodyLimit: FILE_LIMIT + 8192 }, async (req) => {
    const body = z
      .object({
        name: z.string().max(200),
        data: z
          .string()
          .regex(/^data:(application\/pdf|image\/(jpeg|png|webp)|text\/(plain|csv));base64,/, "PDF, JPG, PNG veya TXT yükleyin")
          .max(FILE_LIMIT, "Dosya 70 MB'tan küçük olmalı"),
      })
      .parse(req.body);
    const orgId = req.user.orgId;
    const mime = body.data.slice(5, body.data.indexOf(";"));
    const buf = Buffer.from(body.data.slice(body.data.indexOf(",") + 1), "base64");
    let products: RawProduct[];
    let method: string;
    let layout: Awaited<ReturnType<typeof readLayoutCatalog>> = [];
    if (mime.startsWith("image/")) {
      const r = await wrap(() => extractFromImage(db, app.ctx.llm, orgId, body.data));
      products = r.products;
      method = r.method;
    } else if (mime === "application/pdf" && (layout = await readLayoutCatalog(buf).catch(() => [])).reduce((a, g) => a + g.items.length, 0) >= 3) {
      // Ölçü tablolu katalog: ad, ölçü ve fotoğraf konumdan okunur; model yalnızca başlık/açıklama dilini düzenler
      const base = `${req.protocol}://${req.headers.host}`;
      const urls = new Map<number, string>();
      await Promise.all(layout.map(async (g, i) => g.image && urls.set(i, `${base}/media/${await saveJpeg(g.image.jpeg)}`)));
      products = layoutToProducts(layout, (g) => urls.get(layout.indexOf(g)));
      const groups = layout.length;
      if (app.ctx.llm && !("isMock" in app.ctx.llm)) {
        const llm = app.ctx.llm;
        products = await wrap(() => polishWithModel(db, llm, orgId, products));
        method = `PDF katalog: ${groups} koleksiyon grubu, ölçü + fotoğraf; başlıklar ${llm.model} ile`;
      } else {
        method = `PDF katalog: ${groups} koleksiyon grubu, ölçü + fotoğraf (kurallı okuma)`;
      }
    } else {
      const text = mime === "application/pdf" ? await pdfText(buf) : buf.toString("utf8");
      if (text.replace(/\s/g, "").length < 30) throw badRequest("SCANNED_PDF", "PDF'te metin yok (taranmış olabilir). Sayfaların fotoğrafını ya da ekran görüntüsünü yükleyin.");
      if (app.ctx.llm) {
        products = (await wrap(() => extractFromText(db, app.ctx.llm!, orgId, text, body.name))).products;
        method = `${mime === "application/pdf" ? "PDF metni" : "Metin"} + AI (${app.ctx.llm.model})`;
      } else {
        products = parseTextCatalog(text);
        method = "PDF metni (kurallı ayrıştırma)";
      }
    }
    if (!products.length) throw badRequest("NO_PRODUCTS", "Dosyada ürün ve fiyat satırı bulunamadı.");
    const items = await enrich(db, orgId, dedupe(products), { vatIncluded: false, llm: app.ctx.llm });
    return { source: body.name, method, total: products.length, items };
  });

  app.post("/seller/catalog-import/rows", { ...seller, bodyLimit: 4 * 1024 * 1024 }, async (req) => {
    const body = z
      .object({
        name: z.string().max(200).default("tablo"),
        headers: z.array(z.string().max(200)).min(1).max(60),
        rows: z.array(z.array(z.unknown()).max(60)).min(1).max(5000),
      })
      .parse(req.body);
    const { products, mapping } = rowsToProducts(body.headers, body.rows);
    if (!products.length) throw badRequest("NO_PRODUCTS", "Tabloda ürün adı sütunu bulunamadı.");
    const items = await enrich(db, req.user.orgId, products, { vatIncluded: false, llm: app.ctx.llm });
    return { source: body.name, method: "Excel/CSV sütun eşleştirme", mapping, total: products.length, items };
  });

  app.post("/seller/catalog-import/publish", { ...seller, bodyLimit: 10 * 1024 * 1024 }, async (req) => {
    const body = z.object({ items: z.array(publishItem).min(1).max(MAX_IMPORT), publish: z.boolean().default(true) }).parse(req.body);
    return publishImport(db, req.user.orgId, req.user.userId, body.items, body.publish);
  });
}
