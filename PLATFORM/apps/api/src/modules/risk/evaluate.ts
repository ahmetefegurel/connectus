/**
 * Risk modelinin doğrulaması: zaman bölmeli (geçmişle eğit, geleceği tahmin et).
 *
 * Siparişler sipariş anına göre sıralanır; eski %70 ile model eğitilir, yeni %30'un sonucu tahmin edilir.
 * Her siparişin özellikleri yalnızca kendi sipariş anında bilinenle hesaplandığı için test siparişleri de sızıntısızdır.
 *
 * Karşılaştırılanlar (üç hedef için ayrı ayrı: sorunlu sipariş, iade/itiraz, gecikme):
 *  - Ortalama: herkese eğitim dönemindeki oranı söylemek.
 *  - Karne: mevcut satıcı karnesinden (sorunsuz teslim, termine uyum) türetilen olasılık. Karne her test siparişi için
 *    o sipariş anında bilinen kayıtlarla yeniden kurulur; yani model ile aynı bilgiyi görür.
 *  - Model, yalnızca satıcı geçmişi: sohbet sinyalleri çıkarılmış model.
 *  - Model: satıcı geçmişi + sipariş öncesi sohbet.
 * Ölçüler: AUC (0,5 = yazı tura), Brier (düşük iyi), beceri (1 − Brier / Brier ortalama),
 * en riskli %20'nin yakaladığı olay payı (rastgele sıralama %20 yakalar).
 */
import { buildCards } from "../karne/score";
import { auc } from "../karne/validate";
import { CHAT_FEATURES, HEADS, knownAt, orderExamples, type Feature, type Head, type RiskRow } from "./features";
import { levelOf, predictHeads, train, type RiskModel } from "./model";

type Target = "problem" | Head;
export const TARGET_LABEL: Record<Target, string> = { problem: "Sorunlu sipariş (iade ya da gecikme)", iade: "İade/itiraz açılır mı", gecikme: "Teslim gecikir mi" };

export interface MethodResult {
  method: string;
  auc: number;
  brier: number;
  skill: number;
  top20Capture: number;
}
export interface TargetEval {
  target: Target;
  label: string;
  events: number;
  eventRate: number;
  methods: MethodResult[];
}
export interface RiskValidation {
  trainOrders: number;
  testOrders: number;
  split: string;
  targets: TargetEval[];
  /** "Yüksek" bandına düşen test siparişlerinin kaçı gerçekten sorunlu bitti (karşılaştırma: tüm test siparişlerinde oran) */
  highBand: { orders: number; problemRate: number; overallRate: number };
  note: string;
}

const r3 = (x: number) => Math.round(x * 1000) / 1000;
const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / Math.max(1, xs.length);

/** En yüksek skorlu %k'nin yakaladığı olay payı; sınırdaki eşit skorlar orantılı sayılır (sabit tahmin tam %k yakalar) */
export function topCapture(p: number[], y: boolean[], k = 0.2) {
  const total = y.filter(Boolean).length;
  if (!total) return 0;
  const want = p.length * k;
  const groups = new Map<number, { n: number; pos: number }>();
  p.forEach((q, i) => {
    const g = groups.get(q) ?? { n: 0, pos: 0 };
    g.n++;
    if (y[i]) g.pos++;
    groups.set(q, g);
  });
  let taken = 0;
  let caught = 0;
  for (const [, g] of [...groups].sort((a, b) => b[0] - a[0])) {
    if (taken >= want) break;
    const share = Math.min(1, (want - taken) / g.n);
    taken += g.n * share;
    caught += g.pos * share;
  }
  return caught / total;
}

function score(method: string, p: number[], y: boolean[], baseRate: number): MethodResult {
  const yy = y.map((b) => (b ? 1 : 0));
  const brier = mean(p.map((q, i) => (q - yy[i]!) ** 2));
  const brierBase = mean(yy.map((v) => (baseRate - v) ** 2));
  return { method, auc: r3(auc(p, y)), brier: Math.round(brier * 10000) / 10000, skill: r3(brierBase ? 1 - brier / brierBase : 0), top20Capture: r3(topCapture(p, y)) };
}

const withoutChat = Object.fromEntries(Object.entries(HEADS).map(([h, fs]) => [h, (fs as readonly Feature[]).filter((f) => !CHAT_FEATURES.includes(f))])) as Record<Head, Feature[]>;

export function evaluateRisk(rows: RiskRow[], trainShare = 0.7): RiskValidation & { model: RiskModel } {
  const ex = orderExamples(rows);
  const cut = Math.round(ex.length * trainShare);
  const tr = ex.slice(0, cut);
  const te = ex.slice(cut);

  const full = train(tr.map((e) => e.ctx.vector), tr.map((e) => e.y));
  const sellerOnly = train(tr.map((e) => e.ctx.vector), tr.map((e) => e.y), { heads: withoutChat });

  const karne = te.map((e) => {
    const c = buildCards(knownAt(rows, e.at)).get(e.row.sellerOrgId);
    const iade = c ? 1 - c.metrics.sorunsuz.value : full.heads.iade.baseRate;
    const gecikme = c ? 1 - c.metrics.termin.value : full.heads.gecikme.baseRate;
    return { iade, gecikme, problem: 1 - (1 - iade) * (1 - gecikme) };
  });
  const pFull = te.map((e) => predictHeads(full, e.ctx.vector));
  const pSeller = te.map((e) => predictHeads(sellerOnly, e.ctx.vector));

  const targets = (["problem", "iade", "gecikme"] as const).map((t) => {
    const y = te.map((e) => e.y[t]);
    const base = t === "problem" ? full.baseRate : full.heads[t].baseRate;
    return {
      target: t,
      label: TARGET_LABEL[t],
      events: y.filter(Boolean).length,
      eventRate: r3(mean(y.map((b) => (b ? 1 : 0)))),
      methods: [
        score("Ortalama", te.map(() => base), y, base),
        score("Karne", karne.map((k) => k[t]), y, base),
        score("Model: yalnızca satıcı geçmişi", pSeller.map((p) => p[t]), y, base),
        score("Model: satıcı geçmişi + sohbet", pFull.map((p) => p[t]), y, base),
      ],
    };
  });

  const high = te.filter((_, i) => levelOf(pFull[i]!.problem, full.baseRate) === "yuksek");
  return {
    trainOrders: tr.length,
    testOrders: te.length,
    split: "Sipariş anına göre eski %70 → yeni %30",
    targets,
    highBand: { orders: high.length, problemRate: r3(mean(high.map((e) => (e.y.problem ? 1 : 0)))), overallRate: r3(mean(te.map((e) => (e.y.problem ? 1 : 0)))) },
    note: "Veri sentetiktir: 18 kurgusal satıcı, davranışları zamanla değişmiyor ve iade olasılığı üretici tarafından ölçü teyidine bağlanmış. Gerçek pazarda skorlar daha düşük çıkar; model gerçek siparişlerle yeniden eğitilip ölçülmelidir.",
    model: full,
  };
}
