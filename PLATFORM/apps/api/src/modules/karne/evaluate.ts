/**
 * Değerlendirme: "Sohbetlerden çıkarılan puanlarla yönlendirme, bugünkü aramadan daha iyi satıcı buluyor mu?"
 *
 * Gerçek doğru cevap, sohbetleri üreten GİZLİ karakterden (synthetic/sellers.ts → traits) hesaplanır; motor bu
 * karakteri hiç görmez. Her test isteği için aynı ağırlıklar gerçek karaktere uygulanır → "gerçekte en uygun satıcı".
 * Sonra üç sıralama karşılaştırılır: eşleştirme motoru, bugünkü anahtar kelime araması, rastgele seçim.
 *
 *  - İsabet@1: ilk önerilen satıcı gerçekten en uygunu mu
 *  - İsabet@3: gerçekten en uygun satıcı ilk 3'te mi
 *  - NDCG@3: ilk 3'ün gerçek uygunluğa göre sıralama kalitesi (1 = kusursuz)
 *  - Kötü yönlendirme: ilk önerilen satıcı gerçekte alt üçte birde mi
 */
import { MH_SELLERS, type Traits } from "../../synthetic/sellers";
import type { DbOrTx } from "../../lib/core";
import { capacityFit, rankSellers, scoreOf } from "./engine";
import { parseIntentRules, type MatchIntent } from "./intent";
import { METRICS, type Metric, type PlatformStats, type SellerCard } from "./score";
import { candidates, loadCatalog, loadKnowledge, type Catalog } from "./service";
import { FAMILIES, FAMILY_LABEL, type Family } from "./vocab";

const PROFILES: [string, string][] = [
  ["dengeli", ""],
  ["sorunsuz", "başım ağrımasın, sorunsuz olsun"],
  ["fiyat", "en uygun fiyat lazım, bütçe sıkı"],
  ["acil", "acil lazım bu hafta"],
  ["sorunsuz+pazarlık", "A kalite olsun başım ağrımasın satıcıyla anlaşabileyim"],
  ["çözüm", "stok yoksa muadil ya da parça parça olur, çözüm üretsin"],
  ["çeşit", "teker menteşe kulp her şeyi tek yerden alacağım, çeşit önemli"],
];
const QUANTITIES = [500, 10000];

/** Gizli karakterden "gerçek" metrikler (motorun karnesiyle aynı ölçekte) */
function trueMetrics(t: Traits, families: number, maxCap: number): Record<Metric, number> {
  return {
    kapanis: (1 - t.ghost) * Math.max(0, Math.min(1, 0.45 - (t.priceLevel - 1) * 1.6 + 0.1 * t.flex)),
    sorunsuz: Math.max(0, 1 - t.returnRate * 4),
    termin: t.onTime,
    hiz: (1 - t.ghost) * (0.35 + 0.65 * Math.exp(-t.respMin / 300)),
    esneklik: t.flex,
    yaraticilik: t.creativity,
    cesitlilik: Math.min(1, families / 6),
    buyukSiparis: Math.log10(1 + t.capacity) / Math.log10(1 + maxCap),
    guven: 1 - t.offPlatform * 2,
    fiyat: Math.max(0, Math.min(1, 0.5 - (t.priceLevel - 1) * 3)),
  };
}

function trueUtility(intent: MatchIntent, t: Traits, families: number, maxCap: number) {
  const tm = trueMetrics(t, families, maxCap);
  const q = intent.quantity ?? 0;
  const fit = !q || q <= t.capacity ? 1 : q <= t.capacity * 2.5 && t.creativity >= 0.6 ? 0.85 : 0.6;
  const card = { metrics: Object.fromEntries(METRICS.map((m) => [m, { value: tm[m], n: 1 }])) } as unknown as SellerCard;
  return scoreOf(intent, card, fit);
}

const dcg = (gains: number[]) => gains.reduce((s, g, i) => s + g / Math.log2(i + 2), 0);

export interface EvalSummary {
  queries: number;
  sellersPerQuery: number;
  router: Score;
  baseline: Score;
  random: Score;
  byProfile: { profile: string; router: number; baseline: number }[];
  examples: { text: string; truth: string[]; router: string[]; baseline: string[] }[];
  note: string;
}
export interface Score {
  hit1: number;
  hit3: number;
  ndcg3: number;
  badPick: number;
}

const evalCache = new WeakMap<object, EvalSummary>();

export interface EvalOptions {
  /** Alıcının GERÇEK tercihleri tahmin ettiğimizden farklıysa (duyarlılık): gerçek uygunlukta kullanılan ağırlıklar */
  truthWeights?: (w: Record<Metric, number>) => Record<Metric, number>;
  /** Motorun kullandığı ağırlıklar farklı seçilseydi (duyarlılık) */
  routerWeights?: (w: Record<Metric, number>) => Record<Metric, number>;
}

/** Arama adımı ağırlıktan bağımsız: duyarlılık analizinin onlarca turu için istek başına bir kez hesaplanır */
const queryCache = new WeakMap<Catalog, Map<string, { intent: MatchIntent } & ReturnType<typeof candidates>>>();
function queryOf(cat: Catalog, text: string) {
  let m = queryCache.get(cat);
  if (!m) queryCache.set(cat, (m = new Map()));
  let q = m.get(text);
  if (!q) {
    const intent = parseIntentRules(text);
    m.set(text, (q = { intent, ...candidates(cat, intent) }));
  }
  return q;
}

/** Tek bir değerlendirme turu: verilen karnelerle 104 test isteği; ilk sıradaki satıcılar da döner (kararlılık için) */
export function evalCore(cat: Catalog, cards: Map<string, SellerCard>, stats: PlatformStats, opts: EvalOptions = {}) {
  const traitsByName = new Map(MH_SELLERS.map((s) => [s.legalName, s]));
  const nameOf = new Map(cat.offers.map((o) => [o.sellerOrgId, o.sellerName]));
  const maxCap = Math.max(...MH_SELLERS.map((s) => s.traits.capacity));

  const acc = { router: [] as Score[], baseline: [] as Score[], random: [] as Score[] };
  const byProfile = new Map<string, { r: number[]; b: number[] }>();
  const examples: EvalSummary["examples"] = [];
  const top1: string[] = [];
  let sizes = 0;

  for (const fam of FAMILIES as readonly Family[]) {
    for (const [profile, phrase] of PROFILES) {
      for (const qty of QUANTITIES) {
        const text = `${qty.toLocaleString("tr-TR")} adet ${FAMILY_LABEL[fam].toLocaleLowerCase("tr")} istiyorum ${phrase}`.trim();
        const { intent, offers, baseline } = queryOf(cat, text);
        const routerIntent = opts.routerWeights ? { ...intent, weights: opts.routerWeights(intent.weights) } : intent;
        const truthIntent = opts.truthWeights ? { ...intent, weights: opts.truthWeights(intent.weights) } : intent;
        const ranked = rankSellers(routerIntent, offers, cards, stats).map((r) => r.offer.sellerOrgId);
        if (ranked.length < 3) continue;
        // Gerçek uygunluk
        const util = new Map<string, number>();
        for (const id of ranked) {
          const s = traitsByName.get(nameOf.get(id) ?? "");
          if (!s) continue;
          util.set(id, trueUtility(truthIntent, s.traits, new Set(s.products.map((p) => p[0])).size, maxCap));
        }
        const ids = ranked.filter((id) => util.has(id));
        if (ids.length < 3) continue;
        sizes += ids.length;
        top1.push(ids[0]!);
        const truth = [...ids].sort((a, b) => util.get(b)! - util.get(a)!);
        const lo = Math.min(...util.values());
        const hi = Math.max(...util.values());
        const gain = (id: string) => (hi > lo ? (util.get(id)! - lo) / (hi - lo) : 1);
        const ideal = dcg(truth.slice(0, 3).map(gain));
        const bottom = new Set(truth.slice(Math.ceil((truth.length * 2) / 3)));
        const scoreList = (order: string[]): Score => ({
          hit1: order[0] === truth[0] ? 1 : 0,
          hit3: order.slice(0, 3).includes(truth[0]!) ? 1 : 0,
          ndcg3: ideal ? dcg(order.slice(0, 3).map(gain)) / ideal : 1,
          badPick: bottom.has(order[0]!) ? 1 : 0,
        });
        const base = [...baseline.filter((id) => util.has(id)), ...ids.filter((id) => !baseline.includes(id))];
        const r = scoreList(ids);
        const b = scoreList(base);
        acc.router.push(r);
        acc.baseline.push(b);
        // Rastgele: beklenen değer (analitik)
        const n = ids.length;
        acc.random.push({
          hit1: 1 / n,
          hit3: Math.min(3, n) / n,
          ndcg3: (ids.reduce((s, id) => s + gain(id), 0) / n) * [0, 1, 2].slice(0, Math.min(3, n)).reduce((s, i) => s + 1 / Math.log2(i + 2), 0) / (ideal || 1),
          badPick: bottom.size / n,
        });
        const p = byProfile.get(profile) ?? { r: [], b: [] };
        p.r.push(r.ndcg3);
        p.b.push(b.ndcg3);
        byProfile.set(profile, p);
        if (examples.length < 6 && qty === 10000 && (profile === "sorunsuz+pazarlık" || profile === "fiyat") && (fam === "teker" || fam === "mentese" || fam === "kulp"))
          examples.push({ text, truth: truth.slice(0, 3).map((id) => nameOf.get(id)!), router: ids.slice(0, 3).map((id) => nameOf.get(id)!), baseline: base.slice(0, 3).map((id) => nameOf.get(id)!) });
      }
    }
  }
  const mean = (xs: Score[]): Score => {
    const k = Math.max(1, xs.length);
    const r = (f: keyof Score) => Math.round((xs.reduce((s, x) => s + x[f], 0) / k) * 1000) / 1000;
    return { hit1: r("hit1"), hit3: r("hit3"), ndcg3: r("ndcg3"), badPick: r("badPick") };
  };
  const avg = (xs: number[]) => Math.round((xs.reduce((a, b) => a + b, 0) / Math.max(1, xs.length)) * 1000) / 1000;
  return {
    queries: acc.router.length,
    sellersPerQuery: Math.round((sizes / Math.max(1, acc.router.length)) * 10) / 10,
    router: mean(acc.router),
    baseline: mean(acc.baseline),
    random: mean(acc.random),
    byProfile: [...byProfile].map(([profile, v]) => ({ profile, router: avg(v.r), baseline: avg(v.b) })),
    examples,
    top1,
  };
}

export async function evaluate(db: DbOrTx): Promise<EvalSummary> {
  const hit = evalCache.get(db);
  if (hit) return hit;
  const cat = await loadCatalog(db);
  const { cards, stats } = await loadKnowledge(db);
  const { top1: _t, ...core } = evalCore(cat, cards, stats);
  const summary: EvalSummary = {
    ...core,
    note: "Gerçek uygunluk, sohbetleri üreten gizli satıcı karakterinden hesaplanır; eşleştirme motoru bu karakteri görmez, yalnızca sohbetleri ve sipariş olgularını görür. Ancak gizli karakteri ve uygunluk formülünü de biz yazdık; bu yüzden bu tablo yöntemin iç tutarlılığını gösterir. Bağımsız kontrol için aşağıdaki zaman bölmeli tahmin testine bakın.",
  };
  evalCache.set(db, summary);
  return summary;
}

export { capacityFit };
