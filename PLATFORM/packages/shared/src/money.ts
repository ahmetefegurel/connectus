/**
 * Para birimi kuralı: tüm tutarlar TL "kuruş" cinsinden tam sayı (integer) tutulur.
 * Float ile para hesabı yapılmaz. Oranlar "baz puan" (bps, 1 bps = %0,01) cinsindendir.
 */
export type Kurus = number;
export type Bps = number;

export const BPS_DENOMINATOR = 10_000;

/** Bankacı yuvarlaması değil, ticari (half-up) yuvarlama: GİB faturalarıyla uyumlu. */
export function roundHalfUp(value: number): number {
  return Math.sign(value) * Math.round(Math.abs(value) + Number.EPSILON);
}

export function applyBps(amount: Kurus, rate: Bps): Kurus {
  return roundHalfUp((amount * rate) / BPS_DENOMINATOR);
}

export function tlToKurus(tl: number): Kurus {
  return roundHalfUp(tl * 100);
}

export function formatTL(kurus: Kurus): string {
  return new Intl.NumberFormat("tr-TR", { style: "currency", currency: "TRY" }).format(kurus / 100);
}
