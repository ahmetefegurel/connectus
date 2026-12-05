/**
 * Katalog içe aktarma: deterministik ayrıştırıcılar (model gerektirmez).
 * Web sitesi (JSON-LD, Open Graph, Shopify, WooCommerce), Excel/CSV satırları ve düz metin fiyat listesi
 * aynı ara biçime (RawProduct) dönüşür; sonra kategori eşleştirme ve kontrol ekranına gider.
 */

export interface RawProduct {
  title: string;
  description?: string;
  /** Adet fiyatı, kuruş (KDV durumu bilinmiyorsa hariç varsayılır) */
  price?: number | null;
  currency?: string;
  imageUrl?: string;
  sku?: string;
  stock?: number | null;
  category?: string;
  /** Kaynaktaki paket bilgisi ("Koli 24", "12'li", "seri S-XL") */
  packText?: string;
  attributes?: Record<string, string>;
  sourceUrl?: string;
  /** Ek görseller (galeri) */
  images?: string[];
  /** Kaynak sitedeki kategori yolu (breadcrumb): "Koltuk Takımları › Üçlü Koltuk" */
  siteCategory?: string;
  /** Tek parça satılan ürün (mobilya): "3'lü koltuk" gibi ifadeler koli içi adet sayılmaz */
  single?: boolean;
}

/* ───────────── Fiyat ───────────── */

/** "1.250,00 TL", "₺45,90", "45.90", "1250 TL" → kuruş */
export function parsePrice(input: unknown): number | null {
  if (typeof input === "number") return Number.isFinite(input) && input > 0 ? Math.round(input * 100) : null;
  if (typeof input !== "string") return null;
  let s = input.replace(/\s/g, "").replace(/(TL|TRY|₺|tl|try)/g, "");
  const m = s.match(/\d[\d.,]*/);
  if (!m) return null;
  s = m[0];
  const lastComma = s.lastIndexOf(",");
  const lastDot = s.lastIndexOf(".");
  if (lastComma > -1 && lastDot > -1) {
    // Hangisi sondaysa ondalık ayırıcı odur
    s = lastComma > lastDot ? s.replace(/\./g, "").replace(",", ".") : s.replace(/,/g, "");
  } else if (lastComma > -1) {
    // "45,90" ondalık; "1,250" binlik (3 hane)
    s = /,\d{3}$/.test(s) && !/,\d{1,2}$/.test(s) ? s.replace(/,/g, "") : s.replace(",", ".");
  } else if (lastDot > -1 && /\.\d{3}$/.test(s) && s.split(".").length > 1 && !/\.\d{1,2}$/.test(s)) {
    s = s.replace(/\./g, ""); // "1.250" → 1250
  }
  const v = Number(s);
  return Number.isFinite(v) && v > 0 && v < 10_000_000 ? Math.round(v * 100) : null;
}

/* ───────────── Paket / birim ───────────── */

export interface PackInfo {
  packType: "SERI" | "KOLI";
  piecesPerPack: number;
  packName: string;
  unit: "adet" | "kg" | "litre" | "metre" | "paket";
  assortment?: Record<string, number>;
}

const SIZE_RUN = ["XS", "S", "M", "L", "XL", "XXL", "3XL"];

/** Başlık + paket metninden paket yapısı çıkarır. Bulamazsa 1 adetlik koli döner (satıcı düzeltir). */
export function parsePack(title: string, packText = ""): PackInfo {
  const t = foldTr(`${title} ${packText}`);
  // Giyim serisi: "S-M-L-XL", "36-44", "seri"
  const sizes = t.toUpperCase().match(/\b(XS|S|M|L|XL|XXL|3XL)\s*[-/]\s*(XS|S|M|L|XL|XXL|3XL)\b/);
  if (sizes || /\bseri\b/.test(t)) {
    let run = ["S", "M", "L", "XL"];
    if (sizes) {
      const a = SIZE_RUN.indexOf(sizes[1]!);
      const b = SIZE_RUN.indexOf(sizes[2]!);
      if (a > -1 && b > a) run = SIZE_RUN.slice(a, b + 1);
    }
    const nums = t.match(/\b(3[4-9]|4[0-8])\s*[-/]\s*(3[4-9]|4[0-8])\b/);
    if (nums) {
      run = [];
      for (let n = Number(nums[1]); n <= Number(nums[2]); n += 2) run.push(String(n));
    }
    const assortment = Object.fromEntries(run.map((s, i) => [s, i === 0 || i === run.length - 1 ? 1 : 2]));
    return { packType: "SERI", piecesPerPack: Object.values(assortment).reduce((a, b) => a + b, 0), packName: "seri", unit: "adet", assortment };
  }
  const kg = t.match(/(\d+(?:[.,]\d+)?)\s*kg\b/);
  const lt = t.match(/(\d+(?:[.,]\d+)?)\s*(?:lt|litre|l)\b/);
  const whole = (m: RegExpMatchArray | null) => !!m && Number.isInteger(Number(m[1]!.replace(",", ".")));
  if (/\b(kasa|cuval)\b/.test(t) && kg && whole(kg)) return { packType: "KOLI", piecesPerPack: Math.round(Number(kg[1]!.replace(",", "."))), packName: /kasa/.test(t) ? "kasa" : "çuval", unit: "kg" };
  if (/\bteneke\b/.test(t) && lt && whole(lt)) return { packType: "KOLI", piecesPerPack: Math.round(Number(lt[1]!.replace(",", "."))), packName: "teneke", unit: "litre" };
  if (/\b(top|metre)\b/.test(t)) {
    const m = t.match(/(\d+)\s*(?:m|metre|mt)\b/);
    return { packType: "KOLI", piecesPerPack: m ? Number(m[1]) : 50, packName: "top", unit: "metre" };
  }
  const koli =
    t.match(/(?:koli|paket|kutu|duzine)\s*(?:ici)?\s*(\d{1,4})/) ??
    // "3'lü koltuk", "2'li kollu modül" kişi/oturum sayısıdır, koli içi değil
    t.match(/(\d{1,4})\s*(?:'|’)?\s*(?:li|lu)\b(?!\s*(?:koltuk|kanepe|kollu|modul|oturum|kisilik|sedir|cekyat))/) ??
    t.match(/\bx\s*(\d{1,4})\b/) ??
    t.match(/(\d{1,4})\s*(?:adet|ad\.?)\s*(?:\/|x)?\s*(?:koli|paket|kutu)/);
  if (/\bduzine\b/.test(t) && !koli) return { packType: "KOLI", piecesPerPack: 12, packName: "düzine", unit: "adet" };
  if (koli) {
    const n = Number(koli[1]);
    if (n >= 1 && n <= 5000) return { packType: "KOLI", piecesPerPack: n, packName: /paket/.test(t) ? "paket" : /kutu/.test(t) ? "kutu" : "koli", unit: "adet" };
  }
  if (kg && whole(kg) && /\bkg\b/.test(t) && !/\d+\s*(gr|g)\b/.test(t)) return { packType: "KOLI", piecesPerPack: Math.max(1, Math.round(Number(kg[1]!.replace(",", ".")))), packName: "paket", unit: "kg" };
  return { packType: "KOLI", piecesPerPack: 1, packName: "adet", unit: "adet" };
}

/* ───────────── Excel / CSV ───────────── */

/** Başlık eşanlamları → alan */
/** Başlık eşanlamları → alan (başlıklar Türkçe harflerden arındırılıp küçültülerek karşılaştırılır) */
const HEADER_MAP: [string, RegExp][] = [
  ["sku", /^(sku|stok kodu|urun kodu|kod|barkod|barcode|model kodu|referans|stok no)$/],
  ["title", /^(urun|urun adi|urun ismi|urun tanimi|stok adi|malzeme adi|malzeme|adi|ad|isim|baslik|tanim|product|title|name|model)$/],
  ["price", /^(fiyat|birim fiyat|toptan fiyat|toptan fiyati|satis fiyati|liste fiyati|price|tutar|adet fiyati|bayi fiyati|kdv haric fiyat|fiyat tl|birim fiyat tl)$/],
  ["stock", /^(stok|stock|miktar|mevcut|envanter|qty|quantity|stok adedi|stok miktari)$/],
  ["description", /^(aciklama|detay|description|urun aciklamasi|ozellikler)$/],
  ["category", /^(kategori|category|grup|urun grubu|reyon)$/],
  ["imageUrl", /^(resim|gorsel|fotograf|image|image url|gorsel url|resim linki|resim url)$/],
  ["packText", /^(paket|koli|koli ici|koli adedi|ambalaj|birim|paketleme|seri|asorti|paket ici)$/],
  ["moq", /^(min|minimum|min siparis|minimum siparis|moq|asgari siparis)$/],
];

const foldTr = (s: string) =>
  s
    .toLocaleLowerCase("tr")
    .replace(/[çğıöşüâîû]/g, (c) => ({ ç: "c", ğ: "g", ı: "i", ö: "o", ş: "s", ü: "u", â: "a", î: "i", û: "u" })[c] ?? c)
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "");

export function mapHeaders(headers: string[]): Record<string, number> {
  const map: Record<string, number> = {};
  headers.forEach((h, i) => {
    const clean = foldTr(String(h ?? "")).replace(/\(.*?\)/g, " ").replace(/[^a-z0-9 ]/g, " ").replace(/\s+/g, " ").trim();
    for (const [field, re] of HEADER_MAP) if (map[field] === undefined && re.test(clean)) {
      map[field] = i;
      break;
    }
  });
  return map;
}

export function rowsToProducts(headers: string[], rows: unknown[][]): { products: (RawProduct & { moq?: number })[]; mapping: Record<string, string> } {
  const map = mapHeaders(headers);
  if (map.title === undefined) {
    // En çok metin içeren sütun ürün adıdır
    let best = -1;
    let bestLen = 0;
    headers.forEach((_, i) => {
      const len = rows.slice(0, 20).reduce<number>((a, r) => a + (typeof r[i] === "string" && !parsePrice(r[i] as string) ? String(r[i]).length : 0), 0);
      if (len > bestLen) (best = i), (bestLen = len);
    });
    if (best > -1) map.title = best;
  }
  const cell = (r: unknown[], f: string) => (map[f] === undefined ? undefined : r[map[f]!]);
  const products = rows
    .map((r) => {
      const title = String(cell(r, "title") ?? "").trim();
      if (title.length < 3) return null;
      const stock = Number(String(cell(r, "stock") ?? "").replace(/[^\d]/g, ""));
      const moq = Number(String(cell(r, "moq") ?? "").replace(/[^\d]/g, ""));
      return {
        title,
        sku: cell(r, "sku") != null ? String(cell(r, "sku")) : undefined,
        price: parsePrice(cell(r, "price")),
        stock: Number.isFinite(stock) && stock > 0 ? stock : null,
        description: cell(r, "description") ? String(cell(r, "description")) : undefined,
        category: cell(r, "category") ? String(cell(r, "category")) : undefined,
        imageUrl: /^https?:\/\//.test(String(cell(r, "imageUrl") ?? "")) ? String(cell(r, "imageUrl")) : undefined,
        packText: cell(r, "packText") ? String(cell(r, "packText")) : undefined,
        moq: moq > 0 ? moq : undefined,
      };
    })
    .filter((x): x is NonNullable<typeof x> => !!x);
  return { products, mapping: Object.fromEntries(Object.entries(map).map(([f, i]) => [f, headers[i] ?? ""])) };
}

/* ───────────── Düz metin (PDF / OCR) ───────────── */

const PRICE_RE = /(?:₺\s*)?(\d{1,3}(?:\.\d{3})+(?:,\d{1,2})?|\d+(?:[.,]\d{1,2})?)\s*(?:TL|₺|TRY)(?![\p{L}])|₺\s*(\d{1,3}(?:\.\d{3})+(?:,\d{1,2})?|\d+(?:[.,]\d{1,2})?)/iu;

/**
 * Fiyat listesi / katalog metni: her satırda "ürün adı ... fiyat" ya da ürün adı satırının hemen altında fiyat.
 * OCR gürültüsüne dayanıklı olacak şekilde sade tutuldu; model varsa model yapılandırır, bu yedektir.
 */
export function parseTextCatalog(text: string): RawProduct[] {
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.replace(/[|•·\t]+/g, " ").replace(/\s{2,}/g, " ").trim())
    .filter((l) => l.length > 1);
  const out: RawProduct[] = [];
  let pendingTitle: string | null = null;
  for (const line of lines) {
    // Satırdaki son kuruşlu sayı fiyattır ("720,00" — OCR "TL"yi bozsa bile); yoksa TL/₺ işaretli sayı
    const dec = [...line.matchAll(/(?<![\d.,])(\d{1,3}(?:\.\d{3})+|\d+),\d{2}(?!\d)/g)].pop();
    const m = dec ?? line.match(PRICE_RE);
    if (m) {
      const price = parsePrice(m[0]);
      let title = line.slice(0, m.index).replace(/[.\-–:_]{2,}/g, " ").replace(/[\s:–-]+$/, "").trim();
      title = title.replace(/^\d{1,4}[.)]\s*/, ""); // sıra numarası
      const skuM = title.match(/^([A-Z0-9][A-Z0-9-]{2,14})\s+(.+)$/);
      let sku: string | undefined;
      if (skuM && /\d/.test(skuM[1]!)) (sku = skuM[1]), (title = skuM[2]!);
      if (title.length < 3 && pendingTitle) title = pendingTitle;
      if (title.length >= 3 && /[a-zçğıöşü]/i.test(title)) out.push({ title, price, sku, packText: title });
      pendingTitle = null;
    } else if (/[a-zçğıöşü]{3,}/i.test(line) && line.length <= 120 && !/^(fiyat|ürün|urun|kod|toplam|sayfa|tel|adres|www\.|http)/i.test(line)) {
      pendingTitle = line;
    }
  }
  return out;
}

/* ───────────── Web sayfası ───────────── */

function decodeEntities(s: string) {
  return s
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)));
}

const abs = (u: unknown, base: string) => {
  if (typeof u !== "string" || !u) return undefined;
  try {
    return new URL(u, base).toString();
  } catch {
    return undefined;
  }
};

function jsonLdProducts(node: unknown, base: string, out: RawProduct[]) {
  if (!node || typeof node !== "object") return;
  if (Array.isArray(node)) return node.forEach((n) => jsonLdProducts(n, base, out));
  const o = node as Record<string, unknown>;
  const type = ([] as unknown[]).concat(o["@type"] ?? []).map(String);
  if (type.includes("Product") || type.includes("ProductGroup")) {
    const offers = ([] as unknown[]).concat(o.offers ?? []) as Record<string, unknown>[];
    const offer = offers[0] ?? {};
    const lowPrice = (offer.lowPrice ?? offer.price ?? (offer.priceSpecification as Record<string, unknown> | undefined)?.price) as unknown;
    const img = ([] as unknown[]).concat(o.image ?? [])[0];
    out.push({
      title: decodeEntities(String(o.name ?? "")).trim(),
      description: o.description ? decodeEntities(String(o.description)).replace(/<[^>]+>/g, " ").slice(0, 1000) : undefined,
      price: parsePrice(lowPrice as string),
      currency: offer.priceCurrency ? String(offer.priceCurrency) : undefined,
      imageUrl: abs(typeof img === "object" && img ? (img as Record<string, unknown>).url : img, base),
      sku: o.sku ? String(o.sku) : undefined,
      category: o.category ? String(o.category) : undefined,
      sourceUrl: abs(o.url ?? offer.url, base),
    });
    if (type.includes("ProductGroup")) jsonLdProducts(o.hasVariant, base, []);
    return;
  }
  for (const k of ["@graph", "itemListElement", "item", "mainEntity"]) if (o[k]) jsonLdProducts(o[k], base, out);
}

/** HTML'den ürünler: JSON-LD (Product/ItemList), yoksa Open Graph ürün etiketleri */
/** Sayfanın kategori yolu: JSON-LD BreadcrumbList, mikroveri ya da "breadcrumb" sınıflı menü. Ana sayfa ve ürünün kendisi çıkarılır. */
export function breadcrumb(html: string, productTitle?: string): string[] {
  let names: string[] = [];
  for (const m of html.matchAll(/<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
    try {
      const walk = (n: unknown): void => {
        if (!n || typeof n !== "object" || names.length) return;
        if (Array.isArray(n)) return n.forEach(walk);
        const o = n as Record<string, unknown>;
        if (([] as unknown[]).concat(o["@type"] ?? []).includes("BreadcrumbList")) {
          const items = ([] as Record<string, unknown>[]).concat((o.itemListElement as Record<string, unknown>[]) ?? []);
          names = items
            .sort((a, b) => Number(a.position ?? 0) - Number(b.position ?? 0))
            .map((it) => String(it.name ?? (it.item as Record<string, unknown> | undefined)?.name ?? ""));
          return;
        }
        if (o["@graph"]) walk(o["@graph"]);
      };
      walk(JSON.parse(m[1]!.trim()));
    } catch {
      /* bozuk JSON-LD */
    }
    if (names.length) break;
  }
  if (!names.length) {
    const i = html.search(/BreadcrumbList|class=["'][^"']*breadcrumb/i);
    if (i >= 0) {
      const chunk = html.slice(i, i + 4000);
      const end = chunk.search(/<\/(ol|ul|nav)>/i);
      const part = end > 0 ? chunk.slice(0, end) : chunk.slice(0, 2500);
      names = [...part.matchAll(/itemprop=["']name["'][^>]*>([^<]{1,80})</gi)].map((x) => x[1]!);
      if (!names.length) names = [...part.matchAll(/<a[^>]*>\s*(?:<span[^>]*>)?\s*([^<]{2,80}?)\s*</gi)].map((x) => x[1]!);
    }
  }
  const t = (productTitle ?? "").toLocaleLowerCase("tr").trim();
  return names
    .map((n) => decodeEntities(n).replace(/\s+/g, " ").trim())
    .filter((n) => n && !/^(ana ?sayfa|home|anasayfa|tüm ürünler)$/i.test(n) && n.toLocaleLowerCase("tr") !== t)
    .slice(0, 3);
}

export function extractFromHtml(html: string, baseUrl: string): { products: RawProduct[]; method: string; text: string } {
  const out: RawProduct[] = [];
  for (const m of html.matchAll(/<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
    try {
      jsonLdProducts(JSON.parse(m[1]!.trim()), baseUrl, out);
    } catch {
      /* bozuk JSON-LD: atla */
    }
  }
  const text = decodeEntities(
    html
      .replace(/<(script|style|noscript|svg)[\s\S]*?<\/\1>/gi, " ")
      .replace(/<br\s*\/?>|<\/(p|div|li|tr|h\d)>/gi, "\n")
      .replace(/<[^>]+>/g, " "),
  )
    .replace(/[ \t]+/g, " ")
    .replace(/\n\s*\n+/g, "\n")
    .trim()
    .slice(0, 30_000);
  const valid = dedupe(out.filter((p) => p.title.length >= 3));
  const crumbs = (title?: string) => {
    const c = breadcrumb(html, title);
    return c.length ? c.join(" › ") : undefined;
  };
  if (valid.length) {
    const sc = crumbs(valid[0]!.title);
    return { products: valid.map((p, i) => ({ ...p, siteCategory: p.siteCategory ?? (i === 0 ? (sc ?? p.category) : p.category) })), method: "JSON-LD", text };
  }
  const meta = (prop: string) => html.match(new RegExp(`<meta[^>]+(?:property|name)=["']${prop}["'][^>]+content=["']([^"']+)["']`, "i"))?.[1];
  const ogType = meta("og:type");
  const ogTitle = meta("og:title");
  const price = meta("product:price:amount") ?? meta("og:price:amount");
  if (ogTitle && (ogType?.includes("product") || price)) {
    return {
      products: [{ siteCategory: crumbs(decodeEntities(ogTitle)), title: decodeEntities(ogTitle), description: meta("og:description") ? decodeEntities(meta("og:description")!) : undefined, price: parsePrice(price), imageUrl: abs(meta("og:image"), baseUrl), sourceUrl: baseUrl }],
      method: "Open Graph",
      text,
    };
  }
  // schema.org mikroveri (itemprop): IdeaSoft, Ticimax ve birçok yerli altyapı ürün sayfasında kullanır
  const ip = (prop: string) =>
    html.match(new RegExp(`itemprop=["']${prop}["'][^>]*content=["']([^"']+)["']`, "i"))?.[1] ??
    html.match(new RegExp(`content=["']([^"']+)["'][^>]*itemprop=["']${prop}["']`, "i"))?.[1] ??
    html.match(new RegExp(`itemprop=["']${prop}["'][^>]*>([^<]{2,200})<`, "i"))?.[1];
  const mdName = /itemtype=["'][^"']*schema\.org\/Product["']/i.test(html) ? ip("name") : undefined;
  if (mdName) {
    const img = html.match(/itemprop=["']image["'][^>]*(?:content|src)=["']([^"']+)["']/i)?.[1];
    return {
      products: [{ siteCategory: crumbs(decodeEntities(mdName).trim()), title: decodeEntities(mdName).trim(), description: ip("description") ? decodeEntities(ip("description")!).slice(0, 1000) : undefined, price: parsePrice(ip("price") ?? ip("lowPrice")), imageUrl: abs(img, baseUrl), sku: ip("sku") || undefined, sourceUrl: baseUrl }],
      method: "Mikroveri",
      text,
    };
  }
  return { products: [], method: "none", text };
}

/** Bot koruması ya da yalnızca JavaScript ile dolan sayfa: sunucudan gelen HTML'de okunacak içerik yok */
export function blockedReason(status: number, html: string): string | null {
  // Not: Cloudflare normal sayfalara da "/cdn-cgi/challenge-platform/.../jsd" betiği ekler; o tek başına engel değildir.
  // Engel: doğrulama sayfasının başlığı/değişkeni ya da 403/429/503 + Cloudflare
  const challengeTitle = /<title>\s*(Just a moment|Attention Required|Bir dakika|Lütfen bekleyin)/i.test(html) || /window\._cf_chl_opt|cf-chl-widget|cf_chl_prog/i.test(html);
  if (challengeTitle || ([403, 429, 503].includes(status) && /cloudflare|cf-ray/i.test(html)))
    return `Site bot korumalı (Cloudflare, HTTP ${status}). Tarayıcıda açılıyor ama otomatik okumaya izin vermiyor; kataloğu PDF ya da Excel olarak yükleyin.`;
  const bodyText = html.replace(/<(script|style|noscript)[\s\S]*?<\/\1>/gi, " ").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
  if (bodyText.length < 120 && /<script/i.test(html)) return "Bu site içeriğini yalnızca tarayıcıda JavaScript ile yüklüyor; sunucudan gelen sayfa boş. Site haritası varsa ürün sayfaları denenir.";
  return null;
}

/** Shopify /products.json */
export function fromShopify(json: unknown, base: string): RawProduct[] {
  const items = ((json as { products?: unknown[] })?.products ?? []) as Record<string, any>[];
  return items.map((p) => ({
    title: String(p.title ?? ""),
    description: String(p.body_html ?? "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim().slice(0, 1000) || undefined,
    price: parsePrice(p.variants?.[0]?.price),
    imageUrl: p.images?.[0]?.src,
    images: (p.images ?? []).map((i: { src?: string }) => i.src).filter(Boolean).slice(0, 6),
    sku: p.variants?.[0]?.sku || undefined,
    category: p.product_type || undefined,
    sourceUrl: p.handle ? new URL(`/products/${p.handle}`, base).toString() : undefined,
    attributes: Object.fromEntries((p.options ?? []).filter((o: any) => o?.name && o.name !== "Title").map((o: any) => [o.name, (o.values ?? []).join(", ")])),
  }));
}

/** WooCommerce Store API /wp-json/wc/store/v1/products */
export function fromWoo(json: unknown): RawProduct[] {
  if (!Array.isArray(json)) return [];
  return (json as Record<string, any>[]).map((p) => {
    const minor = Number(p.prices?.currency_minor_unit ?? 2);
    const raw = Number(p.prices?.price);
    return {
      title: decodeEntities(String(p.name ?? "")),
      description: String(p.short_description || p.description || "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim().slice(0, 1000) || undefined,
      price: Number.isFinite(raw) && raw > 0 ? Math.round((raw / 10 ** minor) * 100) : null,
      imageUrl: p.images?.[0]?.src,
      images: (p.images ?? []).map((i: { src?: string }) => i.src).filter(Boolean).slice(0, 6),
      sku: p.sku || undefined,
      category: p.categories?.[0]?.name,
      sourceUrl: p.permalink,
    };
  });
}

export function dedupe<T extends RawProduct>(list: T[]): T[] {
  const seen = new Set<string>();
  return list.filter((p) => {
    const k = `${p.title.toLocaleLowerCase("tr")}|${p.sku ?? ""}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

/** Liste/kategori sayfasındaki ürün sayfası bağlantıları (aynı alan adı) */
export function productLinks(html: string, baseUrl: string, limit = 24): string[] {
  const base = new URL(baseUrl);
  const out = new Set<string>();
  // JSON-LD ItemList içindeki url'ler
  for (const m of html.matchAll(/"url"\s*:\s*"([^"]+)"/g)) {
    const u = abs(m[1], baseUrl);
    if (u && new URL(u).host === base.host && /\/(urun|urunler|product|products|p|item)\/|[-_]p-\d+|\.html$/i.test(new URL(u).pathname)) out.add(u.split("#")[0]!);
  }
  for (const m of html.matchAll(/<a[^>]+href=["']([^"'#]+)["']/gi)) {
    const u = abs(decodeEntities(m[1]!), baseUrl);
    if (!u) continue;
    const p = new URL(u);
    if (p.host !== base.host || p.pathname === base.pathname) continue;
    if (/\/(urun|product|products|p|item)\/[^/]+|[-_]p-\d+/i.test(p.pathname)) out.add(`${p.origin}${p.pathname}`);
    if (out.size >= limit) break;
  }
  return [...out].slice(0, limit);
}

/** Kategori eşleştirmede gürültü: ölçü, paket, adet ifadeleri */
export function categoryQuery(title: string): string {
  return title
    .replace(/\([^)]*\)/g, " ")
    .replace(/\b(koli|kutu|paket|çuval|kasa|teneke|top|seri)\s*\d*\b/giu, " ")
    .replace(/\d+([.,]\d+)?\s*(lt|litre|l|kg|gr|g|ml|cm|mm|m|metre|adet|parça|w|watt|yaprak)?(?![\p{L}])/giu, " ")
    .replace(/\d+\s*['’]?\s*(li|lı|lu|lü)(?![\p{L}])/giu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/* ───────────── Mobilya anahtar kelimeleri → kategori ───────────── */

/** Sıra önemli: önce özel ifadeler ("orta sehpa", "tv ünitesi"), sonra genel ("koltuk") */
const KEYWORD_CATEGORY: [RegExp, string][] = [
  [/\b(yatak|baza|yastik|yorgan)\b(?!\s*odasi)/, "yatak"],
  // "Sehpalı kanepe" bir kanepedir: oturma ürünleri sehpadan önce
  [/\b(kanepe|koltu[gk]|berjer|cekyat)/, "oturma-grubu"],
  [/\b(sehpa|tv|unite|kitaplik|vitrin|somine|duvar panel|raf\w*)/, "salon-depolama"],
  [/\b(komodin|sifonyer|karyola|gardirop|dolap|boy aynasi|yan pano|dilsiz usak|yatak odasi\w*)/, "yatak-odasi"],
  [/\b(masa|sandalye|tabure|bar sandalyesi|yemek odasi\w*)/, "masa-sandalye"],
  [/\b(konsol\w*)/, "salon-depolama"],
  [/\b(koltu[gk]|kanepe|berjer|kose|modul|puf|cekyat|sedir|oturma|relax|dinlenme|kollu|tek kol|oturum\w*)/, "oturma-grubu"],
  [/\b(ofis|calisma masasi|dosya dolabi\w*)/, "ofis-mobilyasi"],
];

export function keywordCategory(text: string): string | null {
  const t = foldTr(text);
  for (const [re, slug] of KEYWORD_CATEGORY) if (re.test(t)) return slug;
  return null;
}
