/**
 * Sipariş risk skoru: özellikler.
 *
 * Soru: "Bu sipariş sorunlu biter mi?" Sorunlu = iade/itiraz açıldı ya da söz verilen günden geç teslim edildi.
 *
 * Kural: her özellik SİPARİŞ ANINDA bilinen bilgiyle hesaplanır.
 *  - Sohbetten yalnızca sipariş verilene kadarki mesajlar kullanılır (sonraki "kargo nerede", "iade açtım" gibi mesajlar sonucu ele verir).
 *  - Satıcı geçmişinden yalnızca o ana kadar SONUCU BELLİ olmuş siparişler sayılır (teslim + 2 gün geçmiş olanlar).
 *  - Platform ortalamaları da o ana kadarki kayıtlardan çıkar.
 * Gerçek platformda sipariş anı siparişin kendi zaman damgasıdır; sentetik sohbette bunu alıcının "sipariş veriyorum" mesajından buluyoruz.
 */
import { fold } from "../catalog/search-engine";
import { signals, type ConvRow } from "../karne/score";

export interface RiskRow extends ConvRow {
  id?: string;
  startedAt: Date;
}

/** Sipariş anını belirleyen alıcı mesajı (sentetik veride); ilk eşleşme alınır, sonraki "tekrar sipariş veriyorum" sayılmaz */
const ORDER_MSG = /siparisi sistemden geciyorum|siparis veriyorum|odemeyi yaptim|havaleyle oduyorum|siparis olusturdum/;
/** Sipariş sonrası olayları anlatan mesajlar: sipariş öncesi dilimde ASLA görünmemeli (sızıntı testi bunu kontrol eder) */
export const POST_ORDER = /gun oldu|hala gelmedi|kargo nerede|iade actim|itiraz aciyorum|acilis videosunu yukledim|mallar geldi|teslim aldik|geldi abi|kolileri saydik/;
/** Alıcı ölçü sordu, satıcı teyit vermeden geçiştirdi */
const DEFLECT = /standart olcu|herkes bunu aliyor|sorun olmaz|aynisi, merak etme/;
const URGENT = /acil|bu hafta yetis|gecikme olmasin|en gec \d+ gune/;

const DAY = 86_400_000;
const MIN = 60_000;

/** Sohbetin sipariş anına kadarki kısmı. Sipariş yoksa sohbetin tamamı. */
export function preOrder(c: Pick<ConvRow, "messages" | "facts">) {
  if (!c.facts.ordered) return c.messages;
  return preOrderOf(c.messages);
}
const preCache = new WeakMap<object, ConvRow["messages"]>();
function preOrderOf(messages: ConvRow["messages"]) {
  const hit = preCache.get(messages);
  if (hit) return hit;
  const out = cutAtOrder(messages);
  preCache.set(messages, out);
  return out;
}
function cutAtOrder(messages: ConvRow["messages"]) {
  const i = messages.findIndex((m) => m.from === "buyer" && ORDER_MSG.test(fold(m.text)));
  if (i >= 0) return messages.slice(0, i + 1);
  const j = messages.findIndex((m) => POST_ORDER.test(fold(m.text)));
  return j >= 0 ? messages.slice(0, j) : messages;
}

/** Geçmiş sohbetlerin sipariş öncesi sinyalleri (her satır için bir kez hesaplanır) */
const sigCache = new WeakMap<object, ReturnType<typeof signals>>();
function preSignals(h: RiskRow) {
  let s = sigCache.get(h);
  if (!s) sigCache.set(h, (s = signals({ ...h, messages: preOrder(h) })));
  return s;
}

/** Sipariş anı (ms) */
export const orderTime = (c: RiskRow) => {
  const pre = preOrder(c);
  return c.startedAt.getTime() + (pre[pre.length - 1]?.at ?? 0) * MIN;
};
/** Bu sohbetin sipariş öncesi bilgisi ne zaman bilinir */
const chatKnownAt = (c: RiskRow) => orderTime(c);
/** Siparişin sonucu (gecikme / iade) ne zaman bilinir: teslim + 2 gün */
const outcomeKnownAt = (c: RiskRow) => (c.facts.ordered && c.facts.deliveredDays != null ? c.startedAt.getTime() + (c.facts.deliveredDays + 2) * DAY : Infinity);

export const isLate = (c: Pick<ConvRow, "facts">) => c.facts.deliveredDays != null && c.facts.promisedDays != null && c.facts.deliveredDays > c.facts.promisedDays;
export const isProblem = (c: Pick<ConvRow, "facts">) => c.facts.ordered && (c.facts.returned || (c.facts.deliveredDays != null && c.facts.promisedDays != null && c.facts.deliveredDays > c.facts.promisedDays));

export const FEATURES = [
  "saticiIade",
  "saticiGecikme",
  "saticiDisari",
  "saticiDeneyim",
  "sohbetDisari",
  "olcuTeyit",
  "olcuSavusturma",
  "kapasiteZorlama",
  "termin",
  "fiyatOrani",
  "pazarlikIndirim",
  "alternatif",
  "acil",
  "ilkYanit",
] as const;
export type Feature = (typeof FEATURES)[number];
export type FeatureVector = Record<Feature, number>;

/** Sohbetten gelen özellikler; "yalnızca satıcı geçmişi" karşılaştırmasında bunlar çıkarılır */
export const CHAT_FEATURES: readonly Feature[] = ["sohbetDisari", "olcuTeyit", "olcuSavusturma", "pazarlikIndirim", "alternatif", "acil", "ilkYanit"];

/**
 * Model iki ayrı olayı tahmin eder, çünkü nedenleri farklı:
 *  - iade/itiraz: satıcının iade geçmişi, ölçünün yazılı teyit edilip edilmediği, platform dışına çekme
 *  - gecikme: satıcının termin geçmişi, söz verilen süre, adetin satıcının kanıtlı kapasitesine oranı
 *    (sohbetteki acil/parti bölme/yanıt süresi sinyalleri de denendi; sentetik veride gecikmeyi açıklamadılar, gürültü eklediler)
 * Sorunlu sipariş olasılığı = 1 − (1 − P(iade)) × (1 − P(gecikme)).
 */
export const HEADS = {
  iade: ["saticiIade", "saticiDisari", "saticiDeneyim", "sohbetDisari", "olcuTeyit", "olcuSavusturma", "kapasiteZorlama", "fiyatOrani", "pazarlikIndirim"],
  gecikme: ["saticiGecikme", "saticiDeneyim", "termin", "kapasiteZorlama"],
} as const satisfies Record<string, readonly Feature[]>;
export type Head = keyof typeof HEADS;
export const HEAD_LABEL: Record<Head, string> = { iade: "İade/itiraz", gecikme: "Gecikme" };

export const FEATURE_LABEL: Record<Feature, string> = {
  saticiIade: "Satıcının geçmiş iade/itiraz oranı",
  saticiGecikme: "Satıcının geçmiş gecikme oranı",
  saticiDisari: "Satıcının alıcıyı platform dışına çekme oranı",
  saticiDeneyim: "Satıcının sonucu belli sipariş sayısı",
  sohbetDisari: "Bu sohbette WhatsApp/elden ödeme teklifi",
  olcuTeyit: "Bu sohbette ölçü/teknik detay yazılı teyit edildi",
  olcuSavusturma: "Ölçü soruldu, satıcı teyit vermeden geçiştirdi",
  kapasiteZorlama: "Adet, satıcının bu ailede teslim ettiği en büyük siparişe göre",
  termin: "Söz verilen teslim süresi",
  fiyatOrani: "Birim fiyat, aynı ürünün platform ortalamasına göre",
  pazarlikIndirim: "Pazarlıkta indirim alındı",
  alternatif: "Parti bölme / muadil ile anlaşıldı",
  acil: "Alıcı işin acil olduğunu yazdı",
  ilkYanit: "Satıcının bu sohbetteki ilk yanıt süresi",
};

export interface FeatureContext {
  vector: FeatureVector;
  /** Açıklama metinleri için ham değerler */
  raw: { sellerOrders: number; sellerProblems: number; sellerReturns: number; sellerLate: number; maxDelivered: number; quantity: number; promisedDays: number | null; priceRatio: number; firstResponseMin: number | null; platformProblemRate: number };
}

const PRIOR = 6;
const beta = (k: number, n: number, prior: number) => (k + PRIOR * prior) / (n + PRIOR);

/**
 * Tek bir sipariş için özellikler. `history` platformdaki tüm sohbetlerdir; içinden yalnızca `at` anında bilinenler kullanılır.
 * `target` henüz platformda olmayan (puanlanmak istenen) bir sipariş de olabilir.
 */
export function featuresAt(target: Omit<RiskRow, "startedAt"> & { startedAt?: Date }, history: RiskRow[], at: number): FeatureContext {
  const knownChat = history.filter((h) => h !== target && chatKnownAt(h) <= at);
  const knownOutcome = history.filter((h) => h !== target && outcomeKnownAt(h) <= at);

  // Platform geneli öncüller (o ana kadar)
  const platOrders = knownOutcome;
  const rate = (k: number, n: number, fallback: number) => (n ? k / n : fallback);
  const pProblem = rate(platOrders.filter(isProblem).length, platOrders.length, 0.2);
  const pReturn = rate(platOrders.filter((h) => h.facts.returned).length, platOrders.length, 0.07);
  const pLate = rate(platOrders.filter(isLate).length, platOrders.length, 0.15);
  const platReplied = knownChat.map(preSignals).filter((s) => s.replied);
  const pOff = rate(platReplied.filter((s) => s.offPlatform).length, platReplied.length, 0.05);

  // Satıcı geçmişi
  const sOrders = knownOutcome.filter((h) => h.sellerOrgId === target.sellerOrgId);
  const sChats = knownChat.filter((h) => h.sellerOrgId === target.sellerOrgId).map(preSignals);
  const sReplied = sChats.filter((s) => s.replied);
  const problems = sOrders.filter(isProblem).length;
  const returns = sOrders.filter((h) => h.facts.returned).length;
  const late = sOrders.filter(isLate).length;
  const maxDelivered = Math.max(0, ...sOrders.filter((h) => h.family === target.family && !h.facts.returned).map((h) => h.quantity));

  // Fiyat: aynı ürün başlığının o ana kadarki ortalaması
  const same = knownChat.filter((h) => h.productTitle === target.productTitle);
  const avgPrice = same.length ? same.reduce((s, h) => s + h.unitPrice, 0) / same.length : target.unitPrice;
  const priceRatio = target.unitPrice / (avgPrice || target.unitPrice || 1);

  // Bu sohbet (sipariş öncesi)
  const pre = preOrder(target);
  const s = signals({ ...target, messages: pre });
  const buyerText = pre.filter((m) => m.from === "buyer").map((m) => fold(m.text));
  const sellerText = pre.filter((m) => m.from === "seller").map((m) => fold(m.text));

  const vector: FeatureVector = {
    saticiIade: beta(returns, sOrders.length, pReturn),
    saticiGecikme: beta(late, sOrders.length, pLate),
    saticiDisari: beta(sReplied.filter((x) => x.offPlatform).length, sReplied.length, pOff),
    saticiDeneyim: Math.log1p(sOrders.length),
    sohbetDisari: s.offPlatform ? 1 : 0,
    olcuTeyit: s.specCare ? 1 : 0,
    olcuSavusturma: sellerText.some((t) => DEFLECT.test(t)) ? 1 : 0,
    kapasiteZorlama: Math.max(-3, Math.min(3, Math.log10((target.quantity + 1) / (maxDelivered + 1)))),
    termin: Math.log(Math.max(1, target.facts.promisedDays ?? 7)),
    fiyatOrani: Math.max(-0.5, Math.min(0.5, priceRatio - 1)),
    pazarlikIndirim: s.discount ? 1 : 0,
    alternatif: s.alternative ? 1 : 0,
    acil: buyerText.some((t) => URGENT.test(t)) ? 1 : 0,
    ilkYanit: Math.log1p(s.firstResponseMin ?? 600),
  };
  return {
    vector,
    raw: {
      sellerOrders: sOrders.length,
      sellerProblems: problems,
      sellerReturns: returns,
      sellerLate: late,
      maxDelivered,
      quantity: target.quantity,
      promisedDays: target.facts.promisedDays,
      priceRatio,
      firstResponseMin: s.firstResponseMin,
      platformProblemRate: pProblem,
    },
  };
}

/**
 * `at` anında platformun bildiği haliyle sohbetler: başlamamış/sürmekte olanlar çıkarılır, sonucu henüz belli olmayan
 * siparişlerin teslim ve iade bilgisi silinir. Karşılaştırmada karne de bu görünümle kurulur, böylece iki yöntem aynı bilgiyi görür.
 */
export function knownAt(rows: RiskRow[], at: number): RiskRow[] {
  return rows
    .filter((r) => chatKnownAt(r) <= at)
    .map((r) => (outcomeKnownAt(r) <= at ? r : { ...r, messages: preOrder(r), facts: { ...r.facts, deliveredDays: null, returned: false } }));
}

/** Platformdaki her sipariş için: sipariş anındaki özellikler + gerçekleşen sonuç */
export function orderExamples(rows: RiskRow[]) {
  return rows
    .filter((r) => r.facts.ordered && r.facts.deliveredDays != null)
    .map((r) => {
      const at = orderTime(r);
      return { row: r, at, ctx: featuresAt(r, rows, at), y: { problem: isProblem(r), iade: r.facts.returned, gecikme: isLate(r) } };
    })
    .sort((a, b) => a.at - b.at);
}
