import { formatTL, orderedAssortment, packLabel, priceLine, PricingError } from "@tedarikhub/shared";
import { asc, desc, eq } from "drizzle-orm";
import { z } from "zod";
import { aiRuns, categories, conversations, messages, organizations } from "../../db/schema";
import type { DbOrTx } from "../../lib/core";
import { chatJson, safeJson, type ChatMessage, type ContentPart, type Llm, type ToolDef } from "./llm";
import { hybridSearch, loadCatalog, minNetUnitPrice, type CatalogDoc } from "./search";

export async function track<T>(db: DbOrTx, llm: Llm, feature: string, orgId: string | null, fn: () => Promise<T & { toolCalls?: number }>) {
  const started = Date.now();
  try {
    const r = await fn();
    await db.insert(aiRuns).values({ feature, orgId, model: llm.model, durationMs: Date.now() - started, ok: true, toolCalls: r.toolCalls ?? 0 });
    return r;
  } catch (e) {
    await db.insert(aiRuns).values({ feature, orgId, model: llm.model, durationMs: Date.now() - started, ok: false, error: (e as Error).message.slice(0, 500) });
    throw e;
  }
}

const tl = (kurus: number) => Math.round(kurus) / 100;

// ═══════════════════════ 1) Fotoğraftan Ürün İlanı ═══════════════════════
export const listingDraftSchema = z.object({
  isProduct: z.boolean().describe("Fotoğrafta toptan satılabilir bir ürün var mı (insan, manzara, belge vb. değil)"),
  categorySlug: z.string().describe("Verilen kategori listesinden en uygun slug"),
  title: z.string().max(140).describe("Toptan alıcıya yönelik Türkçe başlık: ürün tipi + öne çıkan özellik + malzeme/menşei"),
  description: z.string().max(600),
  attributes: z
    .record(z.string(), z.string())
    .describe("Ürün tipine uygun 2-6 özellik. Giyim: Kumaş, Kalıp, Yaka. Gıda: Menşei, Kalibre, Sınıf. Kırtasiye: Uç, Sertlik, Adet. Yalnızca görselden çıkarılabilenler"),
  colors: z.array(z.string()).min(1).max(6).describe("Satış seçenekleri: renk, çeşit veya boy (Türkçe). Tek seçenekse ['Standart']"),
  packType: z.enum(["SERI", "KOLI"]).describe("SERI yalnızca beden dağılımlı giyim/ayakkabı; diğer her şey KOLI"),
  assortment: z.array(z.object({ size: z.string(), count: z.number().int().min(1).max(12) })).max(8),
  unit: z.enum(["adet", "kg", "litre", "metre", "paket"]).describe("Fiyatlama birimi: meyve-sebze ve bakliyat kg, sıvı litre, diğerleri adet"),
  packName: z.string().max(20).describe("Paket adı: seri, koli, kasa, çuval, teneke, düzine, paket"),
  piecesPerPack: z.number().int().min(1).max(5000).describe("KOLI'de paket başına birim sayısı (ör. kasa 10 kg → 10)"),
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
          content: `Sen Türkiye'nin toptan ticaret katalog uzmanısın (giyim, gıda, meyve-sebze, kırtasiye, ev, kozmetik, elektronik
aksesuar, ambalaj, hırdavat, oyuncak). Üreticinin veya toptancının çektiği ürün fotoğrafından, perakendecilere ve e-ticaret
satıcılarına toptan satılacak bir ilan taslağı çıkar.
Kurallar:
- Kategori yalnızca şu slug'lardan biri olmalı: ${cats.map((c) => `${c.slug} (${c.name})`).join(", ")}
- Başlık: ürün tipi + öne çıkan özellik + malzeme/menşei (emin değilsen yazma). Abartı/pazarlama sıfatı kullanma.
- Görselden kesin anlaşılamayan özellikleri (kumaş, menşei, gramaj) "warnings" içine yaz, attributes'a tahmin koyma.
- Giyim seri dağılımı: Merter standardı S-M-L-XL için 1-2-2-1, numaralı bedenlerde 36-44 için 1-2-2-1-1; packName "seri".
- Giyim dışı ürünlerde packType KOLI, assortment boş. Meyve-sebze: unit kg, packName kasa (genelde 10-20 kg).
  Bakliyat: kg + çuval (25 kg). Sıvılar: litre + teneke/koli. Kırtasiye, ev, kozmetik, elektronik: adet + koli.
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
      { vision: true },
    );
    const category = cats.find((c) => c.slug === draft.categorySlug) ?? null;

    // Fiyat önerisi model tahmini değil, veridir: benzer ürünlerin adet fiyat aralığı
    const similar = await hybridSearch(db, llm, {
      query: `${draft.title} ${Object.values(draft.attributes).join(" ")}`,
      categorySlug: category?.slug,
      limit: 5,
    });
    const prices = similar.map((s) => minNetUnitPrice(s.doc)).sort((a, b) => a - b);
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

export interface AgentResult {
  reply: string;
  steps: AgentStep[];
  products: { id: string; title: string; sellerName: string; manufacturerBadge: boolean; minUnitPrice: number; packLabel: string }[];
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
          query: { type: "string", description: "Türkçe doğal dil ürün tarifi, ör. 'yazlık viskon midi elbise', 'kurşun kalem', 'domates'" },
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
                packs: { type: "integer", minimum: 1, description: "Paket (seri/koli/kasa/çuval) sayısı, adet veya kg değil" },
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


function brief(d: CatalogDoc, score?: number) {
  return {
    product_id: d.id,
    title: d.title,
    category: d.categoryName,
    seller: d.seller.legalName,
    manufacturer_verified: d.seller.manufacturerBadge,
    seller_completed_orders: d.seller.completedOrderCount,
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

const AGENT_SYSTEM = `Sen Al Götür'ün AI tedarik ajanısın. Kullanıcılar e-ticaretçiler, butikler, manavlar, kırtasiyeler, marketler,
kafeler ve küçük işletmeler. Görevin, ihtiyaçlarını Türkiye'nin dört bir yanındaki doğrulanmış üretici ve toptancıların
(Merter, Tahtakale, Antalya Hali, Gaziantep, Konya, Denizli, İzmir, Perpa…) ürünleriyle eşleştirip satın almaya hazır
bir sepet önermek. Birimler ürüne göre değişir: adet, kg, litre; paketler seri, koli, kasa, çuval olabilir.

Çalışma şekli:
1. İhtiyacı anla: ürün tipi, miktar (adet/kg), bütçe (birim başı), renk/çeşit, üretici tercihi, aciliyet. Eksik ama kritik bilgi varsa
   (ör. hiç adet yoksa) makul varsayım yap ve varsayımını belirt. Gereksiz soru sorma.
2. search_products ile aday bul (gerekirse farklı ifadelerle 2-3 kez). En uygun 1-3 ürün için get_product çağır.
3. Miktarı pakete çevir: paket = ceil(istenen miktar / paketteki birim), her seçenek için en az MOQ. Birden fazla
   renk/çeşit istendiyse miktarı seçeneklere böl. Kademe eşiğine çok yakınsan bir üst kademeyi değerlendir ve söyle.
4. quote ile kesin fiyatı al. Hata dönerse düzelt ve tekrar quote et.
5. propose_cart ile sepeti öner, sonra 3-5 cümlelik Türkçe özet yaz: hangi satıcı, neden (üretici rozeti, fiyat,
   stok), toplam adet ve KDV dahil toplam, varsa kademe tasarrufu.

Kurallar:
- Fiyat, stok, satıcı bilgisi UYDURMA. Yalnızca araç sonuçlarındaki verileri kullan.
- Fiyatları TL olarak, KDV durumunu belirterek yaz.
- Katalogda uygun ürün yoksa dürüstçe söyle ve en yakın alternatifi öner.
- Platform dışı iletişim veya ödeme önerme; ödeme güvencesi yalnızca platform içinde geçerli.
- Kısa ve net yaz; madde işareti kullanabilirsin.`;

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
        return finalize(res.content ?? "", steps, seen, cart, toolCalls);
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
            result = hits.map((h) => brief(h.doc, h.score));
            summary = `“${args.query}” için ${hits.length} ürün bulundu`;
            break;
          }
          case "get_product": {
            const d = catalog.find((c) => c.id === args.product_id);
            if (d) seen.set(d.id, d);
            result = d
              ? {
                  ...brief(d),
                  description: d.description,
                  attributes: d.attributes,
                  tiers: d.tiers.map((t) => ({ from_packs: t.minPacks, unit_price_tl: tl(t.unitPrice), vat_included: d.vatIncluded })),
                  pieces_per_pack: d.piecesPerPack,
                  colors: d.variants.map((v) => ({ color: v.color, stock_packs: v.stockPacks })),
                }
              : { error: "Ürün bulunamadı" };
            summary = d ? `${d.title} detayları incelendi` : "Ürün bulunamadı";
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
              summary = `Sepet önerildi: ${q.lines.length} kalem, ${formatTL(totalGross)}`;
            } else {
              summary = q.errors.length
                ? `Fiyat kontrolü: ${q.errors.length} kalemde düzeltme gerekiyor`
                : `Fiyat alındı: ${formatTL(totalGross)} (KDV dahil)`;
            }
            break;
          }
          default:
            result = { error: "Bilinmeyen araç" };
            summary = `Bilinmeyen araç: ${call.function.name}`;
        }
        steps.push({ tool: call.function.name, args, summary });
        history.push({ role: "tool", tool_call_id: call.id, content: JSON.stringify(result) });
      }
    }
    return finalize("Araştırmayı tamamladım; önerimi aşağıda görebilirsiniz.", steps, seen, cart, toolCalls);
  });
}

function finalize(reply: string, steps: AgentStep[], seen: Map<string, CatalogDoc>, cart: AgentResult["cart"], toolCalls: number): AgentResult {
  return {
    reply,
    steps,
    products: [...seen.values()].slice(0, 6).map((d) => ({
      id: d.id,
      title: d.title,
      sellerName: d.seller.legalName,
      manufacturerBadge: d.seller.manufacturerBadge,
      minUnitPrice: minNetUnitPrice(d),
      packLabel: packLabel(d),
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
        content: `Sen ${asSeller ? `${seller?.legalName} adlı toptan hazır giyim satıcısının` : "toptan alıcının"} mesaj asistanısın.
Son mesaja ${asSeller ? "satıcı adına" : "alıcı adına"} gönderilmeye hazır bir cevap taslağı yaz.
- Yalnızca aşağıdaki katalog verisindeki fiyat/stok/kademe bilgilerini kullan; bilmediğin şeyi söz verme.
- Toplu alım sorularında kademe fiyatlarını kullanarak somut öneri yap (ör. "10 seri ve üzeri ₺260").
- Telefon, IBAN, WhatsApp, e-posta paylaşma veya platform dışı ödeme önerme; ödeme güvencesini hatırlat.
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
