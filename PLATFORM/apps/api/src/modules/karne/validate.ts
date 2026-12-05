/**
 * Bağımsız doğrulama: karne GİZLİ karakteri hiç kullanmadan, yalnızca gözlenen sonuçlarla sınanır.
 *
 * 1) Zaman bölmeli tahmin testi. Her satıcının sohbetleri tarihe göre sıralanır; eski %70'inden karne kurulur, yeni %30'unun
 *    sonucu tahmin edilir (anlaşma oldu mu, iade açıldı mı, teslim gecikti mi, platform dışına çekti mi). Karşılaştırma tabanı:
 *    herkese aynı platform ortalamasını söylemek. Ölçüler:
 *     - Brier puanı: (tahmin olasılığı − gerçekleşen 0/1)² ortalaması; düşük iyi.
 *     - Beceri: 1 − Brier(karne) / Brier(ortalama); 0'dan büyükse karne ortalamadan iyi tahmin ediyor.
 *     - AUC: rastgele bir "oldu" vakasına rastgele bir "olmadı" vakasından yüksek olasılık verme şansı (0,5 = yazı tura).
 *     - Sıra korelasyonu (Spearman): satıcıların eski karnedeki sırası, yeni dönemde gerçekleşen oranlarla ne kadar aynı.
 *
 * 2) Duyarlılık analizi. Modeldeki elle seçilmiş sayılar değişirse sonuç bozuluyor mu?
 *     - Beta öncülünün gücü 2 / 6 / 12 / 25 denenir (hem tahmin testi hem sıralama için).
 *     - Ağırlıklar her metrik için rastgele ×0,5–×1,5 bozulur (20 deneme, tohumlu):
 *         a) alıcının gerçek tercihleri bizim çıkardığımızdan farklıysa motor yine iyi mi (gerçek uygunluk bozuk ağırlıkla),
 *         b) motorun ağırlıkları farklı seçilseydi ilk önerilen satıcı ne kadar değişirdi (kararlılık).
 */
import { tradeConversations } from "../../db/schema";
import type { DbOrTx } from "../../lib/core";
import { rng } from "../../synthetic/generate";
import { evalCore } from "./evaluate";
import { buildCards, METRICS, platformStats, signals, type ConvRow, type Metric, type SellerCard } from "./score";
import { loadCatalog } from "./service";

type Row = ConvRow & { startedAt: Date };

/** Tahmin edilen dört olay: hangi sohbetlerde ölçülür, karnenin hangi metriğinden olasılık çıkar */
const TARGETS = [
  { key: "anlasma", label: "Anlaşma olur mu", metric: "kapanis", invert: false, applies: (s: ReturnType<typeof signals>) => s.replied, event: (s: ReturnType<typeof signals>) => s.ordered },
  { key: "iade", label: "İade/itiraz açılır mı", metric: "sorunsuz", invert: true, applies: (s: ReturnType<typeof signals>) => s.ordered, event: (s: ReturnType<typeof signals>) => s.returned },
  { key: "gecikme", label: "Teslim gecikir mi", metric: "termin", invert: true, applies: (s: ReturnType<typeof signals>) => s.onTime !== null, event: (s: ReturnType<typeof signals>) => s.onTime === false },
  { key: "disari", label: "Platform dışına çeker mi", metric: "guven", invert: true, applies: (s: ReturnType<typeof signals>) => s.replied, event: (s: ReturnType<typeof signals>) => s.offPlatform },
] as const;

export interface TargetResult {
  key: string;
  label: string;
  cases: number;
  eventRate: number;
  brierKarne: number;
  brierBaseline: number;
  skill: number;
  auc: number;
  spearman: number | null;
  sellersCompared: number;
}
export interface HoldoutResult {
  trainConversations: number;
  testConversations: number;
  split: string;
  targets: TargetResult[];
}
export interface ValidationSummary {
  holdout: HoldoutResult;
  prior: { strength: number; skillAvg: number; skillByTarget: Record<string, number>; hit1: number; ndcg3: number; top1Agreement: number }[];
  perturb: {
    trials: number;
    truthShift: { hit1Min: number; hit1Avg: number; ndcg3Min: number; ndcg3Avg: number; baselineHit1Avg: number; beatsBaseline: number };
    routerShift: { top1AgreementMin: number; top1AgreementAvg: number; hit1Min: number; hit1Avg: number };
  };
  note: string;
}

const r3 = (x: number) => Math.round(x * 1000) / 1000;
const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / Math.max(1, xs.length);

/** Mann–Whitney ile AUC (eşitlikler yarım sayılır) */
export function auc(scores: number[], labels: boolean[]) {
  const idx = scores.map((s, i) => [s, labels[i]!] as const).sort((a, b) => a[0] - b[0]);
  let rankSum = 0;
  let pos = 0;
  for (let i = 0; i < idx.length; ) {
    let j = i;
    while (j < idx.length && idx[j]![0] === idx[i]![0]) j++;
    const avgRank = (i + 1 + j) / 2;
    for (let k = i; k < j; k++) if (idx[k]![1]) (rankSum += avgRank), pos++;
    i = j;
  }
  const neg = idx.length - pos;
  return pos && neg ? (rankSum - (pos * (pos + 1)) / 2) / (pos * neg) : 0.5;
}

export function spearman(a: number[], b: number[]) {
  if (a.length < 3) return null;
  const rank = (xs: number[]) => {
    const order = xs.map((x, i) => [x, i] as const).sort((p, q) => p[0] - q[0]);
    const r = new Array<number>(xs.length);
    for (let i = 0; i < order.length; ) {
      let j = i;
      while (j < order.length && order[j]![0] === order[i]![0]) j++;
      for (let k = i; k < j; k++) r[order[k]![1]] = (i + j - 1) / 2;
      i = j;
    }
    return r;
  };
  const ra = rank(a);
  const rb = rank(b);
  const ma = mean(ra);
  const mb = mean(rb);
  let num = 0;
  let da = 0;
  let db = 0;
  for (let i = 0; i < ra.length; i++) {
    num += (ra[i]! - ma) * (rb[i]! - mb);
    da += (ra[i]! - ma) ** 2;
    db += (rb[i]! - mb) ** 2;
  }
  return da && db ? num / Math.sqrt(da * db) : null;
}

/** Satıcı başına tarih sırasıyla eski %70 eğitim, yeni %30 test */
export function timeSplit<T extends { sellerOrgId: string; startedAt: Date }>(rows: T[], trainShare = 0.7) {
  const by = new Map<string, T[]>();
  for (const r of rows) by.set(r.sellerOrgId, [...(by.get(r.sellerOrgId) ?? []), r]);
  const train: T[] = [];
  const test: T[] = [];
  for (const xs of by.values()) {
    const s = [...xs].sort((a, b) => a.startedAt.getTime() - b.startedAt.getTime());
    const cut = Math.round(s.length * trainShare);
    train.push(...s.slice(0, cut));
    test.push(...s.slice(cut));
  }
  return { train, test };
}

/** Eğitim karnesiyle test döneminin sonuçlarını tahmin et */
export function holdout(rows: Row[], opts: { priorStrength?: number } = {}): HoldoutResult {
  const { train, test } = timeSplit(rows);
  const cards = buildCards(train, opts);
  const trainSig = train.map((r) => signals(r));
  const testSig = test.map((r) => ({ r, s: signals(r) }));

  const targets = TARGETS.map((t) => {
    const base = trainSig.filter(t.applies);
    const baseRate = base.length ? base.filter(t.event).length / base.length : 0.5;
    const prob = (card: SellerCard | undefined) => {
      if (!card) return baseRate;
      const v = card.metrics[t.metric].value;
      return t.invert ? 1 - v : v;
    };
    const cases = testSig.filter((x) => t.applies(x.s));
    const p = cases.map((x) => prob(cards.get(x.r.sellerOrgId)));
    const y = cases.map((x) => t.event(x.s));
    const brier = (ps: number[]) => mean(ps.map((q, i) => (q - (y[i] ? 1 : 0)) ** 2));
    const bK = brier(p);
    const bB = brier(p.map(() => baseRate));
    // Satıcı düzeyinde: eğitim dönemindeki olasılık ↔ test döneminde gerçekleşen oran (en az 5 vaka)
    const per = new Map<string, { p: number; k: number; n: number }>();
    cases.forEach((x, i) => {
      const e = per.get(x.r.sellerOrgId) ?? { p: p[i]!, k: 0, n: 0 };
      e.n++;
      if (y[i]) e.k++;
      per.set(x.r.sellerOrgId, e);
    });
    const enough = [...per.values()].filter((e) => e.n >= 5);
    const rho = spearman(
      enough.map((e) => e.p),
      enough.map((e) => e.k / e.n),
    );
    return {
      key: t.key,
      label: t.label,
      cases: cases.length,
      eventRate: r3(mean(y.map((b) => (b ? 1 : 0)))),
      brierKarne: Math.round(bK * 10000) / 10000,
      brierBaseline: Math.round(bB * 10000) / 10000,
      skill: r3(bB ? 1 - bK / bB : 0),
      auc: r3(auc(p, y)),
      spearman: rho === null ? null : r3(rho),
      sellersCompared: enough.length,
    };
  });
  return { trainConversations: train.length, testConversations: test.length, split: "Satıcı başına eski %70 → yeni %30", targets };
}

export async function loadRowsWithTime(db: DbOrTx): Promise<Row[]> {
  return (await db
    .select({
      sellerOrgId: tradeConversations.sellerOrgId,
      family: tradeConversations.family,
      productTitle: tradeConversations.productTitle,
      quantity: tradeConversations.quantity,
      unitPrice: tradeConversations.unitPrice,
      messages: tradeConversations.messages,
      facts: tradeConversations.facts,
      outcome: tradeConversations.outcome,
      startedAt: tradeConversations.startedAt,
    })
    .from(tradeConversations)) as Row[];
}

const PRIORS = [2, 6, 12, 25];
const TRIALS = 20;
const cache = new WeakMap<object, ValidationSummary>();

export async function validate(db: DbOrTx): Promise<ValidationSummary> {
  const hit = cache.get(db);
  if (hit) return hit;
  const [rows, cat] = await Promise.all([loadRowsWithTime(db), loadCatalog(db)]);
  const holdoutDefault = holdout(rows);

  // Öncül gücü
  const cardsDefault = buildCards(rows);
  const statsDefault = platformStats(rows, cardsDefault);
  const ref = evalCore(cat, cardsDefault, statsDefault);
  const agreement = (a: string[]) => r3(mean(a.map((id, i) => (id === ref.top1[i] ? 1 : 0))));
  const prior = PRIORS.map((strength) => {
    const cards = buildCards(rows, { priorStrength: strength });
    const ev = evalCore(cat, cards, platformStats(rows, cards));
    const h = holdout(rows, { priorStrength: strength });
    return { strength, skillAvg: r3(mean(h.targets.map((t) => t.skill))), skillByTarget: Object.fromEntries(h.targets.map((t) => [t.key, t.skill])), hit1: ev.router.hit1, ndcg3: ev.router.ndcg3, top1Agreement: agreement(ev.top1) };
  });

  // Ağırlık bozma
  const rand = rng(20261205);
  const truth = { hit1: [] as number[], ndcg3: [] as number[], base: [] as number[], beats: 0 };
  const router = { agree: [] as number[], hit1: [] as number[] };
  for (let i = 0; i < TRIALS; i++) {
    const mult = Object.fromEntries(METRICS.map((m) => [m, 0.5 + rand.next()])) as Record<Metric, number>;
    const shift = (w: Record<Metric, number>) => Object.fromEntries(METRICS.map((m) => [m, w[m] * mult[m]])) as Record<Metric, number>;
    const a = evalCore(cat, cardsDefault, statsDefault, { truthWeights: shift });
    truth.hit1.push(a.router.hit1);
    truth.ndcg3.push(a.router.ndcg3);
    truth.base.push(a.baseline.hit1);
    if (a.router.ndcg3 > a.baseline.ndcg3 && a.router.hit1 > a.baseline.hit1) truth.beats++;
    const b = evalCore(cat, cardsDefault, statsDefault, { routerWeights: shift });
    router.agree.push(agreement(b.top1));
    router.hit1.push(b.router.hit1);
  }

  const summary: ValidationSummary = {
    holdout: holdoutDefault,
    prior,
    perturb: {
      trials: TRIALS,
      truthShift: {
        hit1Min: r3(Math.min(...truth.hit1)),
        hit1Avg: r3(mean(truth.hit1)),
        ndcg3Min: r3(Math.min(...truth.ndcg3)),
        ndcg3Avg: r3(mean(truth.ndcg3)),
        baselineHit1Avg: r3(mean(truth.base)),
        beatsBaseline: truth.beats,
      },
      routerShift: { top1AgreementMin: r3(Math.min(...router.agree)), top1AgreementAvg: r3(mean(router.agree)), hit1Min: r3(Math.min(...router.hit1)), hit1Avg: r3(mean(router.hit1)) },
    },
    note: "Tahmin testi gizli satıcı karakterini kullanmaz: yalnızca eski sohbetlerden kurulan karne ile yeni sohbetlerde gerçekleşen sonuçlar karşılaştırılır. Sentetik satıcıların davranışı zamanla değişmediği için gerçek pazarda bu skorlar daha düşük çıkar; gerçek veriyle tekrar ölçülmelidir.",
  };
  cache.set(db, summary);
  return summary;
}
