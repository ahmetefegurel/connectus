/**
 * Açıklanabilir sipariş risk modeli: iki L2 düzenlemeli lojistik regresyon (iade/itiraz ve gecikme), bağımlılık yok, deterministik.
 *
 * Neden lojistik regresyon: her özelliğin katkısı tek bir sayıdır (ağırlık × standartlaştırılmış değer), bu yüzden
 * "bu sipariş neden riskli" sorusu ayrı bir açıklama aracına gerek kalmadan, kesin olarak cevaplanır. Az veride de
 * aşırı öğrenmeye karşı en sağlam seçenektir.
 * Model karar vermez: olasılık ve gerekçe üretir, ne yapılacağını alıcı/operasyon seçer.
 */
import { CHAT_FEATURES, FEATURE_LABEL, HEAD_LABEL, HEADS, type Feature, type FeatureContext, type FeatureVector, type Head } from "./features";

export interface LogReg {
  features: Feature[];
  mean: number[];
  std: number[];
  weights: number[];
  bias: number;
  baseRate: number;
}
export interface RiskModel {
  heads: Record<Head, LogReg>;
  /** Eğitim setindeki sorunlu (iade ya da gecikme) sipariş oranı */
  baseRate: number;
  trainedOn: number;
}

const sigmoid = (z: number) => 1 / (1 + Math.exp(-z));

/** Tam yığınlı gradyan inişi; ceza λ·‖w‖² / 2 (standartlaştırılmış uzayda) */
export function fitLogReg(xs: FeatureVector[], ys: boolean[], features: readonly Feature[], opts: { l2?: number; iterations?: number; lr?: number } = {}): LogReg {
  const n = xs.length;
  const d = features.length;
  const l2 = opts.l2 ?? 0.02;
  const iterations = opts.iterations ?? 2000;
  const lr = opts.lr ?? 0.5;
  const raw = xs.map((x) => features.map((f) => x[f]));
  const mean = features.map((_, j) => raw.reduce((s, r) => s + r[j]!, 0) / Math.max(1, n));
  const std = features.map((_, j) => Math.sqrt(raw.reduce((s, r) => s + (r[j]! - mean[j]!) ** 2, 0) / Math.max(1, n)) || 1);
  const z = raw.map((r) => r.map((v, j) => (v - mean[j]!) / std[j]!));
  const y = ys.map((b) => (b ? 1 : 0));
  const baseRate = y.reduce<number>((a, b) => a + b, 0) / Math.max(1, n);
  const clamp = Math.min(0.99, Math.max(0.01, baseRate));
  const w = new Array<number>(d).fill(0);
  let b = Math.log(clamp / (1 - clamp));
  for (let it = 0; it < iterations; it++) {
    const gw = new Array<number>(d).fill(0);
    let gb = 0;
    for (let i = 0; i < n; i++) {
      let s = b;
      for (let j = 0; j < d; j++) s += w[j]! * z[i]![j]!;
      const e = sigmoid(s) - y[i]!;
      gb += e;
      for (let j = 0; j < d; j++) gw[j]! += e * z[i]![j]!;
    }
    for (let j = 0; j < d; j++) w[j]! -= lr * (gw[j]! / Math.max(1, n) + l2 * w[j]!);
    b -= lr * (gb / Math.max(1, n));
  }
  return { features: [...features], mean, std, weights: w, bias: b, baseRate };
}

const logit = (m: LogReg, x: FeatureVector) => m.features.reduce((s, f, j) => s + m.weights[j]! * ((x[f] - m.mean[j]!) / m.std[j]!), m.bias);

export function train(xs: FeatureVector[], ys: { iade: boolean; gecikme: boolean; problem: boolean }[], opts: { heads?: Record<Head, readonly Feature[]>; l2?: number } = {}): RiskModel {
  const spec = opts.heads ?? HEADS;
  return {
    heads: {
      iade: fitLogReg(xs, ys.map((y) => y.iade), spec.iade, opts),
      gecikme: fitLogReg(xs, ys.map((y) => y.gecikme), spec.gecikme, opts),
    },
    baseRate: ys.filter((y) => y.problem).length / Math.max(1, ys.length),
    trainedOn: xs.length,
  };
}

export function predictHeads(m: RiskModel, x: FeatureVector) {
  const iade = sigmoid(logit(m.heads.iade, x));
  const gecikme = sigmoid(logit(m.heads.gecikme, x));
  return { iade, gecikme, problem: 1 - (1 - iade) * (1 - gecikme) };
}
export const predict = (m: RiskModel, x: FeatureVector) => predictHeads(m, x).problem;

/** Her özelliğin her baştaki katkısı (log-odds): ağırlık × (değer − eğitim ortalaması) / std. Başın sabitiyle toplamı o başın logit'idir. */
export function contributions(m: RiskModel, x: FeatureVector) {
  return (Object.keys(m.heads) as Head[]).flatMap((head) => {
    const h = m.heads[head];
    return h.features.map((f, j) => ({ head, feature: f, value: x[f], contribution: h.weights[j]! * ((x[f] - h.mean[j]!) / h.std[j]!) }));
  });
}

export type RiskLevel = "dusuk" | "orta" | "yuksek";
export const LEVEL_LABEL: Record<RiskLevel, string> = { dusuk: "Düşük", orta: "Orta", yuksek: "Yüksek" };

/** Bantlar platform tabanına göre: tabanın 1,6 katı ve üstü yüksek, 1,2 katı ve üstü orta */
export function levelOf(p: number, baseRate: number): RiskLevel {
  if (p >= baseRate * 1.6) return "yuksek";
  if (p >= baseRate * 1.2) return "orta";
  return "dusuk";
}

const pct = (x: number) => `%${Math.round(x * 100)}`;

/** Bir katkıyı alıcının anlayacağı cümleye çevirir */
function reasonText(f: Feature, ctx: FeatureContext, up: boolean): string {
  const r = ctx.raw;
  const v = ctx.vector;
  switch (f) {
    case "saticiIade":
      return r.sellerOrders ? `Satıcının sonucu belli ${r.sellerOrders} siparişinde ${r.sellerReturns} iade/itiraz var` : "Satıcının sonucu belli siparişi yok, platform ortalaması kullanıldı";
    case "saticiGecikme":
      return r.sellerOrders ? `Satıcı sonucu belli ${r.sellerOrders} siparişin ${r.sellerLate} tanesini söz verdiği günden geç teslim etmiş` : "Satıcının sonucu belli siparişi yok, platform ortalaması kullanıldı";
    case "saticiDisari":
      return up ? "Satıcı geçmiş sohbetlerde alıcıları WhatsApp'a ya da elden ödemeye çekmeye çalışmış" : "Satıcı alıcıları platform dışına çekmiyor";
    case "saticiDeneyim":
      return up ? `Az geçmiş: sonucu belli ${r.sellerOrders} sipariş` : `Sonucu belli ${r.sellerOrders} siparişlik geçmiş`;
    case "sohbetDisari":
      return v.sohbetDisari ? "Bu sohbette satıcı WhatsApp'a ya da elden/faturasız ödemeye çekmeye çalıştı" : "Bu sohbette platform dışı ödeme teklifi yok";
    case "olcuTeyit":
      return v.olcuTeyit ? "Ölçü/teknik detay yazılı teyit edildi" : "Ölçü/teknik detay yazılı teyit edilmedi";
    case "olcuSavusturma":
      return v.olcuSavusturma ? "Ölçü soruldu, satıcı \"standart, sorun olmaz\" diyerek teyit vermedi" : "Ölçü sorusu geçiştirilmedi";
    case "kapasiteZorlama":
      return r.maxDelivered
        ? `${r.quantity.toLocaleString("tr-TR")} adet; satıcının bu ailede teslim ettiği en büyük sipariş ${r.maxDelivered.toLocaleString("tr-TR")}`
        : `${r.quantity.toLocaleString("tr-TR")} adet; satıcının bu ailede teslim ettiği bir sipariş henüz yok`;
    case "termin":
      return r.promisedDays != null ? `Söz verilen teslim süresi ${r.promisedDays} gün` : "Teslim süresi yazılmadı";
    case "fiyatOrani":
      return `Birim fiyat aynı ürünün platform ortalamasının ${pct(r.priceRatio)}'i`;
    case "pazarlikIndirim":
      return v.pazarlikIndirim ? "Pazarlıkta indirim alındı" : "Pazarlıkta indirim alınmadı";
    case "alternatif":
      return v.alternatif ? "Parti bölme ya da muadille anlaşıldı" : "Tek parti, muadilsiz";
    case "acil":
      return v.acil ? "Alıcı işin acil olduğunu yazdı" : "Acil iş değil";
    case "ilkYanit":
      return r.firstResponseMin != null ? `Satıcı bu sohbette ilk yanıtı ${r.firstResponseMin < 60 ? `${Math.max(1, Math.round(r.firstResponseMin))} dakikada` : `${Math.round(r.firstResponseMin / 60)} saatte`} verdi` : "Satıcı yanıt vermedi";
  }
}

/** Riski azaltmak için öneri: en çok risk ekleyen etkenlere göre */
const ACTION: Partial<Record<Feature, string>> = {
  saticiIade: "Numune isteyin ve teslimde açılış videosu çekin; ödemeyi teslim onayına kadar platformda emanette tutun.",
  saticiGecikme: "Termini siparişe yazdırın; acil işte yedek satıcı belirleyin.",
  saticiDisari: "Yazışma ve ödemeyi yalnızca platformda yapın.",
  sohbetDisari: "WhatsApp'a ya da elden ödemeye geçmeyin; iade ve teslim güvencesi yalnızca platform ödemesinde var.",
  olcuTeyit: "Ölçü ve teknik detayı mesajda yazılı teyit ettirin.",
  olcuSavusturma: "Ölçü ve teknik detayı mesajda yazılı teyit ettirin.",
  kapasiteZorlama: "Büyük adette parti parti sevkiyat ve ilk parti için ara kontrol isteyin.",
  saticiDeneyim: "Az geçmişli satıcıyla ilk siparişi küçük tutun.",
  termin: "Uzun terminde ara teslim tarihi isteyin.",
};

export interface RiskFactor {
  head: Head;
  headLabel: string;
  feature: Feature;
  title: string;
  text: string;
  contribution: number;
}
export interface RiskExplanation {
  probability: number;
  iade: number;
  gecikme: number;
  level: RiskLevel;
  levelLabel: string;
  baseRate: number;
  /** Riski artıran ve azaltan en güçlü etkenler (log-odds katkısıyla) */
  up: RiskFactor[];
  down: RiskFactor[];
  actions: string[];
}

/**
 * Gerekçe listesine girmeyen özellikler (olasılığa yine katılırlar; ağırlıkları /risk/model ucunda açık):
 * - saticiDeneyim iade ve gecikme başlarında ters yönde çalışıyor, tek cümleyle anlatınca yanıltıcı oluyor.
 * - Sohbet henüz yoksa sohbet sinyalleri "olmadı" diye gerekçe yazılmaz; yalnızca ölçü teyidi eksikliği söylenir, çünkü alıcının yapabileceği bir şey.
 */
const HIDDEN: readonly Feature[] = ["saticiDeneyim"];

export function explain(m: RiskModel, ctx: FeatureContext, opts: { k?: number; chat?: boolean } = {}): RiskExplanation {
  const k = opts.k ?? 3;
  const chat = opts.chat ?? true;
  const shown = (f: Feature) => !HIDDEN.includes(f) && (chat || f === "olcuTeyit" || !CHAT_FEATURES.includes(f));
  const p = predictHeads(m, ctx.vector);
  // Aynı özellik iki başta da varsa daha güçlü katkı gösterilir
  const best = new Map<Feature, ReturnType<typeof contributions>[number]>();
  for (const c of contributions(m, ctx.vector)) if (shown(c.feature) && Math.abs(c.contribution) > 0.05 && Math.abs(c.contribution) > Math.abs(best.get(c.feature)?.contribution ?? 0)) best.set(c.feature, c);
  const c = [...best.values()];
  const fmt = (x: (typeof c)[number], up: boolean): RiskFactor => ({
    head: x.head,
    headLabel: HEAD_LABEL[x.head],
    feature: x.feature,
    title: FEATURE_LABEL[x.feature],
    text: !chat && x.feature === "olcuTeyit" ? "Ölçü ve teknik detay henüz satıcıya yazılı teyit ettirilmedi" : reasonText(x.feature, ctx, up),
    contribution: Math.round(x.contribution * 1000) / 1000,
  });
  const up = c.filter((x) => x.contribution > 0).sort((a, b) => b.contribution - a.contribution).slice(0, k).map((x) => fmt(x, true));
  const down = c.filter((x) => x.contribution < 0).sort((a, b) => a.contribution - b.contribution).slice(0, k).map((x) => fmt(x, false));
  const level = levelOf(p.problem, m.baseRate);
  const actions = level === "dusuk" ? [] : [...new Set(up.map((u) => ACTION[u.feature]).filter((a): a is string => !!a))];
  const r3 = (x: number) => Math.round(x * 1000) / 1000;
  return { probability: r3(p.problem), iade: r3(p.iade), gecikme: r3(p.gecikme), level, levelLabel: LEVEL_LABEL[level], baseRate: r3(m.baseRate), up, down, actions };
}

/** Modelin ağırlıkları (şeffaflık ucu): hangi özellik hangi riski ne yönde, ne kadar etkiliyor */
export function describe(m: RiskModel) {
  return (Object.keys(m.heads) as Head[]).map((head) => ({
    head,
    headLabel: HEAD_LABEL[head],
    baseRate: Math.round(m.heads[head].baseRate * 1000) / 1000,
    weights: m.heads[head].features
      .map((f, j) => ({ feature: f, title: FEATURE_LABEL[f], weight: Math.round(m.heads[head].weights[j]! * 1000) / 1000, direction: m.heads[head].weights[j]! > 0 ? "artirir" : "azaltir" }))
      .sort((a, b) => Math.abs(b.weight) - Math.abs(a.weight)),
  }));
}
