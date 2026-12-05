/**
 * Veri setini OKUMADAN kalite denetimi. 1.600 sohbeti tek tek okumak yerine şu soruları sayılarla cevaplar:
 *  - Dağılım: sonuç oranları araştırmadaki aralıklara düşüyor mu?
 *  - Çeşitlilik: farklı kelime/ikili oranı (distinct-1/2), birebir tekrar eden mesaj oranı, sohbetler arası benzerlik.
 *  - Sızıntı: sonuç etiketi metinden "bariz" okunabiliyor mu? (Ör. tüm iadelerde aynı cümle varsa model ezber yapar.)
 *  - Kapsam: her satıcı, ürün ailesi, alıcı tipi, yazım tarzı yeterince temsil ediliyor mu?
 *  - Okunacak örnek: her sonuç türünden 1 tane, toplam ~10 sohbet (insan gözüyle son kontrol için).
 */
import type { SynthConversation } from "./generate";

export interface QualityReport {
  total: number;
  messages: { total: number; perConversation: number };
  outcomes: Record<string, { count: number; share: number; target: string; ok: boolean }>;
  returnShareOfOrders: { value: number; target: string; ok: boolean };
  reasons: Record<string, number>;
  diversity: { distinct1: number; distinct2: number; duplicateMessageShare: number; nearDuplicateConversationShare: number; openingVariety: number };
  leakage: { bestSingleTokenAccuracy: number; token: string; majorityBaseline: number; ok: boolean };
  coverage: { sellers: number; minPerSeller: number; families: Record<string, number>; buyerTypes: Record<string, number>; styles: Record<string, number> };
  samples: { id: string; outcome: string; reason: string }[];
}

const tokens = (s: string) => s.toLocaleLowerCase("tr").match(/[\p{L}\d]+/gu) ?? [];
const share = (a: number, b: number) => (b ? Math.round((a / b) * 1000) / 1000 : 0);

export function qualityReport(data: SynthConversation[]): QualityReport {
  const n = data.length;
  const count = (f: (c: SynthConversation) => string) => data.reduce<Record<string, number>>((m, c) => ((m[f(c)] = (m[f(c)] ?? 0) + 1), m), {});
  const outcomes = count((c) => c.outcome);
  const targets: Record<string, [number, number, string]> = {
    NO_DEAL: [0.55, 0.75, "%55–75 (B2B sorgu→sipariş dönüşümü düşük; çoğu teklif sonuçsuz)"],
    COMPLETED: [0.22, 0.42, "%22–42"],
    RETURNED: [0.01, 0.06, "%1–6 (siparişlerin %3–10'u)"],
  };
  const ordered = data.filter((c) => c.facts.ordered).length;
  const ret = outcomes.RETURNED ?? 0;

  // Çeşitlilik
  const all = data.flatMap((c) => c.messages.map((m) => m.text));
  const toks = all.flatMap(tokens);
  const bigrams: string[] = [];
  for (const m of all) {
    const t = tokens(m);
    for (let i = 1; i < t.length; i++) bigrams.push(`${t[i - 1]} ${t[i]}`);
  }
  const msgCount = all.reduce<Map<string, number>>((m, t) => m.set(t, (m.get(t) ?? 0) + 1), new Map());
  const dupMsgs = [...msgCount.values()].filter((v) => v > 1).reduce((s, v) => s + v, 0);
  // Sohbet düzeyi yakın kopya: ilk iki mesajın kelime kümesi Jaccard ≥ 0.9 (örneklemle, O(n²)'den kaçınmak için kova)
  const sig = data.map((c) => new Set(tokens(c.messages.slice(0, 3).map((m) => m.text).join(" "))));
  let near = 0;
  const buckets = new Map<string, number[]>();
  data.forEach((c, i) => buckets.set(c.sellerKey + c.productTitle, [...(buckets.get(c.sellerKey + c.productTitle) ?? []), i]));
  for (const ids of buckets.values())
    for (let a = 0; a < ids.length; a++)
      for (let b = a + 1; b < ids.length; b++) {
        const A = sig[ids[a]!]!;
        const Bs = sig[ids[b]!]!;
        const inter = [...A].filter((x) => Bs.has(x)).length;
        if (inter / (A.size + Bs.size - inter) >= 0.9) {
          near++;
          break;
        }
      }
  const openings = new Set(data.map((c) => c.messages[0]?.text ?? ""));

  // Sızıntı: tek bir kelimenin varlığı sonucu ne kadar iyi tahmin ediyor? (çoğunluk tahmininin çok üstündeyse şüpheli)
  // Sipariş SONRASI mesajlar (teslim/iade) doğal olarak sonucu söyler; bu yüzden yalnızca dönüm noktasına KADAR olan kısım ölçülür.
  const pre = data.map((c) => new Set(tokens(c.messages.slice(0, c.turningPoint).map((m) => m.text).join(" "))));
  const vocab = new Map<string, number>();
  pre.forEach((s) => s.forEach((t) => vocab.set(t, (vocab.get(t) ?? 0) + 1)));
  const majority = Math.max(...Object.values(outcomes)) / n;
  let best = { acc: 0, tok: "" };
  for (const [tok, df] of vocab) {
    if (df < 20) continue;
    // kelime varsa → bu kelimeyle en sık görülen sonuç; yoksa → genel çoğunluk
    const withTok: Record<string, number> = {};
    const without: Record<string, number> = {};
    data.forEach((c, i) => {
      const box = pre[i]!.has(tok) ? withTok : without;
      box[c.outcome] = (box[c.outcome] ?? 0) + 1;
    });
    const acc = (Math.max(0, ...Object.values(withTok)) + Math.max(0, ...Object.values(without))) / n;
    if (acc > best.acc) best = { acc, tok };
  }

  const perSeller = count((c) => c.sellerKey);
  const samples: QualityReport["samples"] = [];
  for (const reason of Object.keys(count((c) => c.reason))) {
    const c = data.find((x) => x.reason === reason);
    if (c && samples.length < 12) samples.push({ id: c.id, outcome: c.outcome, reason });
  }

  return {
    total: n,
    messages: { total: all.length, perConversation: Math.round((all.length / n) * 10) / 10 },
    outcomes: Object.fromEntries(
      Object.entries(targets).map(([k, [lo, hi, label]]) => {
        const v = share(outcomes[k] ?? 0, n);
        return [k, { count: outcomes[k] ?? 0, share: v, target: label, ok: v >= lo && v <= hi }];
      }),
    ),
    returnShareOfOrders: { value: share(ret, ordered), target: "%3–10", ok: share(ret, ordered) >= 0.03 && share(ret, ordered) <= 0.1 },
    reasons: count((c) => c.reason),
    diversity: {
      distinct1: share(new Set(toks).size, toks.length),
      distinct2: share(new Set(bigrams).size, bigrams.length),
      duplicateMessageShare: share(dupMsgs, all.length),
      nearDuplicateConversationShare: share(near, n),
      openingVariety: share(openings.size, n),
    },
    leakage: { bestSingleTokenAccuracy: Math.round(best.acc * 1000) / 1000, token: best.tok, majorityBaseline: Math.round(majority * 1000) / 1000, ok: best.acc - majority < 0.12 },
    coverage: {
      sellers: Object.keys(perSeller).length,
      minPerSeller: Math.min(...Object.values(perSeller)),
      families: count((c) => c.family),
      buyerTypes: count((c) => c.buyer.type),
      styles: count((c) => c.buyer.style),
    },
    samples,
  };
}
