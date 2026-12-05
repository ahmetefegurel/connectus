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

/** Sitedeki ürün sayfası adresleri (en fazla `limit`) */
export async function sitemapProductUrls(origin: string, limit = 150): Promise<string[]> {
  const host = new URL(origin).host;
  const roots = new Set<string>();
  const robots = await text(`${origin}/robots.txt`);
  const disallow = robotsDisallow(robots ?? "");
  for (const m of robots?.matchAll(/^\s*sitemap:\s*(\S+)/gim) ?? []) roots.add(m[1]!);
  for (const p of ["/sitemap.xml", "/sitemap_index.xml", "/wp-sitemap.xml", "/product-sitemap.xml"]) roots.add(`${origin}${p}`);

  const pages = new Set<string>();
  const seen = new Set<string>();
  const queue = [...roots];
  while (queue.length && seen.size < 25 && pages.size < limit * 3) {
    const sm = queue.shift()!;
    if (seen.has(sm)) continue;
    seen.add(sm);
    const xml = await text(sm);
    if (!xml || !/<(urlset|sitemapindex)/i.test(xml)) continue;
    const list = locs(xml);
    if (/<sitemapindex/i.test(xml)) {
      // Ürün sitemap'leri önce ("sitemap_products_1.xml", "product-sitemap.xml", "wp-sitemap-posts-product-1.xml")
      const kids = list.sort((a, b) => Number(/product|urun/i.test(b)) - Number(/product|urun/i.test(a)));
      queue.unshift(...kids.filter((k) => /product|urun/i.test(k)));
      queue.push(...kids.filter((k) => !/product|urun/i.test(k) && !/post|blog|page|tag|author|categor|collection|image|video/i.test(k)));
    } else {
      for (const u of list) {
        try {
          const p = new URL(u);
          if (p.host === host && !SKIP_PATH.test(p.pathname) && p.pathname !== "/" && !disallow.some((d) => p.pathname.startsWith(d))) pages.add(`${p.origin}${p.pathname}`);
        } catch {
          /* bozuk adres */
        }
      }
    }
    if (pages.size && [...seen].some((s) => /product|urun/i.test(s)) && pages.size >= limit) break;
  }
  const all = [...pages];
  const productish = all.filter((u) => PRODUCT_PATH.test(new URL(u).pathname));
  if (productish.length >= 3) return productish.slice(0, limit);
  // Kök adresli ürünler (AgeSoft vb.: /lorven-kose-takimi): adında mobilya kelimesi geçen ve daha uzun (model adı içeren) adresler önce
  const score = (u: string) => {
    const slug = new URL(u).pathname.split("/").filter(Boolean).pop() ?? "";
    return (keywordCategory(slug.replace(/[-_]/g, " ")) ? 2 : 0) + (slug.split("-").length >= 3 ? 1 : 0) + (/\d{4,}/.test(slug) ? 1 : 0);
  };
  return all.sort((a, b) => score(b) - score(a)).slice(0, limit);
}

/** robots.txt'de herkese (User-agent: *) kapalı yollar: taramada atlanır */
function robotsDisallow(robots: string): string[] {
  const out: string[] = [];
  let star = false;
  for (const line of robots.split(/\r?\n/)) {
    const [k, ...rest] = line.split(":");
    const v = rest.join(":").trim();
    if (/^user-agent$/i.test(k?.trim() ?? "")) star = v === "*";
    else if (star && /^disallow$/i.test(k?.trim() ?? "") && v && v !== "/") out.push(v.replace(/\*.*$/, ""));
  }
  return out.filter(Boolean);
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

/** Sayfaları sırayla (8'er) açıp gömülü ürün verisini çıkarır */
export async function crawlProducts(urls: string[]): Promise<{ products: RawProduct[]; textOnly: { url: string; text: string }[]; visited: number }> {
  const found: RawProduct[] = [];
  const textOnly: { url: string; text: string }[] = [];
  const started = Date.now();
  let visited = 0;
  for (let i = 0; i < urls.length; i += 8) {
    if (Date.now() - started > 75_000) break; // istek süresini sınırla: ilk 75 saniyede taranan sayfalar
    const batch = await Promise.all(
      urls.slice(i, i + 8).map((u) =>
        safeFetch(u)
          .then((r) => ({ u: r.url, ex: r.status === 200 ? extractFromHtml(r.body, r.url) : null }))
          .catch(() => ({ u, ex: null })),
      ),
    );
    for (const { u, ex } of batch) {
      visited++;
      if (!ex) continue;
      if (ex.products.length) found.push(...ex.products.map((p) => ({ ...p, sourceUrl: p.sourceUrl ?? u })));
      else if (ex.text.length > 80) textOnly.push({ url: u, text: ex.text.slice(0, 4000) });
    }
  }
  return { products: dedupe(found), textOnly, visited };
}
