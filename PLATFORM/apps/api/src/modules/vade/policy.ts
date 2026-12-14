/**
 * Vadeli alım (ticari "şimdi al, sonra öde") teklif kuralları.
 *
 * Akış: vadeli ödemeyi bir finansman ortağı (banka/faktoring) karşılar, satıcıya parası platformun bugünkü akışıyla
 * (teslim onayından sonra) geçer, alıcı finansman ortağına vade sonunda öder. Bu modül yalnızca teklifi hesaplar:
 * alıcıya ne kadar limit ve hangi vadeler açılır, hangi sipariş vadeye alınmaz, nedenleri. Ödeme bu yöntemle henüz alınmaz.
 *
 * İki risk ayrı bakılır:
 *  1. Alıcı ödemesini yapar mı? Platformdaki ödeme ve sipariş geçmişinden kurallı limit (gerçek geri ödeme verisi
 *     olmadığı için model değil, açık kurallar; sayılar finansman ortağıyla birlikte ayarlanmalı).
 *  2. Sipariş sorunlu biter mi? Risk modelinin olasılığı. Sorunlu biten siparişte (iade/itiraz, gecikme) alıcı
 *     vadesinde ödemeyi haklı olarak durdurur; bu yüzden yüksek riskli sipariş vadeye alınmaz, orta riskli kısa vadeyle sınırlanır.
 */

import { LINE_POLICY } from "../operator/signals";

const LINE_HOLD_HOURS = LINE_POLICY.holdHours;
const LINE_WATCH_FACTOR = LINE_POLICY.watchLimitFactor;

export const VADE_POLICY = {
  /** Örnek aylık vade farkı; gerçek oran finansman ortağının fiyatıyla belirlenir */
  monthlyRate: 0.035,
  /** Geçmişi olmayan, kimliği doğrulanmış alıcıya açılan başlangıç limiti (kuruş) */
  starterLimit: 25_000_00,
  /** Son 12 ayda tamamlanan sipariş hacminin ne kadarı limite eklenir */
  historyShare: 0.5,
  maxLimit: 1_000_000_00,
  /** Her itiraz ve her ödenmeyip süresi dolan ödeme limiti bu oranda düşürür */
  disputePenalty: 0.2,
  unpaidPenalty: 0.25,
  /** Bu kadar ödenmeyen ödeme varsa vadeli alım açılmaz */
  unpaidBlock: 3,
  terms: [
    { days: 30, minCompleted: 0, maxDisputes: Number.POSITIVE_INFINITY },
    { days: 60, minCompleted: 3, maxDisputes: 1 },
    { days: 90, minCompleted: 6, maxDisputes: 0 },
  ],
};
export type VadePolicy = typeof VADE_POLICY;

export type RiskLevel = "dusuk" | "orta" | "yuksek";

export interface BuyerHistory {
  verified: boolean;
  /** Son 12 ayda tamamlanan sipariş sayısı ve KDV dahil hacmi (kuruş) */
  completedOrders: number;
  completedVolume: number;
  /** Alıcının açtığı itirazlar (son 12 ay) */
  disputes: number;
  /** Sipariş oluşturup ödemesi yapılmadan süresi dolan ya da başarısız olan ödemeler (son 12 ay) */
  unpaidCheckouts: number;
  /** Operatör sinyali: hesaba bağlı telefon hattında yakın zamanda SIM değişikliği (bkz. modules/operator) */
  line?: { level: "temiz" | "dikkat" | "yuksek" | "bilinmiyor"; text: string };
}

export interface OrderForVade {
  sellerId: string;
  sellerName: string;
  /** KDV dahil, kuruş */
  gross: number;
  risk: { probability: number; level: RiskLevel; levelLabel: string; baseRate: number; actions: string[] };
}

export interface VadeTerm {
  days: number;
  available: boolean;
  /** Neden açık değil (available=false ise) */
  reason?: string;
  /** Vadeye alınan tutar üzerinden vade farkı ve vade sonunda ödenecek toplam (kuruş) */
  fee: number;
  dueTotal: number;
  dueDate: string;
}

export interface VadeOffer {
  eligible: boolean;
  /** Vadeli alım hiç açılmıyorsa nedeni */
  blocker?: string;
  limit: number;
  amount: number;
  /** Vadeye alınabilecek tutar (limit ve sipariş kararlarından sonra) ve şimdi ödenecek kısım */
  financed: number;
  payNow: number;
  /** Orta riskli sipariş varsa sepetin tamamı için en uzun vade */
  maxDays: number;
  terms: VadeTerm[];
  orders: (OrderForVade & { decision: "vade" | "kisa_vade" | "pesin"; reason: string })[];
  /** Limiti açıklayan cümleler */
  limitReasons: { text: string; effect: "artirir" | "azaltir" | "bilgi" }[];
  buyer: BuyerHistory;
  monthlyRate: number;
  note: string;
}

const tl = (kurus: number) => `${Math.round(kurus / 100).toLocaleString("tr-TR")} TL`;
const pct = (x: number) => `%${Math.round(x * 100)}`;
const roundTo = (x: number, step: number) => Math.floor(x / step) * step;

export function buyerLimit(b: BuyerHistory, p: VadePolicy = VADE_POLICY): { limit: number; reasons: VadeOffer["limitReasons"]; blocker?: string } {
  const reasons: VadeOffer["limitReasons"] = [];
  if (!b.verified) return { limit: 0, reasons, blocker: "Firma kimliği doğrulanmadan vadeli alım açılmaz." };
  // Hesap ele geçirilmiş olabilir: SIM'i yeni değişen hatla "sonra öde" siparişi, dolandırıcının en kolay kazancıdır
  if (b.line?.level === "yuksek")
    return {
      limit: 0,
      reasons,
      blocker: `${b.line.text}; hesabınızı korumak için SIM değişikliğinden sonraki ${LINE_HOLD_HOURS} saat vadeli alım kapalı. Bu sipariş peşin ödenebilir.`,
    };
  if (b.unpaidCheckouts >= p.unpaidBlock)
    return { limit: 0, reasons, blocker: `Son 12 ayda ${b.unpaidCheckouts} siparişin ödemesi yapılmadan süresi doldu; vadeli alım için önce peşin alışverişle ödeme geçmişi gerekir.` };

  let limit: number = p.starterLimit;
  reasons.push({ text: `Kimliği doğrulanmış firmaya başlangıç limiti ${tl(p.starterLimit)}.`, effect: "bilgi" });
  if (b.completedOrders > 0) {
    const add = b.completedVolume * p.historyShare;
    limit += add;
    reasons.push({ text: `Son 12 ayda tamamlanan ${b.completedOrders} sipariş (${tl(b.completedVolume)}) limiti ${tl(add)} artırıyor.`, effect: "artirir" });
  } else {
    reasons.push({ text: "Platformda tamamlanmış siparişiniz yok; limit sipariş tamamladıkça artar.", effect: "bilgi" });
  }
  if (b.disputes > 0) {
    const f = Math.max(0.25, 1 - p.disputePenalty * b.disputes);
    limit *= f;
    reasons.push({ text: `${b.disputes} itiraz açılmış; limit ${pct(1 - f)} düşük tutuldu.`, effect: "azaltir" });
  }
  if (b.unpaidCheckouts > 0) {
    const f = Math.max(0.25, 1 - p.unpaidPenalty * b.unpaidCheckouts);
    limit *= f;
    reasons.push({ text: `${b.unpaidCheckouts} siparişin ödemesi yapılmadan süresi dolmuş; limit ${pct(1 - f)} düşük tutuldu.`, effect: "azaltir" });
  }
  if (b.line?.level === "dikkat") {
    limit *= LINE_WATCH_FACTOR;
    reasons.push({ text: `${b.line.text}; limit geçici olarak yarıya indirildi.`, effect: "azaltir" });
  }
  limit = Math.min(p.maxLimit, roundTo(limit, 1000_00));
  return { limit, reasons };
}

/** Sepetteki her satıcı siparişi için vade kararı: yüksek riskli peşin, orta riskli en fazla 30 gün */
export function orderDecision(o: OrderForVade): { decision: "vade" | "kisa_vade" | "pesin"; reason: string } {
  const why = `sorun çıkma olasılığı ${pct(o.risk.probability)}, platform ortalaması ${pct(o.risk.baseRate)}`;
  if (o.risk.level === "yuksek")
    return { decision: "pesin", reason: `Yüksek riskli sipariş (${why}); sorunlu biten siparişte vadeli ödeme anlaşmazlığa döner, bu sipariş peşin ödenir.` };
  if (o.risk.level === "orta") return { decision: "kisa_vade", reason: `Orta riskli sipariş (${why}); en fazla 30 gün vade.` };
  return { decision: "vade", reason: `Düşük riskli sipariş (${why}).` };
}

export function vadeOffer(buyer: BuyerHistory, orders: OrderForVade[], now = new Date(), p: VadePolicy = VADE_POLICY): VadeOffer {
  const amount = orders.reduce((s, o) => s + o.gross, 0);
  const { limit, reasons, blocker } = buyerLimit(buyer, p);
  const decided = orders.map((o) => ({ ...o, ...orderDecision(o) }));
  const vadeable = decided.filter((o) => o.decision !== "pesin").reduce((s, o) => s + o.gross, 0);
  const financed = blocker ? 0 : Math.min(vadeable, limit);
  const maxDays = decided.some((o) => o.decision === "kisa_vade") ? 30 : Math.max(...p.terms.map((t) => t.days));
  const eligible = !blocker && financed > 0;

  const terms: VadeTerm[] = p.terms.map((t) => {
    const due = new Date(now.getTime() + t.days * 86_400_000);
    const fee = Math.round(financed * p.monthlyRate * (t.days / 30));
    const base = { days: t.days, fee, dueTotal: financed + fee, dueDate: due.toISOString().slice(0, 10) };
    if (!eligible) return { ...base, available: false, reason: blocker ?? "Vadeye alınabilecek sipariş yok." };
    if (t.days > maxDays) return { ...base, available: false, reason: "Sepette orta riskli sipariş var; en fazla 30 gün." };
    if (buyer.completedOrders < t.minCompleted) return { ...base, available: false, reason: `${t.minCompleted} tamamlanmış sipariş gerekir (sizde ${buyer.completedOrders}).` };
    if (buyer.disputes > t.maxDisputes) return { ...base, available: false, reason: `En fazla ${t.maxDisputes} itiraz geçmişiyle açılır.` };
    return { ...base, available: true };
  });

  if (!blocker && vadeable > limit) reasons.push({ text: `Vadeye uygun tutar (${tl(vadeable)}) limitinizi aşıyor; ${tl(vadeable - limit)} peşin ödenir.`, effect: "bilgi" });

  return {
    eligible,
    blocker,
    limit,
    amount,
    financed,
    payNow: amount - financed,
    maxDays,
    terms,
    orders: decided,
    limitReasons: reasons,
    buyer,
    monthlyRate: p.monthlyRate,
    note: `Pilot teklif: vadeli ödemeyi bir finansman ortağı karşılar, satıcıya ödeme yine teslim onayınızdan sonra geçer. Vade farkı örnek aylık %${(p.monthlyRate * 100).toLocaleString("tr-TR")} oranla hesaplandı; gerçek oran ve limit ortağın onayıyla kesinleşir. Bu ekrandan henüz vadeli ödeme alınmaz.`,
  };
}
