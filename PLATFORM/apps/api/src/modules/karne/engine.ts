/**
 * Eşleştirme motoru (saf fonksiyonlar, DB yok): istek + teklifler + satıcı karneleri → sıralı öneri.
 *  A) Sıralama: isteğin ağırlıklarıyla karne puanlarının ağırlıklı ortalaması × kapasite uyumu
 *  B) Risk uyarıları: karnede ortalamanın belirgin altında kalan, alıcının önemsediği konular
 *  C) Sonraki adım: satıcıya ilk mesaj taslağı + veriden çıkan pazarlık/teyit ipuçları
 * Üyelik paketi bu sıralamaya girmez (arama vitrinindeki üyelik etkisinden ayrı tutulur).
 */
import { formatTL } from "@tedarikhub/shared";
import type { MatchIntent } from "./intent";
import { METRIC_LABEL, METRICS, type Metric, type PlatformStats, type SellerCard } from "./score";
import { FAMILY_LABEL, type Family } from "./vocab";

export interface SellerOffer {
  sellerOrgId: string;
  sellerName: string;
  city: string;
  district: string | null;
  manufacturer: boolean;
  membershipTier: string;
  productId: string;
  productTitle: string;
  family: Family;
  unitPrice: number;
  piecesPerPack: number;
  packName: string | null;
  stockPieces: number;
  image: string | null;
}

export interface Reason {
  metric: Metric;
  title: string;
  value: number;
  avg: number;
  text: string;
}
export interface Risk {
  level: "yuksek" | "orta" | "bilgi";
  text: string;
}
export interface Ranked {
  offer: SellerOffer;
  score: number;
  fit: { ok: boolean; factor: number; text: string | null };
  reasons: Reason[];
  risks: Risk[];
  metrics: Record<Metric, { value: number; n: number; avg: number }>;
  newSeller: boolean;
  evidence: { conversations: number; orders: number };
  opening: string;
}

const pct = (x: number) => `%${Math.round(x * 100)}`;

export function emptyCard(sellerOrgId: string, stats: PlatformStats): SellerCard {
  return {
    sellerOrgId,
    conversations: 0,
    orders: 0,
    metrics: Object.fromEntries(METRICS.map((m) => [m, { value: stats.avg[m], n: 0 }])) as SellerCard["metrics"],
    families: {},
    newSeller: true,
    notes: { offPlatform: 0, returns: 0, late: 0, ghosted: 0, alternatives: 0, capacityNo: 0, medianResponseMin: null, delivered: 0 },
  };
}

/** Kapasite uyumu: istenen adet, satıcının bu ailede TESLİM ETTİĞİ en büyük sipariş ve raftaki stokla karşılaştırılır */
export function capacityFit(intent: MatchIntent, offer: SellerOffer, card: SellerCard) {
  const q = intent.quantity;
  if (!q) return { ok: true, factor: 1, text: null };
  const proven = card.families[offer.family]?.maxDelivered ?? 0;
  const cap = Math.max(proven, offer.stockPieces);
  if (q <= cap) return { ok: true, factor: 1, text: proven >= q ? `Bu adette daha önce teslim etmiş (en büyük: ${proven.toLocaleString("tr-TR")})` : `Stokta ${offer.stockPieces.toLocaleString("tr-TR")} adet var` };
  if (q <= cap * 2.5 && card.metrics.yaraticilik.value >= 0.6)
    return { ok: false, factor: 0.85, text: `${q.toLocaleString("tr-TR")} adet stok/kanıtlı kapasitenin üstünde; geçmişte parti bölerek ya da muadille çözüm üretmiş` };
  return { ok: false, factor: 0.6, text: `${q.toLocaleString("tr-TR")} adet için kanıt yok (en büyük teslimi ${proven.toLocaleString("tr-TR")}, stok ${offer.stockPieces.toLocaleString("tr-TR")})` };
}

export function scoreOf(intent: MatchIntent, card: SellerCard, fitFactor: number) {
  let sum = 0;
  let wsum = 0;
  for (const m of METRICS) {
    sum += intent.weights[m] * card.metrics[m].value;
    wsum += intent.weights[m];
  }
  return (sum / (wsum || 1)) * fitFactor;
}

function reasonText(m: Metric, v: number, avg: number, card: SellerCard): string {
  switch (m) {
    case "sorunsuz":
      return `İade/itiraz olmadan teslim: ${pct(v)} (platform ${pct(avg)})`;
    case "termin":
      return `Söz verilen günde teslim: ${pct(v)} (platform ${pct(avg)})`;
    case "hiz":
      return card.notes.medianResponseMin != null ? `Genelde ${humanMin(card.notes.medianResponseMin)} içinde dönüyor` : "Hızlı dönüş yapıyor";
    case "esneklik":
      return `Karşı teklife fiyat iyileştirme: ${pct(v)} (platform ${pct(avg)})`;
    case "yaraticilik":
      return `Stok/kapasite yetmeyince çözüm üretmiş (${card.notes.alternatives} kez parti bölme, muadil, ortak üretim)`;
    case "cesitlilik":
      return `${Object.values(card.families).filter((f) => f!.orders > 0).length} farklı ürün ailesinde satışı var, tek yerden tedarik`;
    case "buyukSiparis":
      return `Büyük siparişleri sorunsuz teslim etmiş`;
    case "guven":
      return `Alıcıyı platform dışına çekmiyor (platform içi kalma: ${pct(v)})`;
    case "fiyat":
      return `Fiyatı platform ortalamasının altında`;
    case "kapanis":
      return `Anlaşmayla biten sohbet: ${pct(v)} (platform ${pct(avg)})`;
  }
}

const humanMin = (m: number) => (m < 60 ? `${Math.max(1, Math.round(m))} dakika` : m < 1440 ? `${Math.round(m / 60)} saat` : `${Math.round(m / 1440)} gün`);

function risksFor(intent: MatchIntent, card: SellerCard, stats: PlatformStats, fit: Ranked["fit"]): Risk[] {
  const r: Risk[] = [];
  const v = (m: Metric) => card.metrics[m].value;
  const imp = (m: Metric) => intent.weights[m] >= 1;
  if (card.notes.offPlatform >= 2 && v("guven") < stats.avg.guven - 0.04)
    r.push({ level: "yuksek", text: `Geçmiş ${card.notes.offPlatform} sohbette alıcıyı WhatsApp'a ya da elden/faturasız ödemeye yönlendirmiş. Ödemeyi platformdan yapın; teslim onayı ve iade süreci yalnızca orada işler.` });
  if (v("sorunsuz") < stats.avg.sorunsuz - 0.03 && card.notes.returns >= 2)
    r.push({ level: imp("sorunsuz") ? "yuksek" : "orta", text: `${card.notes.returns} siparişte iade/itiraz açılmış (sorunsuz teslim ${pct(v("sorunsuz"))}, platform ${pct(stats.avg.sorunsuz)}). Numune isteyin, ölçüleri yazılı teyit edin.` });
  if (v("termin") < stats.avg.termin - 0.06 && card.notes.late >= 2)
    r.push({ level: imp("termin") ? "yuksek" : "orta", text: `Gecikmeli teslim oranı ${pct(1 - v("termin"))}. Termini siparişe yazdırın, acil işte yedek satıcı belirleyin.` });
  if (card.notes.medianResponseMin != null && card.notes.medianResponseMin > 180)
    r.push({ level: imp("hiz") ? "orta" : "bilgi", text: `Geç dönüyor: ilk yanıt medyanı ~${humanMin(card.notes.medianResponseMin)}; ${card.notes.ghosted} sohbeti hiç cevapsız bırakmış.` });
  if (!fit.ok && fit.text) r.push({ level: fit.factor < 0.7 ? "yuksek" : "orta", text: fit.text });
  if (card.newSeller) r.push({ level: "bilgi", text: `Az geçmiş (${card.conversations} sohbet): puanlar platform ortalamasına yakın tutuldu, kesin değil.` });
  return r;
}

/** C) Satıcıya ilk mesaj taslağı: isteği netleştirir, veride iadeyi azaltan adımları içerir */
function openingFor(intent: MatchIntent, offer: SellerOffer): string {
  const q = intent.quantity ? `${intent.quantity.toLocaleString("tr-TR")} adet ` : "";
  const lines = [`Merhaba, ${q}${offer.productTitle} için fiyat ve termin alabilir miyim?`];
  const ask: Record<Family, string> = {
    teker: "Çap, teker başı taşıma yükü ve fren durumunu yazılı teyit edebilir misiniz?",
    ayak: "Boy, bağlantı civatası (M8/M10) ve boya tipini teyit edebilir misiniz?",
    mentese: "Kap çapı, bindirme tipi ve fren durumunu teyit edebilir misiniz?",
    ray: "Boy, açılım tipi ve taşıma yükünü teyit edebilir misiniz?",
    amortisor: "Newton değeri ve boyunu teyit edebilir misiniz?",
    kulp: "Delik arası ölçüsü ve kaplama rengini teyit edebilir misiniz? Bir numune rica ederim.",
    vida: "Ölçü, kaplama ve kutu içi adedini teyit edebilir misiniz?",
    sunger: "Dansite ve kesim ölçülerini yazılı teyit edebilir misiniz?",
    kumas: "Martindale değeri, en ve renk kartelasını paylaşabilir misiniz? Tüm topların aynı lottan olmasını rica ederim.",
    levha: "Kalınlık, ebat ve kesim/bantlama hizmetini teyit edebilir misiniz?",
  };
  lines.push(ask[offer.family]);
  if (intent.priorities.includes("acil")) lines.push("İş acil; en geç kaç günde sevk edebileceğinizi yazar mısınız?");
  if (intent.quantity && intent.quantity >= 5000) lines.push("Tek seferde mümkün değilse parti parti sevkiyat da olur, planı paylaşırsanız sevinirim.");
  if (intent.priorities.includes("surekli")) lines.push("Uygun olursa düzenli çalışmak istiyoruz.");
  lines.push("Ödemeyi platform üzerinden yapacağız.");
  return lines.join(" ");
}

export function rankSellers(intent: MatchIntent, offers: SellerOffer[], cards: Map<string, SellerCard>, stats: PlatformStats): Ranked[] {
  // Satıcı başına tek teklif: gelen sırada ilk (arama alaka sırası) ürün
  const seen = new Set<string>();
  const unique = offers.filter((o) => (seen.has(o.sellerOrgId) ? false : (seen.add(o.sellerOrgId), true)));
  const ranked = unique.map((offer) => {
    const card = cards.get(offer.sellerOrgId) ?? emptyCard(offer.sellerOrgId, stats);
    const fit = capacityFit(intent, offer, card);
    const score = scoreOf(intent, card, fit.factor);
    const contrib = METRICS.map((m) => ({ m, d: intent.weights[m] * (card.metrics[m].value - stats.avg[m]) }))
      .filter((x) => x.d > 0.015 && card.metrics[x.m].n > 0)
      .sort((a, b) => b.d - a.d)
      .slice(0, 3);
    return {
      offer,
      score: Math.round(score * 1000) / 1000,
      fit,
      reasons: contrib.map(({ m }) => ({ metric: m, title: METRIC_LABEL[m].title, value: card.metrics[m].value, avg: Math.round(stats.avg[m] * 1000) / 1000, text: reasonText(m, card.metrics[m].value, stats.avg[m], card) })),
      risks: risksFor(intent, card, stats, fit),
      metrics: Object.fromEntries(METRICS.map((m) => [m, { ...card.metrics[m], avg: Math.round(stats.avg[m] * 1000) / 1000 }])) as Ranked["metrics"],
      newSeller: card.newSeller,
      evidence: { conversations: card.conversations, orders: card.orders },
      opening: openingFor(intent, offer),
    } satisfies Ranked;
  });
  return ranked.sort((a, b) => b.score - a.score);
}

/** C) Bu aile için veriden çıkan genel ipuçları (alıcıya) */
export function tipsFor(intent: MatchIntent, stats: PlatformStats): string[] {
  if (!intent.family) return [];
  const f = stats.family[intent.family];
  if (!f) return [];
  const tips: string[] = [];
  if (f.returnWithoutSpec > f.returnWithSpec && f.orders >= 20)
    tips.push(`${FAMILY_LABEL[intent.family]} siparişlerinde ölçü/teknik detay yazılı teyit edildiğinde iade ${pct(f.returnWithSpec)}, edilmediğinde ${pct(f.returnWithoutSpec)}. Teyidi mesajda isteyin.`);
  if (f.avgDiscount > 0.01) tips.push(`Karşı teklif verilen sohbetlerde satıcılar ortalama ${pct(f.avgDiscount)} indirim yapmış; ilk fiyatı kabul etmeden önce sorun.`);
  const reason: Record<string, string> = { olcu_uyumsuz: "ölçü uyumsuzluğu", kalite: "kalite", hasar_eksik: "eksik/hasarlı teslim", renk_farki: "renk/ton farkı" };
  if (f.topReturnReason && reason[f.topReturnReason]) tips.push(`Bu ailede en sık iade nedeni: ${reason[f.topReturnReason]}. Teslimde açılış videosu çekin.`);
  return tips;
}

export const priceText = (o: SellerOffer) => `${formatTL(o.unitPrice)} / adet + KDV`;
