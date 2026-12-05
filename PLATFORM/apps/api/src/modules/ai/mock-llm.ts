import { parseTextCatalog } from "../catalog-import/parse";
import type { ChatMessage, ChatRequest, ChatResponse, Llm, ToolCall } from "./llm";

/**
 * TEST MODU: gerçek model olmadan AI ekranlarını denemek için kurallı sahte model (AI_PROVIDER=mock).
 *
 * Gerçek bir tool-calling modelinin izleyeceği adımları basit kurallarla taklit eder; araçlar, fiyat motoru,
 * retrieval ve doğrulama gerçek kod üzerinden çalışır. Görseli analiz ETMEZ. Arayüz "Test modu" rozeti gösterir.
 * Demo/prod için kullanılmaz.
 */
export class MockLlm implements Llm {
  readonly providerName = "Test modu (sahte model)";
  readonly model = "mock";
  readonly visionModel = "mock";
  readonly embeddingModel = null;
  readonly isMock = true;

  async embed() {
    return null;
  }

  async chat(req: ChatRequest): Promise<ChatResponse> {
    await new Promise((r) => setTimeout(r, 350)); // arayüzde "düşünüyor" durumunu görebilmek için
    const name = req.responseSchema?.name;
    if (name === "listing_draft") return text(listingDraft(lastUserText(req.messages)));
    if (name === "reply_suggestion") return text(replySuggestion(req.messages));
    if (name === "catalog_extract") return text(catalogExtract(lastUserText(req.messages)));
    if (name === "leakage") return text(leakage(lastUserText(req.messages)));
    if (req.tools?.length) return agentStep(req.messages);
    return text("Test modu: bu istek için kural tanımlı değil.");
  }
}

const text = (content: string | object): ChatResponse => ({
  content: typeof content === "string" ? content : JSON.stringify(content),
  toolCalls: [],
});
let seq = 0;
const call = (name: string, args: unknown): ChatResponse => ({
  content: null,
  toolCalls: [{ id: `mock_${++seq}`, type: "function", function: { name, arguments: JSON.stringify(args) } }],
});

function lastUserText(messages: ChatMessage[]) {
  const m = [...messages].reverse().find((x) => x.role === "user");
  if (!m) return "";
  if (typeof m.content === "string") return m.content;
  return m.content.map((p) => (p.type === "text" ? p.text : "")).join(" ");
}

// ── Ajan ──
const STOP = new Set(["adet", "tl", "altı", "alti", "olsun", "üretici", "uretici", "için", "icin", "civarı", "civari", "seri", "koli", "kutu", "bana", "lazım", "lazim", "istiyorum", "renk", "fabrika", "mağazam", "magazam", "otel", "projesi", "bütçe", "max", "en", "fazla", "ve", "ile", "bir"]);

function toolResults(messages: ChatMessage[]) {
  const calls = new Map<string, ToolCall>();
  for (const m of messages) if (m.role === "assistant") for (const c of m.tool_calls ?? []) calls.set(c.id, c);
  return messages
    .filter((m): m is Extract<ChatMessage, { role: "tool" }> => m.role === "tool")
    .map((m) => ({ name: calls.get(m.tool_call_id)?.function.name ?? "", args: JSON.parse(calls.get(m.tool_call_id)?.function.arguments ?? "{}"), result: JSON.parse(m.content) }));
}

function agentStep(messages: ChatMessage[]): ChatResponse {
  const ask = lastUserText(messages);
  const results = toolResults(messages);
  const last = results[results.length - 1];

  if (!last) {
    const budget = ask.match(/(\d[\d.]*)\s*(tl|₺)/i);
    const query = ask
      .toLocaleLowerCase("tr")
      .replace(/[^\p{L}\s]/gu, " ")
      .split(/\s+/)
      .filter((w) => w.length > 2 && !STOP.has(w))
      .join(" ");
    return call("search_products", {
      query: query || ask,
      ...(budget ? { max_unit_price_tl: Number(budget[1]!.replace(/\./g, "")) } : {}),
      ...(/üretici|uretici|fabrika/i.test(ask) ? { manufacturer_only: true } : {}),
    });
  }

  if (last.name === "search_products") {
    const hits = last.result as { product_id: string }[];
    if (!hits.length) {
      // filtreler çok darsa bir kez filtresiz dene
      if (results.length === 1 && (last.args.max_unit_price_tl || last.args.manufacturer_only)) return call("search_products", { query: last.args.query });
      return text("Bu kriterlere uyan ürün bulamadım. Bütçeyi veya ürün tipini biraz genişletir misiniz?");
    }
    return call("get_product", { product_id: hits[0]!.product_id });
  }

  if (last.name === "get_product") {
    const p = last.result as { product_id: string; moq_packs: number; pieces_per_pack: number; colors: { color: string; stock_packs: number }[] };
    const items = planItems(p, ask);
    return items.length ? call("quote", { items }) : text("Ürünün stoğu yok görünüyor, başka bir model önerebilirim.");
  }

  if (last.name === "quote") {
    const items = last.args.items;
    return call("propose_cart", { items, rationale: rationale(results) });
  }

  if (last.name === "propose_cart") {
    const r = last.result as { lines: { title: string; color: string; packs: number; unit_price_tl: number }[]; total_tl_incl_vat: number; total_pieces: number; errors: unknown[] };
    if (r.errors.length || !r.lines.length) return text("Fiyat kontrolünde sorun çıktı; adetleri birlikte netleştirelim.");
    const l = r.lines[0]!;
    return text(
      `${l.title} ihtiyacına uyuyor. ${r.lines.map((x) => `${x.color} ${x.packs} paket`).join(", ")} ile toplam ${r.total_pieces} adet; adet fiyatı ${tl(l.unit_price_tl)} + KDV, sepet ${tl(r.total_tl_incl_vat)} (KDV dahil). Fiyatlar fiyat motorundan geldi; isterseniz renk veya adeti değiştirebilirim.`,
    );
  }
  return text("Araştırmayı tamamladım.");
}

const tl = (n: number) => `₺${n.toLocaleString("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

function planItems(p: { product_id: string; moq_packs: number; pieces_per_pack: number; colors: { color: string; stock_packs: number }[] }, ask: string) {
  const colors = p.colors.filter((c) => c.stock_packs > 0).slice(0, 2);
  if (!colors.length) return [];
  const packsAsked = Number(ask.match(/(\d+)\s*(seri|koli|paket)/i)?.[1] ?? 0);
  const wanted = Number(ask.match(/(\d+)\s*adet/i)?.[1] ?? 0) || (packsAsked ? packsAsked * p.pieces_per_pack : p.pieces_per_pack * 10);
  const perColor = Math.max(p.moq_packs, Math.ceil(wanted / p.pieces_per_pack / colors.length));
  return colors.map((c) => ({ product_id: p.product_id, color: c.color, packs: Math.min(perColor, c.stock_packs) }));
}

function rationale(results: { name: string; result: any }[]) {
  const q = results.find((r) => r.name === "quote")?.result;
  return q ? `Toplam ${q.total_pieces} adet; minimum ve kademe kontrolü fiyat motorunda yapıldı.` : "";
}

// ── Fotoğraftan ilan (görseli analiz etmez; notu kullanır) ──
type Kind = { re: RegExp; slug: string; title: string; unit: string; packName: string; per: number; options: string[]; attrs: Record<string, string>; seri?: boolean };
const KINDS: Kind[] = [
  { re: /ofis|çalışma koltu|yönetici/i, slug: "ofis-mobilyasi", title: "Ergonomik Ofis Koltuğu, File Sırt", unit: "adet", packName: "koli", per: 2, options: ["Siyah", "Gri"], attrs: { Sırt: "File", Amortisör: "Sınıf 4" } },
  { re: /kanepe|koltuk|berjer|çekyat/i, slug: "oturma-grubu", title: "Üçlü Kanepe, Kumaş Döşeme", unit: "adet", packName: "koli", per: 1, options: ["Gri", "Bej"], attrs: { İskelet: "Kayın", Döşeme: "Kumaş" } },
  { re: /sandalye|tabure/i, slug: "masa-sandalye", title: "Masif Ahşap Sandalye, Döşemeli", unit: "adet", packName: "koli", per: 2, options: ["Ceviz", "Natürel"], attrs: { İskelet: "Masif kayın", Döşeme: "Kumaş" } },
  { re: /masa|sehpa/i, slug: "masa-sandalye", title: "Ahşap Yemek Masası 160x90", unit: "adet", packName: "koli", per: 1, options: ["Ceviz", "Meşe"], attrs: { Malzeme: "MDF tabla, kayın ayak" } },
  { re: /gardırop|dolap|komodin/i, slug: "yatak-odasi", title: "Gardırop 3 Kapaklı", unit: "adet", packName: "koli", per: 1, options: ["Beyaz", "Ceviz"], attrs: { Gövde: "E1 MDF" } },
  { re: /yatak|baza|yastık/i, slug: "yatak", title: "Pocket Yaylı Yatak 160x200", unit: "adet", packName: "paket", per: 1, options: ["Beyaz"], attrs: { Yay: "Pocket", Sertlik: "Orta-sert" } },
  { re: /vida|cıvata|civata|somun|çivi|dübel/i, slug: "baglanti", title: "Sunta Vidası 4x40 (Kutu 1000)", unit: "adet", packName: "kutu", per: 1000, options: ["Standart"], attrs: { Ölçü: "4x40 mm", Kaplama: "Galvaniz" } },
  { re: /menteşe|ray|kulp|tekerlek/i, slug: "mobilya-aksesuar", title: "Frenli Mobilya Menteşesi 35 mm (Kutu 100)", unit: "adet", packName: "kutu", per: 100, options: ["Nikel"], attrs: { Kap: "35 mm" } },
  { re: /kilit|kapı kolu|barel/i, slug: "kilit-kapi", title: "Çelik Kapı Kilidi, Barelli", unit: "adet", packName: "koli", per: 10, options: ["Standart"], attrs: { Dil: "3" } },
  { re: /matkap|taşlama|testere/i, slug: "elektrikli-aletler", title: "18V Akülü Darbeli Matkap Seti", unit: "adet", packName: "koli", per: 4, options: ["Standart"], attrs: { Voltaj: "18V" } },
  { re: /tornavida|pense|çekiç|anahtar/i, slug: "hirdavat", title: "Tornavida Seti", unit: "adet", packName: "koli", per: 12, options: ["Standart"], attrs: { Malzeme: "CRV çelik" } },
  { re: /silikon|boya|vernik|tutkal/i, slug: "yapi-boya", title: "Şeffaf Silikon 280 ml", unit: "adet", packName: "koli", per: 24, options: ["Şeffaf"], attrs: { Hacim: "280 ml" } },
];

function listingDraft(note: string) {
  const k = KINDS.find((x) => x.re.test(note));
  const seri = Boolean(k?.seri);
  return {
    isProduct: true,
    categorySlug: k?.slug ?? "masa-sandalye",
    title: k?.title ?? "Masif Ahşap Sandalye, Döşemeli",
    description: "Test modu taslağı: gerçek görsel analizi yapılmadı. Başlık ve özellikleri ürüne göre düzenleyin.",
    attributes: k?.attrs ?? { İskelet: "Masif kayın" },
    colors: k?.options ?? ["Ceviz", "Natürel"],
    packType: seri ? "SERI" : "KOLI",
    assortment: seri ? [{ size: "S", count: 1 }, { size: "M", count: 2 }, { size: "L", count: 2 }, { size: "XL", count: 1 }] : [],
    unit: k?.unit ?? "adet",
    packName: k?.packName ?? "koli",
    piecesPerPack: k?.per ?? 2,
    confidence: 0.5,
    warnings: ["Test modu: görsel analiz edilmedi. Ürün notuna göre örnek değerlerle dolduruldu."],
  };
}

// ── Mesaj cevap taslağı (sistem mesajındaki katalog verisini kullanır) ──
function replySuggestion(messages: ChatMessage[]) {
  const sys = messages.find((m) => m.role === "system")?.content;
  const tiers = typeof sys === "string" ? [...sys.matchAll(/"(\d+\+ paket: [^"]+)"/g)].map((m) => m[1]!) : [];
  const stock = typeof sys === "string" ? [...sys.matchAll(/"([^"]+: \d+ paket)"/g)].map((m) => m[1]!) : [];
  const facts = [...tiers.slice(0, 2), ...stock.slice(0, 2)];
  const reply = tiers.length
    ? `Merhaba, ilginiz için teşekkürler. Fiyatlarımız: ${tiers.slice(0, 2).join(", ")}. ${stock.length ? `Stokta ${stock.slice(0, 2).join(", ")} var. ` : ""}Siparişinizi platform üzerinden verirseniz ödemeniz teslim onayınızdan sonra satıcıya aktarılır.`
    : "Merhaba, ilginiz için teşekkürler. Ürün sayfasındaki kademeli fiyatlar günceldir; siparişinizi platform üzerinden verirseniz ödemeniz teslim onayınızdan sonra satıcıya aktarılır.";
  return { reply, intent: /fiyat|seri|koli|indirim|alırsam/i.test(lastUserText(messages)) ? "BULK_DISCOUNT" : "OTHER", facts_used: facts };
}

// ── Örtük kaçak tespiti (anahtar ifade kuralı) ──
function leakage(msg: string) {
  const hit = msg.match(/(elden|nakit|dükkana gel|dukkana gel|dışarıdan|disaridan|komisyon(suz| olmasın)|hesabıma at|numaramı|instagram|telegram)/i);
  return hit
    ? { offPlatformIntent: true, confidence: 0.85, reason: `“${hit[1]}” ifadesi platform dışı ödeme/iletişim girişimi olabilir` }
    : { offPlatformIntent: false, confidence: 0.9, reason: "normal ürün konuşması" };
}

// ── Katalog içe aktarma: gerçek model metni yapılandırır; test modunda kurallı ayrıştırıcı aynı şemayı üretir ──
function catalogExtract(userText: string) {
  const body = userText.includes("\n---\n") ? userText.slice(userText.indexOf("\n---\n") + 5) : userText;
  return {
    products: parseTextCatalog(body)
      .slice(0, 80)
      .map((p) => ({ title: p.title, price: p.price != null ? p.price / 100 : null, sku: p.sku, packText: p.packText })),
  };
}
