import { applyBps, roundHalfUp, type Bps, type Kurus } from "./money";

/**
 * Karar 6: MVP'de yalnızca hazır stok, seri veya koli bazlı satış.
 *
 * - SERI: bir paket = beden dağılımı (ör. S:1 M:2 L:2 XL:1 = 6 adet)
 * - KOLI: bir paket = sabit adet (ör. 24 adet)
 *
 * Fiyat Merter alışkanlığına uygun olarak ADET fiyatı girilir, satış ve MOQ PAKET üzerinden yürür.
 * Kademeler paket sayısına göre tanımlanır.
 */
export type PackType = "SERI" | "KOLI";

export interface PriceTier {
  minPacks: number;
  unitPrice: Kurus; // adet fiyatı
}

export interface PricingInput {
  piecesPerPack: number;
  moqPacks: number;
  tiers: PriceTier[];
  vatRate: Bps; // ör. 1000 = %10, 2000 = %20
  vatIncluded: boolean; // Karar 5: satıcı KDV dahil/hariç seçebilir
}

export interface LinePrice {
  packs: number;
  pieces: number;
  unitPrice: Kurus;
  net: Kurus;
  vat: Kurus;
  gross: Kurus;
}

export class PricingError extends Error {}

export function validateTiers(tiers: PriceTier[], moqPacks: number): void {
  if (tiers.length === 0) throw new PricingError("En az bir fiyat kademesi gerekli");
  const sorted = [...tiers].sort((a, b) => a.minPacks - b.minPacks);
  if (sorted[0]!.minPacks !== moqPacks) {
    throw new PricingError("İlk kademe MOQ ile aynı paket sayısından başlamalı");
  }
  for (let i = 1; i < sorted.length; i++) {
    if (sorted[i]!.minPacks <= sorted[i - 1]!.minPacks) throw new PricingError("Kademe paket sayıları artan olmalı");
    if (sorted[i]!.unitPrice > sorted[i - 1]!.unitPrice) {
      throw new PricingError("Daha yüksek kademede adet fiyatı artamaz");
    }
  }
}

export function tierFor(tiers: PriceTier[], packs: number): PriceTier {
  const applicable = [...tiers].sort((a, b) => b.minPacks - a.minPacks).find((t) => packs >= t.minPacks);
  if (!applicable) throw new PricingError("Bu miktar için uygun kademe yok");
  return applicable;
}

export function priceLine(input: PricingInput, packs: number): LinePrice {
  if (!Number.isInteger(packs) || packs <= 0) throw new PricingError("Paket sayısı pozitif tam sayı olmalı");
  if (packs < input.moqPacks) throw new PricingError(`Minimum sipariş ${input.moqPacks} paket`);
  const tier = tierFor(input.tiers, packs);
  const pieces = packs * input.piecesPerPack;
  const listed = tier.unitPrice * pieces;
  let net: Kurus;
  let vat: Kurus;
  if (input.vatIncluded) {
    net = roundHalfUp((listed * 10_000) / (10_000 + input.vatRate));
    vat = listed - net;
  } else {
    net = listed;
    vat = applyBps(net, input.vatRate);
  }
  return { packs, pieces, unitPrice: tier.unitPrice, net, vat, gross: net + vat };
}

export function sumLines(lines: Pick<LinePrice, "net" | "vat" | "gross">[]) {
  return lines.reduce(
    (acc, l) => ({ net: acc.net + l.net, vat: acc.vat + l.vat, gross: acc.gross + l.gross }),
    { net: 0, vat: 0, gross: 0 },
  );
}

/**
 * Postgres JSONB nesne anahtarlarının sırasını korumaz ({"S","M","L","XL"} → {"L","M","S","XL"}).
 * Beden dağılımını her zaman standart beden sırasıyla gösterin.
 */
const SIZE_ORDER = ["XXS", "XS", "S", "M", "L", "XL", "XXL", "2XL", "3XL", "4XL", "5XL", "STD", "STANDART"];

export function orderedAssortment(assortment: Record<string, number>): [string, number][] {
  const rank = (k: string) => {
    const n = Number(k);
    if (!Number.isNaN(n)) return 1000 + n; // 36, 38, 40...
    const i = SIZE_ORDER.indexOf(k.toUpperCase());
    return i === -1 ? 5000 : i;
  };
  return Object.entries(assortment).sort(([a], [b]) => rank(a) - rank(b) || a.localeCompare(b, "tr"));
}

const capitalize = (s: string) => s.charAt(0).toLocaleUpperCase("tr") + s.slice(1);

/**
 * Paket etiketi, sektörden bağımsız: "Seri S M×2 L×2 XL (6 adet)", "Koli 24 adet", "Kasa 10 kg", "Teneke 5 litre".
 */
export function packLabel(p: {
  packType: string;
  piecesPerPack: number;
  assortment?: Record<string, number> | null;
  unit?: string | null;
  packName?: string | null;
}) {
  const unit = p.unit || "adet";
  if (p.packType === "SERI" && p.assortment) {
    return `Seri ${orderedAssortment(p.assortment)
      .map(([k, v]) => `${k}${v > 1 ? `×${v}` : ""}`)
      .join(" ")} (${p.piecesPerPack} ${unit})`;
  }
  return `${capitalize(p.packName || "koli")} ${p.piecesPerPack} ${unit}`;
}

/** Paketin kısa adı (çoğul/sayaç için): seri, koli, kasa… */
export function packNoun(p: { packType: string; packName?: string | null }) {
  return p.packType === "SERI" ? "seri" : (p.packName || "koli").toLocaleLowerCase("tr");
}
