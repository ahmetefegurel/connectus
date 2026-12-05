import { safeFetch } from "./fetch";
import { dedupe, extractFromHtml, keywordCategory, type RawProduct } from "./parse";

/**
 * Site haritasından tüm siteyi tarama: robots.txt'deki ve bilinen yerlerdeki sitemap'ler okunur,
 * ürün sayfaları bulunur ve her sayfanın gömülü ürün verisi (schema.org JSON-LD) çıkarılır.
 * Ürün verisi olmayan sayfaların metni ayrıca döner; model (Muse) varsa onları okur.
 */

const PRODUCT_PATH = /\/(urun|urunler|product|products|p|item|magaza)\/[^/]+|[-_]p-\d+|\.html$/i;
const SKIP_PATH = /\/(blog|haber|kategori|category|collections?|pages?|sayfa|etiket|tag|author|hesabim|account|cart|sepet|iletisim|contact)(\/|$)/i;

const locs = (xml: string) => [...xml.matchAll(/<loc>\s*(?:<!\[CDATA\[)?\s*([^<\]\s]+)\s*(?:\]\]>)?\s*<\/loc>/gi)].map((m) => m[1]!.replace(/&amp;/g, "&"));

async function text(url: string): Promise<string | null> {
  try {
    const r = await safeFetch(url, "application/xml,text/xml,text/plain,*/*;q=0.5");
    return r.status === 200 ? r.body : null;
  } catch {
    return null;
  }
}

export interface SitemapEntry {
  url: string;
  /** Site haritasındaki görsel ve başlık (image:image), sayfa açılmadan ürün listesi için */
  image?: string;
  title?: string;
}
export interface SitemapResult {
  entries: SitemapEntry[];
  /** robots.txt Crawl-delay: varsa daha az paralel istek */
  crawlDelay: number;
}

const tagVal = (block: string, tag: string) => block.match(new RegExp(`<${tag}>\\s*(?:<!\\[CDATA\\[)?\\s*([\\s\\S]*?)\\s*(?:\\]\\]>)?\\s*</${tag}>`, "i"))?.[1]?.replace(/&amp;/g, "&").trim();

/**
 * Sitedeki ürün sayfaları. Sitemap index'te ürün sitemap'lerinin hepsi okunur (IdeaSoft: sitemap_product_1..N);
 * ürün sitemap'i yoksa görsel sitemap'leri (sayfa + görsel + başlık) de kullanılır. En fazla `limit` adres.
 */
export async function sitemapProductUrls(origin: string, limit = 2500): Promise<SitemapResult> {
  const host = new URL(origin).host;
  const roots = new Set<string>();
  const robots = await text(`${origin}/robots.txt`);
  const disallow = robotsDisallow(robots ?? "");
  const crawlDelay = Number(robots?.match(/crawl-delay:\s*([\d.]+)/i)?.[1] ?? 0);
  for (const m of robots?.matchAll(/^\s*sitemap:\s*(\S+)/gim) ?? []) roots.add(m[1]!);
  for (const p of ["/sitemap.xml", "/sitemap_index.xml", "/wp-sitemap.xml", "/product-sitemap.xml"]) roots.add(`${origin}${p}`);

  const pages = new Map<string, SitemapEntry>();
  const imageMeta = new Map<string, { image?: string; title?: string }>();
  const seen = new Set<string>();
  const productMaps: string[] = [];
  const imageMaps: string[] = [];
  const otherMaps: string[] = [];
  const isProductMap = (u: string) => /product|urun/i.test(u);
  const isImageMap = (u: string) => /image|gorsel/i.test(u);

  const addUrls = (xml: string, imagesOnly: boolean) => {
    for (const block of xml.split(/<\/url>/i)) {
      const loc = tagVal(block, "loc");
      if (!loc) continue;
      let p: URL;
      try {
        p = new URL(loc);
      } catch {
        continue;
      }
      if (p.host !== host || SKIP_PATH.test(p.pathname) || p.pathname === "/" || disallow.some((d) => d(p.pathname))) continue;
      const key = `${p.origin}${p.pathname}`;
      const meta = { image: tagVal(block, "image:loc"), title: tagVal(block, "image:title") ?? tagVal(block, "image:caption") };
      if (imagesOnly) {
        if (meta.image && !imageMeta.has(key)) imageMeta.set(key, meta);
      } else if (!pages.has(key)) pages.set(key, { url: key, ...meta });
    }
  };

  // 1) Kök sitemap'ler: index ise çocukları türlerine ayır
  for (const root of roots) {
    if (seen.has(root)) continue;
    seen.add(root);
    const xml = await text(root);
    if (!xml) continue;
    if (/<sitemapindex/i.test(xml)) {
      for (const k of locs(xml)) {
        if (isProductMap(k)) productMaps.push(k);
        else if (isImageMap(k)) imageMaps.push(k);
        else if (!/post|blog|page|tag|author|categor|collection|video|brand|static|marka/i.test(k)) otherMaps.push(k);
      }
    } else if (/<urlset/i.test(xml)) addUrls(xml, false);
  }
  // 2) Ürün sitemap'lerinin hepsi (4'er paralel); yoksa genel sitemap'ler
  const deadline = Date.now() + 45_000; // site haritası aşaması en fazla 45 sn
  const read = async (list: string[], imagesOnly: boolean, max: number) => {
    const todo = list.filter((u) => !seen.has(u)).slice(0, max);
    for (let i = 0; i < todo.length && (imagesOnly || pages.size < limit) && Date.now() < deadline; i += 6) {
      const xmls = await Promise.all(todo.slice(i, i + 6).map((u) => (seen.add(u), text(u))));
      for (const x of xmls) if (x && /<urlset/i.test(x)) addUrls(x, imagesOnly);
    }
  };
  await read(productMaps, false, 30);
  if (!productMaps.length) await read(otherMaps, false, 10);
  // 3) Ürün sayfası adı/görseli eksikse görsel sitemap'lerinden tamamla (sayfa açmadan liste için)
  const needMeta = [...pages.values()].filter((e) => !e.image).length;
  if (imageMaps.length && needMeta > 20) await read(imageMaps, true, 60);
  for (const [k, m] of imageMeta) {
    const e = pages.get(k);
    if (e) (e.image ??= m.image), (e.title ??= m.title);
  }

  const all = [...pages.values()];
  const productish = all.filter((e) => PRODUCT_PATH.test(new URL(e.url).pathname));
  if (productMaps.length || productish.length >= 3) return { entries: (productMaps.length ? all : productish).slice(0, limit), crawlDelay };
  // Kök adresli ürünler (AgeSoft vb.: /lorven-kose-takimi): adında mobilya kelimesi geçen ve daha uzun (model adı içeren) adresler önce
  const score = (u: string) => {
    const slug = new URL(u).pathname.split("/").filter(Boolean).pop() ?? "";
    return (keywordCategory(slug.replace(/[-_]/g, " ")) ? 2 : 0) + (slug.split("-").length >= 3 ? 1 : 0) + (/\d{4,}/.test(slug) ? 1 : 0);
  };
  return { entries: all.sort((a, b) => score(b.url) - score(a.url)).slice(0, Math.min(limit, 300)), crawlDelay };
}

/** Adresten okunur ürün adı: /urun/lilya-uclu-koltuk-gri → "Lilya Uclu Koltuk Gri" (Muse varsa düzeltir) */
export function titleFromUrl(u: string): string {
  const slug = decodeURIComponent(new URL(u).pathname.split("/").filter(Boolean).pop() ?? "").replace(/\.html?$/, "").replace(/[-_]?p-?\d+$/, "").replace(/[-_]+/g, " ").replace(/\b[a-z]{0,3}\d{5,}\w*\b/gi, "").trim();
  return slug.replace(/\b\p{L}/gu, (c) => c.toLocaleUpperCase("tr"));
}

/**
 * robots.txt'de herkese (User-agent: *) kapalı yollar, eşleştirici olarak.
 * Joker karakterli kurallar ("/*?sort=", "/panel/*", "/*.pdf$") desene çevrilir; eskiden "*" sonrası kesilince
 * "/*?sort=" kuralı "/" olup TÜM siteyi kapatıyordu (Bellona'da 39 ürün gelmesinin sebebi).
 */
export function robotsDisallow(robots: string): ((path: string) => boolean)[] {
  const out: ((path: string) => boolean)[] = [];
  let star = false;
  let lastWasAgent = false;
  for (const raw of robots.split(/\r?\n/)) {
    const line = raw.replace(/#.*$/, "").trim();
    const idx = line.indexOf(":");
    if (idx < 0) continue;
    const k = line.slice(0, idx).trim().toLowerCase();
    const v = line.slice(idx + 1).trim();
    if (k === "user-agent") {
      // Ardışık user-agent satırları aynı gruba aittir
      star = lastWasAgent ? star || v === "*" : v === "*";
      lastWasAgent = true;
      continue;
    }
    lastWasAgent = false;
    if (!star || k !== "disallow" || !v || v === "/") continue;
    if (!/[*$]/.test(v)) {
      out.push((p) => p.startsWith(v));
      continue;
    }
    const re = new RegExp("^" + v.replace(/[.+?^{}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*").replace(/\\\$$/, "$"));
    out.push((p) => re.test(p));
  }
  return out;
}

/** Sitemap yoksa: ana sayfadaki bağlantılardan ürün olabilecekler (kök adresli ürünler dahil) */
export function homepageCandidates(html: string, baseUrl: string, limit = 60): string[] {
  const base = new URL(baseUrl);
  const out = new Set<string>();
  for (const m of html.matchAll(/<a[^>]+href=["']([^"'#?]+)["']/gi)) {
    try {
      const u = new URL(m[1]!, base);
      const slug = u.pathname.split("/").filter(Boolean).pop() ?? "";
      if (u.host !== base.host || SKIP_PATH.test(u.pathname) || !slug) continue;
      if (PRODUCT_PATH.test(u.pathname) || (keywordCategory(slug.replace(/[-_]/g, " ")) && slug.split("-").length >= 3)) out.add(`${u.origin}${u.pathname}`);
    } catch {
      /* bozuk bağlantı */
    }
    if (out.size >= limit) break;
  }
  return [...out];
}

/**
 * Sayfaları açıp gömülü ürün verisini çıkarır. Süre sınırı dolunca durur; açılamayan sayfalar
 * çağıran tarafından site haritası bilgisiyle (ad + görsel) listeye eklenir.
 */
export async function crawlProducts(
  urls: string[],
  opts: { parallel?: number; budgetMs?: number; maxPages?: number; firstOnly?: boolean; onProgress?: (visited: number, found: number) => void } = {},
): Promise<{ products: RawProduct[]; textOnly: { url: string; text: string }[]; visited: number; done: Set<string> }> {
  const parallel = opts.parallel ?? 8;
  const budget = opts.budgetMs ?? 75_000;
  const list = urls.slice(0, opts.maxPages ?? 600);
  const found: RawProduct[] = [];
  const textOnly: { url: string; text: string }[] = [];
  const done = new Set<string>();
  const started = Date.now();
  let visited = 0;
  for (let i = 0; i < list.length; i += parallel) {
    if (Date.now() - started > budget) break;
    const batch = await Promise.all(
      list.slice(i, i + parallel).map((u) =>
        safeFetch(u)
          .then((r) => ({ u, ex: r.status === 200 ? extractFromHtml(r.body, r.url) : null }))
          .catch(() => ({ u, ex: null })),
      ),
    );
    for (const { u, ex } of batch) {
      visited++;
      if (!ex) continue;
      if (ex.products.length) {
        done.add(u);
        // Ürün sayfasında ilk ürün o sayfanındır (benzer ürün listeleri de JSON-LD taşıyabilir)
        const got = opts.firstOnly ? ex.products.slice(0, 1) : ex.products;
        found.push(...got.map((p) => ({ ...p, sourceUrl: p.sourceUrl ?? u })));
      } else if (ex.text.length > 80) textOnly.push({ url: u, text: ex.text.slice(0, 4000) });
    }
    opts.onProgress?.(visited, found.length);
  }
  return { products: dedupe(found), textOnly, visited, done };
}
