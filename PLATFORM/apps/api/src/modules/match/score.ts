// Eşleşme skoru (0-100), yalnızca sert filtreden geçenler için:
//   S = 0,35·Ürün uyumu + 0,25·Kapasite uyumu + 0,25·G + 0,15·Anlamsal benzerlik
import { monthlyDemand } from "./filters";
import type { Manufacturer, MatchRequest } from "./types";

export const WEIGHTS = { urun: 0.35, kapasite: 0.25, guven: 0.25, anlamsal: 0.15 } as const;

export type ScoreComponents = { urun: number; kapasite: number; guven: number; anlamsal: number };

/** HS 6 hane birebir → 1, yalnızca ilk 4 hane → 0,7, uyum yok → 0. HS yoksa aynı kategori → 0,8, bilinmiyor → 0,5. */
export function productFit(req: MatchRequest, m: Manufacturer): number {
  if (!req.hs6.length) {
    if (!req.categoryId) return 0.5;
    return m.products.some((p) => p.categoryId === req.categoryId) ? 0.8 : 0;
  }
  const own = m.products.map((p) => p.hs6).filter(Boolean) as string[];
  if (own.some((c) => req.hs6.includes(c))) return 1;
  const wanted4 = new Set(req.hs6.map((c) => c.slice(0, 4)));
  if (own.some((c) => wanted4.has(c.slice(0, 4)))) return 0.7;
  return 0;
}

/**
 * Kapasite / talep oranı. 1,5-4 kat ideal (1). Sınırda (1-1,5 kat) risk var;
 * çok büyük fabrikada (>4 kat) küçük sipariş öncelik kaybeder, yavaşça düşer (en az 0,6).
 */
export function capacityFit(req: MatchRequest, m: Manufacturer): number {
  const demand = monthlyDemand(req);
  const cap = m.fields.aylik_kapasite;
  if (demand == null || demand <= 0 || cap == null) return 0.5;
  const ratio = cap / demand;
  if (ratio < 1) return 0;
  if (ratio < 1.5) return 0.6 + 0.8 * (ratio - 1); // 1 → 0,6 ; 1,5 → 1
  if (ratio <= 4) return 1;
  return Math.max(0.6, 1 - (ratio - 4) * 0.05);
}

export function scoreMatch(req: MatchRequest, m: Manufacturer): { score: number; components: ScoreComponents } {
  const components: ScoreComponents = {
    urun: productFit(req, m),
    kapasite: capacityFit(req, m),
    guven: Math.min(1, Math.max(0, m.trustScore / 100)),
    anlamsal: m.semanticSimilarity ?? 0.5,
  };
  const s =
    WEIGHTS.urun * components.urun +
    WEIGHTS.kapasite * components.kapasite +
    WEIGHTS.guven * components.guven +
    WEIGHTS.anlamsal * components.anlamsal;
  return { score: Math.round(s * 100), components };
}
