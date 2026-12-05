import type { RawProduct } from "./parse";

/**
 * Ölçü tablolu mobilya kataloğu okuyucu (InDesign PDF'leri: koleksiyon başlığı + büyük fotoğraf + "komodin (nightstand) w:65 h:50 d:50").
 * Metin sırası PDF'te karışık olduğundan konumlarla çalışır: her "w:" değerinin altındaki h/d ve üstündeki ad aynı sütundadır.
 * Sayfa (çift sayfa ise iki yarı) dörde bölünür; her bölgenin başlığı ve en büyük fotoğrafı o bölgedeki ürünlere verilir.
 */

export interface LayoutGroup {
  page: number;
  heading: string;
  collection: string;
  type?: string;
  items: { name: string; en?: string; w?: string; h?: string; d?: string }[];
  /** Bu grubun en büyük fotoğrafı (JPEG) */
  image?: { width: number; height: number; jpeg: Uint8Array };
}

interface T {
  s: string;
  x: number;
  y: number;
}

const DIM = /^([whd])\s*:\s*([\d.,]+)\s*$/i;
const UPPER = /^[A-ZÇĞİÖŞÜ0-9][A-ZÇĞİÖŞÜ0-9 '’&/.-]{2,}$/;
const NOISE = /new collection|muzaffer|\.com|^pag\.|^index|collections?$/i;

/** PDF bitişik harf (ﬂ/ﬁ) ve satır sonu artıkları: "rafl ı" → "raflı" */
const fixText = (s: string) =>
  s
    .replace(/\ufb02/g, "fl")
    .replace(/\ufb01/g, "fi")
    .replace(/\s+/g, " ")
    .replace(/(fl|fi) ([ıiüu])/g, "$1$2")
    .trim();
/** Başlıkta koleksiyon adı olamayacak genel kelimeler */
const GENERIC = new Set(["SOFA", "CORNER", "SET", "BEDROOM", "DININGROOM", "DINING", "TV", "UNIT", "LIBRARY", "COLLECTION", "KOLTUK", "KÖŞE"]);

/** Baş harf büyük; Türkçe harf içermeyen marka adları (DIO, RIVA) İngilizce kurala göre küçültülür: "Dio", "Dıo" değil */
const trTitle = (s: string) => {
  const loc = /[ÇĞİÖŞÜçğıöşü]/.test(s) ? "tr" : "en";
  return s
    .toLocaleLowerCase(loc)
    .split(/\s+/)
    .map((w) => w.charAt(0).toLocaleUpperCase(loc) + w.slice(1))
    .join(" ");
};

/** pdf.js görüntü nesnesi → RGBA → küçültülmüş JPEG */
async function toJpeg(img: { width: number; height: number; data: Uint8Array | Uint8ClampedArray; kind?: number }, maxW = 1000): Promise<Uint8Array | null> {
  const { width: w, height: h, data } = img;
  if (!w || !h || !data?.length) return null;
  const ch = Math.round(data.length / (w * h));
  if (![1, 3, 4].includes(ch)) return null; // 1 bit/piksel maskeler vb. atlanır
  const scale = Math.min(1, maxW / w);
  const W = Math.max(1, Math.round(w * scale));
  const H = Math.max(1, Math.round(h * scale));
  const out = Buffer.alloc(W * H * 4);
  for (let y = 0; y < H; y++) {
    const sy = Math.min(h - 1, Math.floor(y / scale));
    for (let x = 0; x < W; x++) {
      const sx = Math.min(w - 1, Math.floor(x / scale));
      const si = (sy * w + sx) * ch;
      const di = (y * W + x) * 4;
      if (ch === 1) out[di] = out[di + 1] = out[di + 2] = data[si]!;
      else (out[di] = data[si]!), (out[di + 1] = data[si + 1]!), (out[di + 2] = data[si + 2]!);
      out[di + 3] = 255;
    }
  }
  const jpeg = (await import("jpeg-js")).default;
  return jpeg.encode({ width: W, height: H, data: out }, 82).data;
}

export async function readLayoutCatalog(buf: Buffer, opts: { maxPages?: number; images?: boolean } = {}): Promise<LayoutGroup[]> {
  const { getDocumentProxy, getResolvedPDFJS } = await import("unpdf");
  const { OPS } = await getResolvedPDFJS();
  const pdf = await getDocumentProxy(new Uint8Array(buf));
  const groups: LayoutGroup[] = [];
  const pages = Math.min(pdf.numPages, opts.maxPages ?? 60);

  for (let n = 1; n <= pages; n++) {
    const page = await pdf.getPage(n);
    const vp = page.getViewport({ scale: 1 });
    const W = vp.width;
    const H = vp.height;
    const spread = W > H * 1.2;
    const zone = (x: number, y: number) => `${spread && x >= W / 2 ? 1 : 0}${y >= H / 2 ? 0 : 1}`;

    const tc = await page.getTextContent();
    const texts: T[] = (tc.items as { str?: string; transform?: number[] }[])
      .filter((i) => i.str && i.str.trim() && i.transform)
      .map((i) => ({ s: fixText(i.str!), x: i.transform![4]!, y: i.transform![5]! }));
    const dims = texts.filter((t) => DIM.test(t.s));
    const ws = dims.filter((t) => /^w/i.test(t.s));
    if (!ws.length) continue;

    // Ürünler: w değerinin altında h/d, üstünde (İngilizce) ve Türkçe ad, hepsi aynı sütunda
    const byZone = new Map<string, LayoutGroup["items"]>();
    for (const w of ws) {
      const col = (t: T) => Math.abs(t.x - w.x) < 8;
      const below = dims.filter((t) => col(t) && t.y < w.y && w.y - t.y < 30);
      const val = (k: string) => below.find((t) => t.s.toLowerCase().startsWith(k))?.s.match(DIM)?.[2];
      const above = texts
        .filter((t) => col(t) && t.y > w.y && t.y - w.y < 45 && !DIM.test(t.s) && !UPPER.test(t.s))
        .sort((a, b) => a.y - b.y);
      const en = above.find((t) => t.s.startsWith("("));
      const tr = above.filter((t) => !t.s.startsWith("(") && (!en || t.y > en.y)).sort((a, b) => b.y - a.y);
      const name = tr.map((t) => t.s).join(" ").trim();
      if (!name || name.length < 2) continue;
      const z = zone(w.x, w.y);
      const list = byZone.get(z) ?? [];
      list.push({ name, en: en?.s.replace(/^\(|\)$/g, "").trim(), w: w.s.match(DIM)?.[2], h: val("h"), d: val("d") });
      byZone.set(z, list);
    }

    // Başlıklar: bölgedeki büyük harfli satırlar (PANEMERA / BEDROOM) ve altındaki Türkçe tür (Yatak Odası)
    const headings = new Map<string, { heading: string; collection: string; type?: string; y: number }>();
    for (const z of new Set([...byZone.keys(), "00", "01", "10", "11"])) {
      const ups = texts.filter((t) => zone(t.x, t.y) === z && UPPER.test(t.s) && !DIM.test(t.s) && !NOISE.test(t.s)).sort((a, b) => b.y - a.y);
      if (!ups.length) continue;
      const first = ups[0]!;
      const block = ups.filter((t) => first.y - t.y < 40 && Math.abs(t.x - first.x) < 120);
      const last = block[block.length - 1]!;
      const type = texts.find((t) => t.y < last.y && last.y - t.y < 26 && Math.abs(t.x - last.x) < 120 && !UPPER.test(t.s) && !DIM.test(t.s) && !t.s.startsWith("("));
      const heading = block.map((t) => t.s).join(" ");
      const collection = heading.split(" ").find((w) => !GENERIC.has(w.toLocaleUpperCase("tr"))) ?? "";
      headings.set(z, { heading, collection, type: type?.s, y: first.y });
    }

    // Görseller: konumları operatör listesinden; her bölgenin en büyük fotoğrafı
    const bigImg = new Map<string, { key: string; area: number }>();
    if (opts.images !== false) {
      const ops = await page.getOperatorList();
      let ctm = [1, 0, 0, 1, 0, 0];
      const stack: number[][] = [];
      const mul = (a: number[], b: number[]) => [
        a[0]! * b[0]! + a[2]! * b[1]!,
        a[1]! * b[0]! + a[3]! * b[1]!,
        a[0]! * b[2]! + a[2]! * b[3]!,
        a[1]! * b[2]! + a[3]! * b[3]!,
        a[0]! * b[4]! + a[2]! * b[5]! + a[4]!,
        a[1]! * b[4]! + a[3]! * b[5]! + a[5]!,
      ];
      ops.fnArray.forEach((fn: number, i: number) => {
        const a = ops.argsArray[i];
        if (fn === OPS.save) stack.push(ctm);
        else if (fn === OPS.restore) ctm = stack.pop() ?? ctm;
        else if (fn === OPS.transform) ctm = mul(ctm, a as number[]);
        else if (fn === OPS.paintImageXObject) {
          const w = Math.abs(ctm[0]!);
          const h = Math.abs(ctm[3]!);
          const z = zone(ctm[4]! + (ctm[0]! < 0 ? -w : w) / 2, ctm[5]! + h / 2);
          const area = w * h;
          if (area > 20_000 && area > (bigImg.get(z)?.area ?? 0)) bigImg.set(z, { key: String(a[0]), area });
        }
      });
    }

    for (const [z, items] of byZone) {
      // Başlığı olmayan bölge: aynı sütunun diğer yarısının başlığını kullanır (tek grup tüm yüksekliği kaplıyorsa)
      const hd = headings.get(z) ?? headings.get(`${z[0]}${z[1] === "0" ? "1" : "0"}`);
      if (!hd) continue;
      let image: LayoutGroup["image"];
      const im = bigImg.get(z) ?? bigImg.get(`${z[0]}${z[1] === "0" ? "1" : "0"}`);
      if (im) {
        const obj = await new Promise<{ width: number; height: number; data: Uint8ClampedArray } | null>((res) => {
          const store = im.key.startsWith("g_") ? page.commonObjs : page.objs;
          try {
            store.get(im.key, (o: unknown) => res(o as never));
          } catch {
            res(null);
          }
          setTimeout(() => res(null), 4000);
        });
        const jpeg = obj ? await toJpeg(obj).catch(() => null) : null;
        if (jpeg) image = { width: obj!.width, height: obj!.height, jpeg };
      }
      // "SOFA SET" gibi adsız başlık: aynı sayfadaki koleksiyon adını alır
      const coll = hd.collection || [...headings.values()].find((h) => h.collection)?.collection || "";
      groups.push({ page: n, heading: hd.heading, collection: trTitle(coll), type: hd.type, items, image });
    }
    page.cleanup();
  }
  await (pdf as { destroy?: () => Promise<void> }).destroy?.();
  return groups;
}

const num = (v?: string) => (v ? v.replace(",", ".") : undefined);

/** Grupları içe aktarma satırlarına çevirir. Fiyat katalogda yoksa boş kalır (uydurulmaz). */
export function layoutToProducts(groups: LayoutGroup[], imageUrl: (g: LayoutGroup) => string | undefined): RawProduct[] {
  const out: RawProduct[] = [];
  for (const g of groups) {
    const img = imageUrl(g);
    for (const it of g.items) {
      // Aynı grupta aynı ad birden çok kez geçiyorsa (iki boy kollu modül) genişlik başlığa eklenir
      const twin = g.items.filter((x) => x.name === it.name).length > 1 && it.w ? ` ${num(it.w)} cm` : "";
      const name = trTitle(it.name) + twin;
      const size = [it.w && `G ${num(it.w)}`, it.d && `D ${num(it.d)}`, it.h && `Y ${num(it.h)}`].filter(Boolean).join(" × ");
      const attributes: Record<string, string> = { Koleksiyon: g.collection };
      if (g.type) attributes.Takım = g.type;
      if (it.w) attributes.Genişlik = `${num(it.w)} cm`;
      if (it.d) attributes.Derinlik = `${num(it.d)} cm`;
      if (it.h) attributes.Yükseklik = `${num(it.h)} cm`;
      out.push({
        title: `${g.collection} ${name}`.trim(),
        description: `${g.collection} ${g.type ?? "koleksiyonu"} takımından ${it.name}${it.en ? ` (${it.en})` : ""}.${size ? ` Ölçü: ${size} cm.` : ""} Katalog sayfa ${g.page}.`,
        price: null,
        category: `${it.name} ${g.type ?? ""}`.trim(),
        attributes,
        imageUrl: img,
        packText: "tek adet",
        single: true,
      });
    }
  }
  return out;
}
