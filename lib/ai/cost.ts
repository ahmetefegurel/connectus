// Token → dolar. Fiyatlar .env'den (1M token başına), varsayılan Muse Glimmer 30B @ AI Gateway.
export type TokenUsage = { inputTokens?: number | undefined; outputTokens?: number | undefined };

export function prices() {
  return {
    inPerM: Number(process.env.PRICE_IN_PER_M ?? 0.35),
    outPerM: Number(process.env.PRICE_OUT_PER_M ?? 1.5),
  };
}

export function costUsd(usage: TokenUsage, p = prices()): number {
  const inp = usage.inputTokens ?? 0;
  const out = usage.outputTokens ?? 0;
  return (inp * p.inPerM + out * p.outPerM) / 1_000_000;
}

export function formatUsd(v: number): string {
  return `$${v.toFixed(v < 0.01 ? 5 : 4)}`;
}
