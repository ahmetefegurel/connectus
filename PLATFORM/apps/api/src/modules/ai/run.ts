import { aiRuns } from "../../db/schema";
import type { DbOrTx } from "../../lib/core";
import { aiContext, newRunContext, type AiRunContext } from "./context";
import type { Llm } from "./llm";

const clip = (v: unknown, n = 4000) => {
  if (v === undefined) return null;
  const s = typeof v === "string" ? v : JSON.stringify(v);
  return s.length > n ? `${s.slice(0, n)}…` : s;
};

const isMock = (llm: Llm | null) => Boolean(llm && "isMock" in llm);

function runFields(llm: Llm, ctx: AiRunContext) {
  const mock = isMock(llm);
  return {
    model: ctx.models.at(-1) ?? llm.model,
    provider: mock ? llm.providerName : ctx.fallback ? `${ctx.providers.at(-1) ?? "yedek"} (yedek)` : (ctx.providers[0] ?? llm.providerName),
    tokensIn: ctx.calls ? ctx.tokensIn : null,
    tokensOut: ctx.calls ? ctx.tokensOut : null,
    costUsd: ctx.calls ? ctx.costUsd : null,
    fallback: ctx.fallback,
    source: mock ? "mock" : "model",
  };
}

/**
 * Bir AI işini ölçer ve ai_runs'a yazar: süre, araç çağrısı, cevap veren model (Muse / yedek Claude),
 * token, tahmini maliyet. Şeffaflık paneli bu tabloyu okur.
 */
export async function track<T>(
  db: DbOrTx,
  llm: Llm,
  feature: string,
  orgId: string | null,
  fn: () => Promise<T & { toolCalls?: number }>,
  opts: { input?: unknown } = {},
) {
  const started = Date.now();
  const ctx = newRunContext();
  try {
    const r = await aiContext.run(ctx, fn);
    await db.insert(aiRuns).values({
      feature,
      orgId,
      durationMs: Date.now() - started,
      ok: true,
      toolCalls: r.toolCalls ?? 0,
      input: clip(opts.input),
      output: clip(r),
      ...runFields(llm, ctx),
    });
    return r;
  } catch (e) {
    await db.insert(aiRuns).values({
      feature,
      orgId,
      durationMs: Date.now() - started,
      ok: false,
      error: (e as Error).message.slice(0, 500),
      input: clip(opts.input),
      ...runFields(llm, ctx),
    });
    throw e;
  }
}

export type AiSource = "model" | "kural";

/**
 * Model varsa modelle, yoksa (ya da hata verirse) kurallı yedekle çalışır. Karar her zaman kodda kalır;
 * kural yedeği demo için de gerçek veriyle çalışır. Her iki yol da ai_runs'a düşer.
 */
export async function withAi<T>(
  db: DbOrTx,
  llm: Llm | null,
  feature: string,
  orgId: string | null,
  opts: { input?: unknown; model?: (llm: Llm) => Promise<T>; rule: () => Promise<T> | T },
): Promise<{ result: T; source: AiSource; error?: string }> {
  let error: string | undefined;
  if (llm && !isMock(llm) && opts.model) {
    try {
      const result = await track(db, llm, feature, orgId, () => opts.model!(llm) as Promise<T & { toolCalls?: number }>, { input: opts.input });
      return { result, source: "model" };
    } catch (e) {
      error = (e as Error).message;
    }
  } else if (!llm) {
    error = "AI modeli yapılandırılmamış";
  } else if (isMock(llm)) {
    error = "Test modu";
  }
  const started = Date.now();
  const result = await opts.rule();
  await db.insert(aiRuns).values({
    feature,
    orgId,
    model: "kural",
    provider: "Kural yedeği",
    durationMs: Date.now() - started,
    ok: true,
    source: "kural",
    error: error?.slice(0, 500) ?? null,
    input: clip(opts.input),
    output: clip(result),
  });
  return { result, source: "kural", error };
}
