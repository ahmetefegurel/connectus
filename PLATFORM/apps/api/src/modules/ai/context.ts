import { AsyncLocalStorage } from "node:async_hooks";

/**
 * Bir AI işinin (track) içindeki tüm model çağrılarının özeti. OpenAiCompatibleLlm her çağrıdan sonra
 * buraya yazar; track() iş bitince ai_runs satırına aktarır. AsyncLocalStorage sayesinde eş zamanlı
 * isteklerde karışmaz.
 */
export interface AiRunContext {
  /** Cevap veren modeller (sırayla) */
  models: string[];
  providers: string[];
  tokensIn: number;
  tokensOut: number;
  costUsd: number;
  /** Birincil model (Muse) düştü, yedek (Claude) cevap verdi */
  fallback: boolean;
  calls: number;
}

export const aiContext = new AsyncLocalStorage<AiRunContext>();

export function newRunContext(): AiRunContext {
  return { models: [], providers: [], tokensIn: 0, tokensOut: 0, costUsd: 0, fallback: false, calls: 0 };
}

/** 1M token başına $ (tahmini; .env ile değiştirilebilir). */
export function priceFor(model: string): { inPerM: number; outPerM: number } {
  const m = model.toLowerCase();
  if (m.includes("muse")) return { inPerM: Number(process.env.MUSE_PRICE_IN_PER_M ?? 0.35), outPerM: Number(process.env.MUSE_PRICE_OUT_PER_M ?? 1.5) };
  if (m.includes("claude")) return { inPerM: Number(process.env.CLAUDE_PRICE_IN_PER_M ?? 3), outPerM: Number(process.env.CLAUDE_PRICE_OUT_PER_M ?? 15) };
  return { inPerM: Number(process.env.PRICE_IN_PER_M ?? 0.5), outPerM: Number(process.env.PRICE_OUT_PER_M ?? 1.5) };
}

export function noteCall(provider: string, model: string, usage: { input: number; output: number } | undefined) {
  const ctx = aiContext.getStore();
  if (!ctx) return;
  ctx.calls++;
  if (!ctx.models.includes(model)) ctx.models.push(model);
  if (!ctx.providers.includes(provider)) ctx.providers.push(provider);
  if (usage) {
    ctx.tokensIn += usage.input;
    ctx.tokensOut += usage.output;
    const p = priceFor(model);
    ctx.costUsd += (usage.input * p.inPerM + usage.output * p.outPerM) / 1_000_000;
  }
}

export function noteFallback() {
  const ctx = aiContext.getStore();
  if (ctx) ctx.fallback = true;
}
