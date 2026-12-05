// Token → dolar. Fiyatlar model adına göre (1M token başına $).
// Muse Glimmer fiyatı Vercel AI Gateway'den; Claude fiyatı .env'den (Gateway model sayfasından kontrol edilir).
export type TokenUsage = { inputTokens?: number | undefined; outputTokens?: number | undefined };
export type Price = { inPerM: number; outPerM: number };

export function priceFor(modelId: string): Price {
  if (modelId.startsWith("meta/muse-glimmer")) {
    return {
      inPerM: Number(process.env.MUSE_PRICE_IN_PER_M ?? 0.35),
      outPerM: Number(process.env.MUSE_PRICE_OUT_PER_M ?? 1.5),
    };
  }
  return {
    inPerM: Number(process.env.PRICE_IN_PER_M ?? 3),
    outPerM: Number(process.env.PRICE_OUT_PER_M ?? 15),
  };
}

export function costUsd(usage: TokenUsage, p: Price): number {
  const inp = usage.inputTokens ?? 0;
  const out = usage.outputTokens ?? 0;
  return (inp * p.inPerM + out * p.outPerM) / 1_000_000;
}

export function formatUsd(v: number): string {
  return `$${v.toFixed(v < 0.01 ? 5 : 4)}`;
}
