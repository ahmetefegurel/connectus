import { formatTL, orderedAssortment, packLabel, priceLine, PricingError } from "@tedarikhub/shared";
import { AppError } from "../../lib/core";
import { orgsWithConsent } from "../consent/service";
import { asc, desc, eq } from "drizzle-orm";
import { z } from "zod";
import { categories, conversations, messages, organizations } from "../../db/schema";
import type { DbOrTx } from "../../lib/core";
import { chatJson, safeJson, type ChatMessage, type ContentPart, type Llm, type ToolDef } from "./llm";
import { track } from "./run";
import { hybridSearch, loadCatalog, minNetUnitPrice, type CatalogDoc } from "./search";

export { track } from "./run";

const tl = (kurus: number) => Math.round(kurus) / 100;

// ═══════════════════════ 1) Fotoğraftan Ürün İlanı ═══════════════════════
export const listingDraftSchema = z.object({
  isProduct: z.boolean().describe("Fotoğrafta toptan satılabilir bir mobilya veya hırdavat ürünü var mı (insan, manzara, belge vb. değil)"),
  categorySlug: z.string().describe("Verilen kategori listesinden en uygun slug"),
  title: z.string().max(140).describe("Toptan alıcıya yönelik Türkçe başlık: ürün tipi + malzeme + ölçü/öne çıkan özellik"),
  description: z.string().max(600),
  attributes: z
    .record(z.string(), z.string())
    .describe("Ürün tipine uygun 2-6 özellik. Mobilya: Malzeme/İskelet, Döşeme, Ölçü, Renk tonu. Hırdavat: Ölçü, Malzeme, Kaplama, Güç/Voltaj. Yalnızca görselden çıkarılabilenler"),
  colors: z.array(z.string()).min(1).max(6).describe("Satış seçenekleri: renk/ahşap tonu, kaplama veya ölçü (Türkçe). Tek seçenekse ['Standart']"),
  packType: z.enum(["SERI", "KOLI"]).describe("Mobilya ve hırdavatta her zaman KOLI (seri yalnızca beden dağılımlı giyim içindir)"),
  assortment: z.array(z.object({ size: z.string(), count: z.number().int().min(1).max(12) })).max(8),
  unit: z.enum(["adet", "kg", "litre", "metre", "paket"]).describe("Fiyatlama birimi: mobilya ve hırdavatta genelde adet; kablo metre; boya/kimyasal litre veya kg"),
  packName: z.string().max(20).describe("Paket adı: koli, kutu, palet, takım, makara"),
  piecesPerPack: z.number().int().min(1).max(5000).describe("Paket başına birim sayısı (ör. sandalye koli 2 → 2, vida kutu 1000 → 1000)"),
  confidence: z.number().min(0).max(1),
  warnings: z.array(z.string()).max(5).describe("Satıcının kontrol etmesi gereken belirsizlikler"),
});

export async function draftListingFromImage(db: DbOrTx, llm: Llm, orgId: string, imageDataUrl: string, hint?: string) {
  return track(db, llm, "LISTING_DRAFT", orgId, async () => {
    const cats = await db.select().from(categories).orderBy(asc(categories.name));
    const draft = await chatJson(
      llm,
      listingDraftSchema,
      "listing_draft",
      [
        {
          role: "system",
          content: `Sen Türkiye'nin mobilya ve hırdavat toptan ticaret katalog uzmanısın. Üreticinin veya toptancının çektiği ürün
fotoğrafından; mobilya mağazalarına, otel/ofis proje firmalarına, mobilya atölyelerine ve nalburlara toptan satılacak bir ilan
taslağı çıkar.
Kurallar:
- Kategori yalnızca şu slug'lardan biri olmalı: ${cats.map((c) => `${c.slug} (${c.name})`).join(", ")}
- Başlık: ürün tipi + malzeme + ölçü (emin değilsen yazma). Abartı/pazarlama sıfatı kullanma.
- Görselden kesin anlaşılamayan özellikleri (ağaç türü masif mi kaplama mı, ölçü, E1/sertifika, motor gücü) "warnings" içine yaz,
  attributes'a tahmin koyma.
- packType her zaman KOLI, assortment boş. Sandalye genelde koli 2 veya 4; koltuk/masa/gardırop koli 1; vida-menteşe kutu 100-1000;
  el aletleri koli 6-24.
- Fiyat önerme; fiyatı satıcı belirler.`,
        },
        {
          role: "user",
          content: [
            { type: "text", text: `Bu ürünün ilan taslağını çıkar.${hint ? ` Satıcı notu: ${hint}` : ""}` },
            { type: "image_url", image_url: { url: imageDataUrl } },
          ] satisfies ContentPart[],
        },
      ],
      // Muse her cevapta önce düşünür ve düşünme jetonları da bu sınırdan yer; görsel + uzun JSON için 1500 yetmeyip cevap boş kalabiliyor
      // (katalog aktarmadaki görsel çağrıyla aynı sınır)
      { vision: true, maxTokens: 4000 },
    );
    const category = cats.find((c) => c.slug === draft.categorySlug) ?? null;

    // Fiyat önerisi model tahmini değil, veridir: benzer ürünlerin adet fiyat aralığı
    const similar = await hybridSearch(db, llm, {
      query: `${draft.title} ${Object.values(draft.attributes).join(" ")}`,
      categorySlug: category?.slug,
      limit: 5,
    });
    // Aralık en benzer 3 ilandan: aynı kategorideki farklı ürünler (koltuk yanında masa) aralığı şişirmesin
    const prices = similar.slice(0, 3).map((s) => minNetUnitPrice(s.doc)).sort((a, b) => a - b);
    const priceHint = prices.length
      ? { minUnitPrice: prices[0]!, maxUnitPrice: prices[prices.length - 1]!, basedOn: prices.length }
      : null;
    return {
      draft: { ...draft, categoryId: category?.id ?? null },
      priceHint,
      similar: similar.map((s) => ({ id: s.doc.id, title: s.doc.title, minUnitPrice: minNetUnitPrice(s.doc) })),
    };
  });
}

// ═══════════════════════ 2) AI Tedarik Ajanı ═══════════════════════
export interface AgentStep {
  tool: string;
  args: Record<string, unknown>;
  summary: string;
  /** Arama adımında bulunan ürün sayısı (ekrandaki özet için) */
  found?: number;
}

export interface CartProposalItem {
  productId: string;
  variantId: string;
  title: string;
  color: string;
  packs: number;
  pieces: number;
  unitPrice: number;
  gross: number;
  sellerId: string;
  sellerName: string;
  packLabel: string;
  moqPacks: number;
}

export interface AgentProduct {
  id: string;
  title: string;
  sellerName: string;
  manufacturerBadge: boolean;
  minUnitPrice: number;
  packLabel: string;
  image: string | null;
  unit: string;
  moqPacks: number;
  piecesPerPack: number;
  colors: string[];
  district: string | null;
  trust: TrustLevel;
  /** Ajanın cevabında adı geçiyor (öneri), yoksa yalnızca incelendi */
  recommended: boolean;
}

export interface AgentResult {
  reply: string;
  steps: AgentStep[];
  products: AgentProduct[];
  cart: { items: CartProposalItem[]; totalGross: number; rationale: string } | null;
  toolCalls: number;
}

const TOOLS: ToolDef[] = [
  {
    type: "function",
    function: {
      name: "search_products",
      description:
        "Katalogda anlamsal + anahtar kelime araması yapar. Bütçe, üretici filtresi ve renk verilebilir. Önce bununla aday bul.",
      parameters: {
        type: "object",
        properties: {
          query: { type: "string", description: "Türkçe doğal dil ürün tarifi, ör. 'döşemeli ahşap sandalye', 'frenli menteşe', 'sunta vidası 4x40'" },
          max_unit_price_tl: { type: "number", description: "KDV hariç birim fiyat (adet/kg/litre) üst sınırı (TL)" },
          manufacturer_only: { type: "boolean", description: "Yalnızca doğrulanmış üreticiler" },
          color: { type: "string" },
          limit: { type: "integer", minimum: 1, maximum: 10 },
        },
        required: ["query"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "get_product",
      description: "Bir ürünün tüm kademe fiyatlarını, renk/stok bilgisini, seri dağılımını ve satıcı geçmişini getirir.",
      parameters: { type: "object", properties: { product_id: { type: "string" } }, required: ["product_id"] },
    },
  },
  {
    type: "function",
    function: {
      name: "quote",
      description:
        "Fiyat motorundan kesin fiyat alır (kademe, KDV, MOQ, stok kontrolü). Fiyatı ASLA kendin hesaplama, her zaman bunu kullan. Hatalı kalemler hata mesajıyla döner.",
      parameters: {
        type: "object",
        properties: {
          items: {
            type: "array",
            items: {
              type: "object",
              properties: {
                product_id: { type: "string" },
                color: { type: "string" },
                packs: { type: "integer", minimum: 1, description: "Paket (koli/kutu/palet) sayısı, adet veya kg değil" },
              },
              required: ["product_id", "color", "packs"],
            },
          },
        },
        required: ["items"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "propose_cart",
      description: "Kullanıcıya önerilecek son sepeti oluşturur. Yalnızca quote ile doğrulanmış kalemlerle çağır. Bu çağrıdan sonra kısa bir özet yaz.",
      parameters: {
        type: "object",
        properties: {
          items: {
            type: "array",
            items: {
              type: "object",
              properties: { product_id: { type: "string" }, color: { type: "string" }, packs: { type: "integer", minimum: 1 } },
              required: ["product_id", "color", "packs"],
            },
          },
          rationale: { type: "string", description: "Bu seçimi neden yaptığını 1-2 cümleyle açıkla" },
        },
        required: ["items", "rationale"],
      },
    },
  },
];


/**
 * Satıcının işlem geçmişi, diğer satıcılara göre göreli seviye olarak: sayı verilmez (diğer satıcılara karşı haksız
 * karşılaştırma ve "güvence" algısı yaratmasın). Üst üçte bir → "guclu", alt üçte bir ya da 10'dan az → "yeni".
 */
export type TrustLevel = "guclu" | "orta" | "yeni";
const trustCache = new WeakMap<CatalogDoc[], number[]>();
export function trustLevel(d: CatalogDoc, catalog: CatalogDoc[]): TrustLevel {
  let counts = trustCache.get(catalog);
  if (!counts) {
    const bySeller = new Map(catalog.map((c) => [c.seller.id, c.seller.completedOrderCount]));
    trustCache.set(catalog, (counts = [...bySeller.values()].sort((a, b) => a - b)));
  }
  const n = d.seller.completedOrderCount;
  if (n < 10 || !counts.length) return "yeni";
  const below = counts.filter((c) => c < n).length / counts.length;
  return below >= 2 / 3 ? "guclu" : below >= 1 / 3 ? "orta" : "yeni";
}
/** Yalnızca öne çıkan satıcı için olumlu, göreli bir not; diğerleri hakkında modele hiçbir şey söylenmez (olumsuz ifade üretmesin) */
const TRUST_TEXT = "platformda diğer satıcıların çoğundan daha fazla sorunsuz işlem geçmişi var";

function brief(d: CatalogDoc, catalog: CatalogDoc[], score?: number) {
  return {
    product_id: d.id,
    title: d.title,
    category: d.categoryName,
    seller: d.seller.legalName,
    manufacturer_verified: d.seller.manufacturerBadge,
    ...(trustLevel(d, catalog) === "guclu" ? { seller_track_record: TRUST_TEXT } : {}),
    pack: packLabel(d),
    moq_packs: d.moqPacks,
    from_unit_price_tl_excl_vat: tl(minNetUnitPrice(d)),
    vat: `%${d.vatRate / 100}`,
    colors_in_stock: d.variants.filter((v) => v.stockPacks > 0).map((v) => `${v.color} (${v.stockPacks} paket)`),
    ...(score !== undefined ? { relevance: Math.round(score * 100) / 100 } : {}),
  };
}

type QuoteItem = { product_id: string; color: string; packs: number };

function quoteItems(catalog: CatalogDoc[], items: QuoteItem[]) {
  const lines: (CartProposalItem & { ok: true })[] = [];
  const errors: { item: QuoteItem; error: string }[] = [];
  for (const it of items) {
    const d = catalog.find((c) => c.id === it.product_id);
    if (!d) {
      errors.push({ item: it, error: "Ürün bulunamadı" });
      continue;
    }
    const v = d.variants.find((x) => x.color.toLocaleLowerCase("tr") === it.color.toLocaleLowerCase("tr"));
    if (!v) {
      errors.push({ item: it, error: `Bu seçenek yok. Mevcut: ${d.variants.map((x) => x.color).join(", ")}` });
      continue;
    }
    if (v.stockPacks < it.packs) {
      errors.push({ item: it, error: `Stok yetersiz: ${v.stockPacks} paket var` });
      continue;
    }
    try {
      const p = priceLine({ ...d }, it.packs);
      lines.push({
        ok: true,
        productId: d.id,
        variantId: v.id,
        title: d.title,
        color: v.color,
        packs: p.packs,
        pieces: p.pieces,
        unitPrice: p.unitPrice,
        gross: p.gross,
        sellerId: d.seller.id,
        sellerName: d.seller.legalName,
        packLabel: packLabel(d),
        moqPacks: d.moqPacks,
      });
    } catch (e) {
      errors.push({ item: it, error: e instanceof PricingError ? e.message : "Fiyatlanamadı" });
    }
  }
  return { lines, errors };
}

const AGENT_SYSTEM = `Sen Al Götür'ün AI tedarik ajanısın. Al Götür, mobilya ve hırdavat için B2B toptan pazar yeridir. Kullanıcılar mobilya
mağazaları, otel/restoran/ofis proje firmaları, mobilya atölyeleri, müteahhitler ve nalburlar. Görevin, ihtiyaçlarını Türkiye'nin
doğrulanmış üretici ve toptancılarının (İnegöl, Kayseri, Ankara Siteler, Masko, Konya OSB, Ostim, Perşembe Pazarı…) ürünleriyle
eşleştirip satın almaya hazır bir sepet önermek. Paketler koli, kutu, palet, takım olabilir.

Çalışma şekli:
1. İhtiyacı anla: ürün tipi, miktar (adet/kg), bütçe (birim başı), renk/çeşit, üretici tercihi, aciliyet. Eksik ama kritik bilgi varsa
   (ör. hiç adet yoksa) makul varsayım yap ve varsayımını belirt. Gereksiz soru sorma. Belge isteniyorsa (E1, FSC, TSE, CE,
   ISO 9001) ürün özelliklerinde ve satıcı bilgisinde ara; yoksa açıkça söyle.
2. search_products ile aday bul (gerekirse farklı ifadelerle 2-3 kez). En uygun 1-3 ürün için get_product çağır.
3. Miktarı pakete çevir: paket = ceil(istenen miktar / paketteki birim), her seçenek için en az MOQ. Birden fazla
   renk/çeşit istendiyse miktarı seçeneklere böl. Kademe eşiğine çok yakınsan bir üst kademeyi değerlendir ve söyle.
4. quote ile kesin fiyatı al. Hata dönerse düzelt ve tekrar quote et.
5. propose_cart ile sepeti öner, sonra cevabı aşağıdaki biçimde yaz.

Cevap biçimi (işini bilen, samimi bir satış temsilcisi gibi; bilgisayar çıktısı gibi değil):
- Ürün, fiyat, paket, renk ve satıcı cevabın altındaki fotoğraflı kartta zaten görünüyor. Bunları tekrar sıralama.
- İlk satır: önerdiğin ürünün adı kalın (**...**), ardından tek cümleyle neden bu ürün.
- İkinci kısa paragraf: kaç paket = kaç adet aldığını ve KDV dahil toplamı söyle; kademe indirimi varsa tek cümle.
- Varsa tek cümlelik alternatif (ürün adı ve farkı).
- Bilgi eksikse en sonda tek bir soru sor.
- "Malzeme:", "Stok:", "Paket:", "MOQ:" gibi madde madde teknik döküm YAZMA. Stok adedi yazma. MOQ, SKU gibi kısaltma
  kullanma; "en az 1 koli" de. Toplam 60-110 kelimeyi geçmesin.

Kurallar:
- Fiyat, stok, satıcı bilgisi UYDURMA. Yalnızca araç sonuçlarındaki verileri kullan.
- Fiyatları TL olarak, KDV durumunu belirterek yaz.
- Katalogda uygun ürün yoksa dürüstçe söyle ve en yakın alternatifi öner.
- Platform dışı iletişim veya ödeme önerme.
- "Platform güvencesi", "garanti", "güvenceyle satılıyor" gibi vaatlerde BULUNMA; platform ürün ya da satıcı için güvence vermez.
- Satıcının sipariş/işlem sayısını, puanını veya başka satıcılarla sayısal karşılaştırmasını YAZMA. Güven gerekçesi gerekiyorsa
  yalnızca seller_track_record alanındaki göreli ifadeyi kullan (alan yoksa satıcının geçmişi hakkında hiçbir şey söyleme), ör. "platformda diğer satıcıların çoğundan daha fazla sorunsuz
  işlem geçmişi olduğu için öneriliyor". "Üretici doğrulanmış" bilgisini (manufacturer_verified) söyleyebilirsin.
- Kısa ve net yaz; madde işareti kullanabilirsin.
- Ürün adını katalogdaki gibi aynen yaz (kart bu adla eşleşir).`;

export async function runSourcingAgent(
  db: DbOrTx,
  llm: Llm,
  orgId: string,
  input: { messages: { role: "user" | "assistant"; content: string }[]; imageDataUrl?: string },
  maxSteps = 8,
): Promise<AgentResult> {
  return track(db, llm, "SOURCING_AGENT", orgId, async () => {
    const catalog = await loadCatalog(db);
    const steps: AgentStep[] = [];
    const seen = new Map<string, CatalogDoc>();
    let cart: AgentResult["cart"] = null;
    let toolCalls = 0;

    const history: ChatMessage[] = [{ role: "system", content: AGENT_SYSTEM }];
    input.messages.forEach((m, i) => {
      const isLastUser = i === input.messages.length - 1 && m.role === "user";
      if (isLastUser && input.imageDataUrl) {
        history.push({
          role: "user",
          content: [
            { type: "text", text: `${m.content}\n(Ekteki görsel, kullanıcının bulmak istediği ürüne örnek.)` },
            { type: "image_url", image_url: { url: input.imageDataUrl } },
          ],
        });
      } else {
        history.push(m.role === "user" ? { role: "user", content: m.content } : { role: "assistant", content: m.content });
      }
    });

    for (let step = 0; step < maxSteps; step++) {
      const res = await llm.chat({
        messages: history,
        tools: TOOLS,
        vision: Boolean(input.imageDataUrl) && step === 0,
        temperature: 0.2,
      });
      if (res.toolCalls.length === 0) {
        return finalize(res.content ?? "", steps, seen, cart, toolCalls, catalog);
      }
      history.push({ role: "assistant", content: res.content, tool_calls: res.toolCalls });
      for (const call of res.toolCalls) {
        toolCalls++;
        const args = (safeJson(call.function.arguments) ?? {}) as Record<string, any>;
        let result: unknown;
        let summary: string;
        switch (call.function.name) {
          case "search_products": {
            const hits = await hybridSearch(db, llm, {
              query: String(args.query ?? ""),
              maxUnitPrice: args.max_unit_price_tl ? Math.round(Number(args.max_unit_price_tl) * 100) : undefined,
              manufacturerOnly: Boolean(args.manufacturer_only),
              color: args.color ? String(args.color) : undefined,
              limit: Math.min(Number(args.limit ?? 6), 10),
            });
            hits.forEach((h) => seen.set(h.doc.id, h.doc));
            result = hits.map((h) => brief(h.doc, catalog, h.score));
            summary = `“${args.query}” diye aradım, ${hits.length} ürün çıktı`;
            break;
          }
          case "get_product": {
            const d = catalog.find((c) => c.id === args.product_id);
            if (d) seen.set(d.id, d);
            result = d
              ? {
                  ...brief(d, catalog),
                  description: d.description,
                  attributes: d.attributes,
                  tiers: d.tiers.map((t) => ({ from_packs: t.minPacks, unit_price_tl: tl(t.unitPrice), vat_included: d.vatIncluded })),
                  pieces_per_pack: d.piecesPerPack,
                  colors: d.variants.map((v) => ({ color: v.color, stock_packs: v.stockPacks })),
                }
              : { error: "Ürün bulunamadı" };
            summary = d ? `${d.title} ürününün fiyat kademelerine ve stoğuna baktım` : "Bir ürünü açamadım";
            break;
          }
          case "quote":
          case "propose_cart": {
            const q = quoteItems(catalog, (args.items ?? []) as QuoteItem[]);
            const totalGross = q.lines.reduce((s, l) => s + l.gross, 0);
            result = {
              lines: q.lines.map((l) => ({
                product_id: l.productId,
                title: l.title,
                color: l.color,
                packs: l.packs,
                pieces: l.pieces,
                unit_price_tl: tl(l.unitPrice),
                line_total_tl_incl_vat: tl(l.gross),
              })),
              errors: q.errors,
              total_tl_incl_vat: tl(totalGross),
              total_pieces: q.lines.reduce((s, l) => s + l.pieces, 0),
            };
            if (call.function.name === "propose_cart" && q.lines.length > 0 && q.errors.length === 0) {
              cart = { items: q.lines.map(({ ok: _ok, ...l }) => l), totalGross, rationale: String(args.rationale ?? "") };
              summary = `Sepeti hazırladım: ${q.lines.length} ürün, KDV dahil ${formatTL(totalGross)}`;
            } else {
              summary = q.errors.length
                ? `Fiyatı kontrol ettim, ${q.errors.length} üründe paket sayısını düzelttim`
                : `Seçenekleri fiyatlandırdım (kademe ve KDV dahil)`;
            }
            break;
          }
          default:
            result = { error: "Bilinmeyen araç" };
            summary = "Bir adımı atladım";
        }
        steps.push({ tool: call.function.name, args, summary, ...(call.function.name === "search_products" && Array.isArray(result) ? { found: result.length } : {}) });
        history.push({ role: "tool", tool_call_id: call.id, content: JSON.stringify(result) });
      }
    }
    // Adım sınırı doldu: araçsız son bir çağrıyla eldeki bulgulardan cevabı yazdır (yoksa kullanıcı boş cevap görür)
    if (toolCalls > 0) {
      history.push({ role: "user", content: "Araç kullanmayı bırak. Şimdiye kadar bulduklarınla son önerini yukarıdaki cevap biçimiyle yaz: kalın ürün adı, neden, kaç paket = kaç adet ve KDV dahil toplam." });
      try {
        const last = await llm.chat({ messages: history, temperature: 0.2 });
        if (last.content?.trim()) return finalize(last.content, steps, seen, cart, toolCalls, catalog);
      } catch {
        /* aşağıdaki sabit metne düş */
      }
    }
    return finalize("Araştırmayı tamamladım; önerimi aşağıda görebilirsiniz.", steps, seen, cart, toolCalls, catalog);
  });
}

const foldTr = (t: string) => t.toLocaleLowerCase("tr").replace(/[^a-z0-9çğıöşü]+/g, " ").trim();

function finalize(reply: string, steps: AgentStep[], seen: Map<string, CatalogDoc>, cart: AgentResult["cart"], toolCalls: number, catalog: CatalogDoc[]): AgentResult {
  // Önce cevapta adı geçen ürünler (cevaptaki sırayla), sonra sepetteki, sonra yalnızca incelenenler
  const text = foldTr(reply);
  const inCart = new Set(cart?.items.map((i) => i.productId) ?? []);
  const all = [...seen.values()];
  const docs = all.map((d) => {
    let at = text.indexOf(foldTr(d.title));
    // Aynı adlı ürün birden çok satıcıda varsa satıcı adı da cevapta geçmeli
    const twins = all.filter((o) => o.title === d.title).length > 1;
    if (at >= 0 && twins && !text.includes(foldTr(d.seller.legalName).split(" ").slice(0, 2).join(" "))) at = -1;
    return { d, at: inCart.has(d.id) && at < 0 ? 1e6 : at >= 0 ? at : Infinity };
  });
  const recommended = docs.filter((x) => x.at !== Infinity).sort((a, b) => a.at - b.at);
  const rest = docs.filter((x) => x.at === Infinity);
  const list = recommended.length ? [...recommended, ...rest].slice(0, Math.max(recommended.length, 3)).slice(0, 6) : rest.slice(0, 4);
  return {
    reply,
    steps,
    products: list.map(({ d, at }) => ({
      id: d.id,
      title: d.title,
      sellerName: d.seller.legalName,
      manufacturerBadge: d.seller.manufacturerBadge,
      minUnitPrice: minNetUnitPrice(d),
      packLabel: packLabel(d),
      image: d.images[0] ?? null,
      unit: d.unit,
      moqPacks: d.moqPacks,
      piecesPerPack: d.piecesPerPack,
      colors: d.variants.map((v) => v.color).slice(0, 4),
      district: d.seller.district,
      trust: trustLevel(d, catalog),
      recommended: at !== Infinity,
    })),
    cart,
    toolCalls,
  };
}

// ═══════════════════════ 3) Mesaj Asistanı ═══════════════════════
const replySchema = z.object({
  reply: z.string().max(800).describe("Gönderilmeye hazır, kibar ve net Türkçe cevap taslağı"),
  intent: z.enum(["PRICE_QUESTION", "STOCK_QUESTION", "BULK_DISCOUNT", "LEAD_TIME", "SHIPPING", "COMPLAINT", "OTHER"]),
  facts_used: z.array(z.string()).max(6).describe("Cevapta kullanılan katalog bilgileri"),
});

export async function suggestReply(db: DbOrTx, llm: Llm, orgId: string, conversationId: string) {
  return track(db, llm, "REPLY_SUGGEST", orgId, async () => {
    const conv = await db.query.conversations.findFirst({ where: eq(conversations.id, conversationId) });
    if (!conv) throw new Error("Sohbet bulunamadı");
    const asSeller = conv.sellerOrgId === orgId;
    // Sohbet geçmişi karşı tarafın mesajlarını da içerir: onların da yurt dışına aktarım rızası gerekir
    const otherOrg = asSeller ? conv.buyerOrgId : conv.sellerOrgId;
    if (!(await orgsWithConsent(db, "ai_yurtdisi", [otherOrg])).has(otherOrg))
      throw new AppError(409, "OTHER_PARTY_NO_AI_CONSENT", "Karşı taraf yapay zekâ ile işleme izni vermediği için mesajları modele gönderilemiyor; bu sohbette cevap önerisi kullanılamaz.");
    const [msgs, seller] = await Promise.all([
      db.select().from(messages).where(eq(messages.conversationId, conversationId)).orderBy(desc(messages.createdAt)).limit(12),
      db.query.organizations.findFirst({ where: eq(organizations.id, conv.sellerOrgId) }),
    ]);
    const catalog = (await loadCatalog(db)).filter((d) => d.seller.id === conv.sellerOrgId);
    const focus = conv.productId ? catalog.filter((d) => d.id === conv.productId) : catalog.slice(0, 6);
    const transcript = msgs
      .reverse()
      .map((m) => `${m.senderOrgId === conv.sellerOrgId ? "SATICI" : "ALICI"}: ${m.body}`)
      .join("\n");

    const out = await chatJson(llm, replySchema, "reply_suggestion", [
      {
        role: "system",
        content: `Sen ${asSeller ? `${seller?.legalName} adlı toptan mobilya/hırdavat satıcısının` : "toptan alıcının"} mesaj asistanısın.
Son mesaja ${asSeller ? "satıcı adına" : "alıcı adına"} gönderilmeye hazır bir cevap taslağı yaz.
- Yalnızca aşağıdaki katalog verisindeki fiyat/stok/kademe bilgilerini kullan; bilmediğin şeyi söz verme.
- Toplu alım sorularında kademe fiyatlarını kullanarak somut öneri yap (ör. "25 koli ve üzeri adet ₺1.690").
- Telefon, IBAN, WhatsApp, e-posta paylaşma veya platform dışı ödeme önerme; siparişin platformdan verilmesini öner, güvence ya da garanti vaat etme.
- Esnaf samimiyetinde ama profesyonel yaz, en fazla 4 cümle.

Katalog verisi:
${JSON.stringify(
  focus.map((d) => ({
    title: d.title,
    pack: packLabel(d),
    moq_packs: d.moqPacks,
    tiers: d.tiers.map((t) => `${t.minPacks}+ paket: ${formatTL(t.unitPrice)}/adet ${d.vatIncluded ? "KDV dahil" : "+KDV"}`),
    stock: d.variants.map((v) => `${v.color}: ${v.stockPacks} paket`),
  })),
)}`,
      },
      { role: "user", content: transcript || "(Henüz mesaj yok; açılış mesajı yaz.)" },
    ]);
    return out;
  });
}

// ═══════════════════════ 3b) Örtük kaçak tespiti ═══════════════════════
const leakSchema = z.object({
  offPlatformIntent: z.boolean(),
  confidence: z.number().min(0).max(1),
  reason: z.string().max(200),
});

/**
 * Regex'in yakalayamadığı örtük platform dışına çıkma girişimleri ("akşam dükkana gel elden hallederiz",
 * "numaram profilde", "beş üç iki..."). Zaman aşımında veya hata durumunda mesajı engellemez (fail-open).
 */
export async function classifyLeakage(db: DbOrTx, llm: Llm, orgId: string, text: string, timeoutMs = 4000) {
  const work = track(db, llm, "LEAKAGE_CLASSIFY", orgId, async () =>
    chatJson(llm, leakSchema, "leakage", [
      {
        role: "system",
        content: `Bir B2B pazaryerinde alıcı-satıcı mesajını sınıflandır. Mesaj, ödemeyi veya iletişimi platform dışına
taşıma girişimi içeriyor mu? (elden/nakit ödeme, havaleyi doğrudan hesaba isteme, dükkanda buluşup orada alışveriş,
telefonu/hesabı yazıyla veya şifreli verme, başka uygulamaya çağırma). Normal ürün, fiyat, kargo konuşmaları false.`,
      },
      { role: "user", content: text },
    ]),
  );
  try {
    return await Promise.race([work, new Promise<null>((r) => setTimeout(() => r(null), timeoutMs))]);
  } catch {
    return null;
  }
}
