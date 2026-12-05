/**
 * Satıcı karnesi: geçmiş ticari sohbetlerden çıkarılan gizli puanlar.
 *
 * Girdi YALNIZCA platformun gerçekte bildiği şeylerdir:
 *  - mesaj metinleri ve zaman damgaları (kim, ne zaman, ne yazdı),
 *  - sipariş olguları (sipariş verildi mi, söz verilen ve gerçekleşen teslim günü, iade açıldı mı),
 *  - katalog (hangi ürün aileleri satılıyor).
 * Satıcının "gerçek karakteri" (synthetic/sellers.ts → traits) burada kullanılmaz; değerlendirme bu puanların o karakteri
 * ne kadar geri bulduğunu ölçer.
 *
 * Her metrik 0–1 arası, Beta öncülüyle yumuşatılır: az kanıtlı satıcı platform ortalamasına çekilir, "yeni satıcı" diye işaretlenir.
 */
import { fold } from "../catalog/search-engine";
import { FAMILIES, type Family } from "./vocab";

export interface ConvRow {
  sellerOrgId: string;
  family: string;
  productTitle: string;
  quantity: number;
  unitPrice: number;
  messages: { from: "buyer" | "seller"; at: number; text: string }[];
  facts: { ordered: boolean; promisedDays: number | null; deliveredDays: number | null; returned: boolean };
}

/* ───────────── Sohbet başına sinyaller ───────────── */

const RX = {
  alternative: /partide|parti yarin|muadil|ortak calistigimiz|atolyeden tamamla|yerine .* var|iki partiye|kalanini|araya sokarim/,
  capacityNo: /yetistiremeyiz|o kadar yok|kapasite dolu|fazlasi yok|o yok abi|gelince haber|stokta kalmadi|olcu yok/,
  offPlatform: /whatsapp|watsap|disaridan konus|faturasiz|elden oder|numaram|komisyon yeme/,
  specSeller: /\b\d+([.,]\d+)?\s?(mm|cm|kg|n\b|newton|dns|dansite|m8|m10|martindale|°|derece)|olcu|teyit|numune|cizim|test raporu/,
  counter: /kir\b|iskonto|son kac|olur mu|veriyor|pahali|indirim|pesin versem/,
  refuse: /pazarlik yok|fiyat net|dip|indirim yapamiyoruz|fiyat sabit|inemem/,
  late: /gun oldu|gecikti|hala gelmedi|kargo nerede/,
};
const PRICE = /(\d{1,3}(?:\.\d{3})*|\d+),(\d{2})/g;
const prices = (t: string) => [...t.matchAll(PRICE)].map((m) => Number(m[1]!.replace(/\./g, "")) * 100 + Number(m[2]));

export interface Signals {
  replied: boolean;
  firstResponseMin: number | null;
  alternative: boolean;
  capacityNo: boolean;
  offPlatform: boolean;
  specCare: boolean;
  counter: boolean;
  discount: boolean;
  ordered: boolean;
  onTime: boolean | null;
  returned: boolean;
}

export function signals(c: ConvRow): Signals {
  const firstBuyer = c.messages.find((m) => m.from === "buyer");
  const firstSeller = c.messages.find((m) => m.from === "seller");
  const sellerText = c.messages.filter((m) => m.from === "seller").map((m) => fold(m.text));
  const buyerText = c.messages.filter((m) => m.from === "buyer").map((m) => fold(m.text));
  const sellerPrices = sellerText.flatMap(prices);
  const counter = buyerText.some((t) => RX.counter.test(t));
  return {
    replied: !!firstSeller,
    firstResponseMin: firstSeller && firstBuyer ? Math.max(0, firstSeller.at - firstBuyer.at) : null,
    alternative: sellerText.some((t) => RX.alternative.test(t)),
    capacityNo: sellerText.some((t) => RX.capacityNo.test(t)),
    offPlatform: sellerText.some((t) => RX.offPlatform.test(t)),
    specCare: sellerText.slice(1).some((t) => RX.specSeller.test(t)),
    counter,
    discount: counter && sellerPrices.length >= 2 && sellerPrices[sellerPrices.length - 1]! < sellerPrices[0]!,
    ordered: c.facts.ordered,
    onTime: c.facts.deliveredDays == null || c.facts.promisedDays == null ? null : c.facts.deliveredDays <= c.facts.promisedDays,
    returned: c.facts.returned,
  };
}

/* ───────────── Satıcı karnesi ───────────── */

export const METRICS = ["kapanis", "sorunsuz", "termin", "hiz", "esneklik", "yaraticilik", "cesitlilik", "buyukSiparis", "guven", "fiyat"] as const;
export type Metric = (typeof METRICS)[number];

export const METRIC_LABEL: Record<Metric, { title: string; explain: string }> = {
  kapanis: { title: "Anlaşmaya varma", explain: "Cevap verdiği sohbetlerin ne kadarı siparişe dönmüş" },
  sorunsuz: { title: "Sorunsuz teslim", explain: "Teslim edilen siparişlerde iade/itiraz açılmama oranı" },
  termin: { title: "Termine uyum", explain: "Söz verdiği günde ya da önce teslim etme oranı" },
  hiz: { title: "Yanıt hızı", explain: "İlk cevaba kadar geçen süre ve hiç cevapsız bırakmama" },
  esneklik: { title: "Pazarlığa açıklık", explain: "Karşı teklif gelince fiyatı iyileştirme oranı" },
  yaraticilik: { title: "Çözüm üretme", explain: "Stok/kapasite yetmediğinde parti bölme, muadil, ortak üretim önerme" },
  cesitlilik: { title: "Ürün çeşitliliği", explain: "Kaç farklı ürün ailesinde gerçekten satış yapmış" },
  buyukSiparis: { title: "Büyük sipariş deneyimi", explain: "Teslim ettiği en büyük siparişler" },
  guven: { title: "Platform içi güven", explain: "Alıcıyı WhatsApp/elden ödemeye çekmeye çalışmama" },
  fiyat: { title: "Fiyat avantajı", explain: "Aynı ürün ailesinde platform ortalamasına göre birim fiyat" },
};

export interface MetricValue {
  value: number;
  /** Kaç gözleme dayanıyor */
  n: number;
}
export interface SellerCard {
  sellerOrgId: string;
  conversations: number;
  orders: number;
  metrics: Record<Metric, MetricValue>;
  /** Aile bazında: teslim edilen en büyük sipariş adedi ve sohbet sayısı */
  families: Partial<Record<Family, { conversations: number; orders: number; maxDelivered: number; avgPrice: number }>>;
  newSeller: boolean;
  /** Kanıt notları (risk uyarısı ve açıklama için) */
  notes: { offPlatform: number; returns: number; late: number; ghosted: number; alternatives: number; capacityNo: number; medianResponseMin: number | null; delivered: number };
}

/** Beta öncülünün gücü: "platform ortalamasını kaç gözlem değerinde say". Duyarlılık analizi bunu 2–25 arasında dener. */
export const PRIOR_STRENGTH = 6;
const median = (xs: number[]) => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)]!;
};

export function buildCards(rows: ConvRow[], opts: { priorStrength?: number } = {}): Map<string, SellerCard> {
  const a = opts.priorStrength ?? PRIOR_STRENGTH;
  const beta = (k: number, n: number, prior: number) => (k + a * prior) / (n + a);
  const sig = rows.map((r) => ({ r, s: signals(r) }));
  // Platform geneli öncüller
  const rate = (f: (x: (typeof sig)[number]) => boolean | null, base: (x: (typeof sig)[number]) => boolean) => {
    const b = sig.filter(base);
    return b.length ? b.filter((x) => f(x) === true).length / b.length : 0.5;
  };
  const prior = {
    kapanis: rate((x) => x.s.ordered, (x) => x.s.replied),
    sorunsuz: rate((x) => !x.s.returned, (x) => x.s.ordered),
    termin: rate((x) => x.s.onTime, (x) => x.s.onTime !== null),
    replied: rate((x) => x.s.replied, () => true),
    esneklik: rate((x) => x.s.discount, (x) => x.s.counter && x.s.replied),
    yaraticilik: rate((x) => x.s.alternative, (x) => x.s.alternative || x.s.capacityNo),
    guven: rate((x) => !x.s.offPlatform, (x) => x.s.replied),
  };
  // Aile bazında ortalama birim fiyat (fiyat avantajı için)
  const famPrice = new Map<string, number[]>();
  for (const { r } of sig) famPrice.set(r.productTitle, [...(famPrice.get(r.productTitle) ?? []), r.unitPrice]);
  const titleAvg = new Map([...famPrice].map(([k, v]) => [k, v.reduce((a, b) => a + b, 0) / v.length]));
  const maxOrderAll = Math.max(1, ...sig.filter((x) => x.s.ordered && !x.s.returned).map((x) => x.r.quantity));

  const bySeller = new Map<string, typeof sig>();
  for (const x of sig) bySeller.set(x.r.sellerOrgId, [...(bySeller.get(x.r.sellerOrgId) ?? []), x]);

  const cards = new Map<string, SellerCard>();
  for (const [sellerOrgId, xs] of bySeller) {
    const replied = xs.filter((x) => x.s.replied);
    const ordered = xs.filter((x) => x.s.ordered);
    const delivered = xs.filter((x) => x.s.onTime !== null);
    const countered = replied.filter((x) => x.s.counter);
    const squeezed = xs.filter((x) => x.s.alternative || x.s.capacityNo);
    const delivOk = ordered.filter((x) => !x.s.returned);

    const families: SellerCard["families"] = {};
    for (const f of FAMILIES) {
      const fx = xs.filter((x) => x.r.family === f);
      if (!fx.length) continue;
      const fo = fx.filter((x) => x.s.ordered);
      families[f] = {
        conversations: fx.length,
        orders: fo.length,
        maxDelivered: Math.max(0, ...fo.filter((x) => !x.s.returned).map((x) => x.r.quantity)),
        avgPrice: Math.round(fx.reduce((s, x) => s + x.r.unitPrice, 0) / fx.length),
      };
    }

    // Hız: cevapsız bırakmama × ilk yanıt süresi (medyan 30 dk → ~0.9, 6 saat → ~0.3)
    const med = median(replied.map((x) => x.s.firstResponseMin!)) ?? 240;
    const replyRate = beta(replied.length, xs.length, prior.replied);
    const speed = Math.exp(-med / 300);

    // Fiyat: aynı ürünün platform ortalamasına oranı; %10 ucuz → 0.8, %10 pahalı → 0.2
    const ratios = xs.map((x) => x.r.unitPrice / (titleAvg.get(x.r.productTitle) ?? x.r.unitPrice));
    const ratio = ratios.reduce((a, b) => a + b, 0) / ratios.length;
    const famCount = Object.values(families).filter((f) => f!.orders > 0).length;
    const bigOrders = delivOk.map((x) => x.r.quantity).sort((a, b) => b - a);
    const bigScore = bigOrders.length ? Math.log10(1 + (bigOrders[Math.min(2, bigOrders.length - 1)] ?? 0)) / Math.log10(1 + maxOrderAll) : 0;

    const metrics: Record<Metric, MetricValue> = {
      kapanis: { value: beta(ordered.length, replied.length, prior.kapanis), n: replied.length },
      sorunsuz: { value: beta(delivOk.length, ordered.length, prior.sorunsuz), n: ordered.length },
      termin: { value: beta(delivered.filter((x) => x.s.onTime).length, delivered.length, prior.termin), n: delivered.length },
      hiz: { value: replyRate * (0.35 + 0.65 * speed), n: xs.length },
      esneklik: { value: beta(countered.filter((x) => x.s.discount).length, countered.length, prior.esneklik), n: countered.length },
      yaraticilik: { value: beta(squeezed.filter((x) => x.s.alternative).length, squeezed.length, prior.yaraticilik), n: squeezed.length },
      cesitlilik: { value: Math.min(1, famCount / 6), n: famCount },
      buyukSiparis: { value: Math.max(0, Math.min(1, bigScore)), n: bigOrders.length },
      guven: { value: beta(replied.filter((x) => !x.s.offPlatform).length, replied.length, prior.guven), n: replied.length },
      fiyat: { value: Math.max(0, Math.min(1, 0.5 - (ratio - 1) * 3)), n: xs.length },
    };
    for (const m of METRICS) metrics[m].value = Math.round(metrics[m].value * 1000) / 1000;

    cards.set(sellerOrgId, {
      sellerOrgId,
      conversations: xs.length,
      orders: ordered.length,
      metrics,
      families,
      newSeller: xs.length < 15 || ordered.length < 5,
      notes: {
        offPlatform: xs.filter((x) => x.s.offPlatform).length,
        returns: xs.filter((x) => x.s.returned).length,
        late: delivered.filter((x) => !x.s.onTime).length,
        ghosted: xs.length - replied.length,
        alternatives: xs.filter((x) => x.s.alternative).length,
        capacityNo: xs.filter((x) => x.s.capacityNo).length,
        medianResponseMin: median(replied.map((x) => x.s.firstResponseMin!)),
        delivered: delivered.length,
      },
    });
  }
  return cards;
}

/* ───────────── Platform geneli: ortalamalar ve veriden çıkan ipuçları ───────────── */

export interface PlatformStats {
  avg: Record<Metric, number>;
  /** Aile bazında: ölçü/teknik teyit yapılan ve yapılmayan siparişlerde iade oranı, pazarlıkta ortalama indirim */
  family: Partial<Record<Family, { orders: number; returnWithSpec: number; returnWithoutSpec: number; avgDiscount: number; topReturnReason: string | null }>>;
}

export function platformStats(rows: (ConvRow & { outcome?: string; reason?: string })[], cards: Map<string, SellerCard>): PlatformStats {
  const list = [...cards.values()].filter((c) => !c.newSeller);
  const avg = Object.fromEntries(METRICS.map((m) => [m, list.reduce((s, c) => s + c.metrics[m].value, 0) / Math.max(1, list.length)])) as Record<Metric, number>;
  const family: PlatformStats["family"] = {};
  for (const f of FAMILIES) {
    const fx = rows.filter((r) => r.family === f).map((r) => ({ r, s: signals(r) }));
    const ord = fx.filter((x) => x.s.ordered);
    if (!ord.length) continue;
    const spec = ord.filter((x) => x.s.specCare);
    const noSpec = ord.filter((x) => !x.s.specCare);
    const rr = (xs: typeof ord) => (xs.length ? xs.filter((x) => x.s.returned).length / xs.length : 0);
    const discounts = fx
      .filter((x) => x.s.discount)
      .map((x) => {
        const p = x.r.messages.filter((m) => m.from === "seller").flatMap((m) => prices(fold(m.text)));
        return p.length >= 2 ? 1 - p[p.length - 1]! / p[0]! : 0;
      })
      .filter((d) => d > 0 && d < 0.3);
    // İade nedeni: platformdaki iade/itiraz formunda alıcının seçtiği neden
    const reasons = new Map<string, number>();
    for (const x of fx) if (x.r.outcome === "RETURNED" && x.r.reason) reasons.set(x.r.reason, (reasons.get(x.r.reason) ?? 0) + 1);
    family[f] = {
      orders: ord.length,
      returnWithSpec: rr(spec),
      returnWithoutSpec: rr(noSpec),
      avgDiscount: discounts.length ? discounts.reduce((a, b) => a + b, 0) / discounts.length : 0,
      topReturnReason: [...reasons].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null,
    };
  }
  return { avg, family };
}
