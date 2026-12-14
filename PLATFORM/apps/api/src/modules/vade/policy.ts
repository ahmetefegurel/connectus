/**
 * Vadeli alım (ticari "şimdi al, sonra öde") teklif kuralları.
 *
 * Akış: vadeli ödemeyi bir finansman ortağı (banka/faktoring) karşılar, satıcıya parası platformun bugünkü akışıyla
 * (teslim onayından sonra) geçer, alıcı finansman ortağına vade sonunda öder. Bu modül yalnızca teklifi hesaplar:
 * alıcıya ne kadar limit ve hangi vadeler açılır, hangi sipariş vadeye alınmaz, nedenleri. Seçilen vadeyle siparişin
 * kurulması, geri ödeme, hatırlatma ve gecikme takibi `plans.ts`'de.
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
  /** Tamamlanan sipariş bu sayının altındaysa "ince dosya": operatör güven sinyali başlangıç limitini büyütebilir */
  operatorThinFileOrders: 3,
  terms: [
    { days: 30, minCompleted: 0, maxDisputes: Number.POSITIVE_INFINITY },
    { days: 60, minCompleted: 3, maxDisputes: 1 },
    { days: 90, minCompleted: 6, maxDisputes: 0 },
  ],
  /** Zamanında ödenen her vade limiti bu oranda artırır (en fazla maxOnTimeBonus), geç ödenen düşürür */
  onTimeBonus: 0.1,
  maxOnTimeBonus: 0.5,
  latePenalty: 0.2,
  /** Geri ödeme ve gecikme (örnek değerler; finansman ortağının sözleşmesiyle kesinleşir) */
  collection: {
    /** Erken ödemede vade farkı gün bazında düşer, ama en az bu kadar günlük fark alınır */
    minFeeDays: 15,
    /** Gecikmede kalan anaparaya günlük gecikme faizi */
    lateDailyRate: 0.0015,
    /** Bu kadar gün gecikmede tahsilat finansman ortağına devredilir */
    collectionAfterDays: 30,
    /** Hatırlatma takvimi: vade gününe göre gün (eksi: önce, artı: gecikme) */
    reminders: [-7, -1, 0, 1, 7, 14],
  },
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
  /** Operatör sinyali: hesaba bağlı telefon hattında yakın zamanda SIM değişikliği ya da arama yönlendirme (bkz. modules/operator) */
  line?: { level: "temiz" | "dikkat" | "yuksek" | "bilinmiyor"; text: string; cause?: "sim" | "yonlendirme" };
  /**
   * Operatör güven profili (açık rızayla; bkz. modules/operator/trust.ts): numara doğrulaması, hat süresi ve türü, hat sahibi.
   * Yalnızca platform geçmişi ince olan alıcının başlangıç limitini büyütür.
   */
  operator?: { level: "guclu" | "orta" | "yok"; factor: number; text: string };
  /** Platformdaki vadeli alım geçmişi (bkz. plans.ts) */
  vade?: VadeHistory;
}

export interface VadeHistory {
  /** Açık vadelerin kalan anaparası: limitten düşer (kuruş) */
  outstanding: number;
  /** Vadesi geçmiş plan sayısı ve kalan anaparası */
  overdue: number;
  overdueAmount: number;
  /** Tahsilata devredilen plan (son 12 ay) */
  collection: number;
  paidOnTime: number;
  paidLate: number;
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
  /** Açık vadeler düşüldükten sonra kullanılabilir limit */
  available: number;
  outstanding: number;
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

export function buyerLimit(
  b: BuyerHistory,
  p: VadePolicy = VADE_POLICY,
): { limit: number; available: number; outstanding: number; reasons: VadeOffer["limitReasons"]; blocker?: string } {
  const outstanding = b.vade?.outstanding ?? 0;
  const r = baseLimit(b, p);
  if (r.blocker) return { ...r, available: 0, outstanding };
  const available = Math.max(0, r.limit - outstanding);
  if (outstanding > 0)
    r.reasons.push({ text: `Açık vadeleriniz ${tl(outstanding)}; kullanılabilir limit ${tl(available)}.`, effect: outstanding >= r.limit ? "azaltir" : "bilgi" });
  return { ...r, available, outstanding };
}

function baseLimit(b: BuyerHistory, p: VadePolicy): { limit: number; reasons: VadeOffer["limitReasons"]; blocker?: string } {
  const reasons: VadeOffer["limitReasons"] = [];
  if (!b.verified) return { limit: 0, reasons, blocker: "Firma kimliği doğrulanmadan vadeli alım açılmaz." };
  // Hesap ele geçirilmiş olabilir: SIM'i yeni değişen hatla "sonra öde" siparişi, dolandırıcının en kolay kazancıdır
  if (b.line?.level === "yuksek")
    return {
      limit: 0,
      reasons,
      blocker:
        b.line.cause === "yonlendirme"
          ? `${b.line.text}; hesabınızı korumak için yönlendirme açıkken vadeli alım kapalı. Telefonunuzdan kapattığınızda hemen açılır; bu sipariş peşin de ödenebilir.`
          : `${b.line.text}; hesabınızı korumak için SIM değişikliğinden sonraki ${LINE_HOLD_HOURS} saat vadeli alım kapalı. Bu sipariş peşin ödenebilir.`,
    };
  if (b.vade?.collection)
    return { limit: 0, reasons, blocker: "Son 12 ayda tahsilata devredilmiş vadeli ödemeniz var; vadeli alım kapalı. Bu sipariş peşin ödenebilir." };
  if (b.vade?.overdue)
    return {
      limit: 0,
      reasons,
      blocker: `Vadesi geçmiş ${tl(b.vade.overdueAmount)} vadeli ödemeniz var; ödendiğinde vadeli alım yeniden açılır. Bu sipariş peşin ödenebilir.`,
    };
  if (b.unpaidCheckouts >= p.unpaidBlock)
    return { limit: 0, reasons, blocker: `Son 12 ayda ${b.unpaidCheckouts} siparişin ödemesi yapılmadan süresi doldu; vadeli alım için önce peşin alışverişle ödeme geçmişi gerekir.` };

  // Kredi geçmişi olmayan firma: operatörün "bu hat yıllardır bu kişide, numara doğrulandı" cevabı başlangıç limitini büyütür.
  // Platform geçmişi oluştukça bu katkı kalkar; limit sipariş ve ödeme geçmişinden gelir.
  const thin = b.completedOrders < p.operatorThinFileOrders;
  const opFactor = b.operator && b.operator.factor > 1 && thin ? b.operator.factor : 1;
  const starter = Math.round(p.starterLimit * opFactor);
  let limit: number = starter;
  reasons.push({ text: `Kimliği doğrulanmış firmaya başlangıç limiti ${tl(p.starterLimit)}.`, effect: "bilgi" });
  if (opFactor > 1)
    reasons.push({ text: `Operatör sinyali (${b.operator!.text}) başlangıç limitini ${tl(starter)} yapıyor.`, effect: "artirir" });
  else if (b.operator && b.operator.factor > 1)
    reasons.push({ text: `Platformda ${b.completedOrders} tamamlanmış siparişiniz var; limit artık sipariş geçmişinize göre, operatör sinyali yalnızca güvenlik için kullanılıyor.`, effect: "bilgi" });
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
  if (b.vade?.paidOnTime) {
    const f = Math.min(p.maxOnTimeBonus, p.onTimeBonus * b.vade.paidOnTime);
    limit *= 1 + f;
    reasons.push({ text: `Zamanında ödenen ${b.vade.paidOnTime} vadeli alım limiti ${pct(f)} artırıyor.`, effect: "artirir" });
  }
  if (b.vade?.paidLate) {
    const f = Math.max(0.25, 1 - p.latePenalty * b.vade.paidLate);
    limit *= f;
    reasons.push({ text: `${b.vade.paidLate} vadeli alım geç ödenmiş; limit ${pct(1 - f)} düşük tutuldu.`, effect: "azaltir" });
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
  const { limit, available, outstanding, reasons, blocker } = buyerLimit(buyer, p);
  const decided = orders.map((o) => ({ ...o, ...orderDecision(o) }));
  const vadeable = decided.filter((o) => o.decision !== "pesin").reduce((s, o) => s + o.gross, 0);
  const financed = blocker ? 0 : Math.min(vadeable, available);
  const maxDays = decided.some((o) => o.decision === "kisa_vade") ? 30 : Math.max(...p.terms.map((t) => t.days));
  const eligible = !blocker && financed > 0;

  const terms: VadeTerm[] = p.terms.map((t) => {
    const due = new Date(now.getTime() + t.days * 86_400_000);
    const fee = Math.round(financed * p.monthlyRate * (t.days / 30));
    const base = { days: t.days, fee, dueTotal: financed + fee, dueDate: due.toISOString().slice(0, 10) };
    if (!eligible)
      return { ...base, available: false, reason: blocker ?? (vadeable > 0 && available === 0 ? "Limitinizin tamamı açık vadelerde." : "Vadeye alınabilecek sipariş yok.") };
    if (t.days > maxDays) return { ...base, available: false, reason: "Sepette orta riskli sipariş var; en fazla 30 gün." };
    if (buyer.completedOrders < t.minCompleted) return { ...base, available: false, reason: `${t.minCompleted} tamamlanmış sipariş gerekir (sizde ${buyer.completedOrders}).` };
    if (buyer.disputes > t.maxDisputes) return { ...base, available: false, reason: `En fazla ${t.maxDisputes} itiraz geçmişiyle açılır.` };
    return { ...base, available: true };
  });

  if (!blocker && available > 0 && vadeable > available)
    reasons.push({ text: `Vadeye uygun tutar (${tl(vadeable)}) kullanılabilir limitinizi aşıyor; ${tl(vadeable - available)} peşin ödenir.`, effect: "bilgi" });

  return {
    eligible,
    blocker,
    limit,
    available,
    outstanding,
    amount,
    financed,
    payNow: amount - financed,
    maxDays,
    terms,
    orders: decided,
    limitReasons: reasons,
    buyer,
    monthlyRate: p.monthlyRate,
    note: `Vadeli ödemeyi finansman ortağı karşılar, satıcıya ödeme yine teslim onayınızdan sonra geçer. Erken öderseniz vade farkı gün bazında düşer (en az ${p.collection.minFeeDays} gün). Vade farkı örnek aylık %${(p.monthlyRate * 100).toLocaleString("tr-TR")} oranla hesaplandı; gerçek oran ve limit ortağın onayıyla kesinleşir.`,
  };
}
