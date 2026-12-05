// Şemalı model çağrısı: göreve göre model seçimi, Muse → Claude yedeği, llm_calls kaydı.
// Birincil model hata verir ya da şemaya uymayan çıktı döndürürse istek bir kez yedek modelle tekrarlanır;
// yedek yoksa aynı modelle bir kez daha denenir. İkisi de düşerse çağıran tarafa anlaşılır bir hata gider.
import { generateText, Output, type ModelMessage } from "ai";
import type { z } from "zod";
import { chatModel, fallbackModelId, modelBlocked, modelIdFor, noteModelError, type Task } from "./client";
import { costUsd, priceFor } from "./cost";
import { logLlmCall } from "./log";

export type CallMeta = {
  model: string;
  fallbackUsed: boolean;
  latencyMs: number;
  costUsd: number;
  inputTokens?: number;
  outputTokens?: number;
  callId: number | null;
};

type StructuredOpts<S extends z.ZodType> = {
  task: Task;
  schema: S;
  instructions: string;
  promptVersion: string;
  temperature?: number;
  refId?: string;
  /** llm_calls.input'a yazılacak özet (görsel gibi büyük veriler yerine) */
  logInput?: unknown;
} & ({ prompt: string; messages?: never } | { messages: ModelMessage[]; prompt?: never });

export async function runStructured<S extends z.ZodType>(
  opts: StructuredOpts<S>,
): Promise<{ output: z.infer<S>; meta: CallMeta }> {
  const primary = modelIdFor(opts.task);
  const blocked = modelBlocked();
  if (blocked) {
    await logLlmCall({
      task: opts.task, model: primary, promptVersion: opts.promptVersion, ok: false,
      error: `${blocked} → kural yedeği`, latencyMs: 0, input: opts.logInput ?? opts.prompt ?? null, refId: opts.refId,
    });
    throw new Error(blocked);
  }
  const attempts = [primary, fallbackModelId(opts.task) ?? primary];
  let lastError: unknown;

  for (let i = 0; i < attempts.length; i++) {
    const modelId = attempts[i];
    const fallbackUsed = i > 0 && modelId !== primary;
    const t0 = performance.now();
    try {
      const base = {
        model: chatModel(modelId),
        temperature: opts.temperature ?? 0,
        instructions: opts.instructions,
        output: Output.object({ schema: opts.schema }),
        maxRetries: 1,
      };
      const r = opts.messages
        ? await generateText({ ...base, messages: opts.messages })
        : await generateText({ ...base, prompt: opts.prompt as string });
      const latencyMs = Math.round(performance.now() - t0);
      const cost = costUsd(r.usage, priceFor(modelId));
      const output = r.output as z.infer<S>;
      const callId = await logLlmCall({
        task: opts.task,
        model: modelId,
        fallbackUsed,
        promptVersion: opts.promptVersion,
        ok: true,
        inputTokens: r.usage.inputTokens,
        outputTokens: r.usage.outputTokens,
        latencyMs,
        costUsd: cost,
        input: opts.logInput ?? opts.prompt ?? null,
        output,
        refId: opts.refId,
      });
      return {
        output,
        meta: {
          model: modelId,
          fallbackUsed,
          latencyMs,
          costUsd: cost,
          inputTokens: r.usage.inputTokens,
          outputTokens: r.usage.outputTokens,
          callId,
        },
      };
    } catch (err) {
      lastError = err;
      await logLlmCall({
        task: opts.task,
        model: modelId,
        fallbackUsed,
        promptVersion: opts.promptVersion,
        ok: false,
        error: String((err as Error).message ?? err).slice(0, 1000),
        latencyMs: Math.round(performance.now() - t0),
        input: opts.logInput ?? opts.prompt ?? null,
        refId: opts.refId,
      });
      console.warn(`[ai:${opts.task}] ${modelId} başarısız:`, (err as Error).message.slice(0, 160));
      // Erişim hatası tüm modelleri etkiler: yedek modeli denemeden çık
      if (noteModelError(err)) break;
    }
  }
  throw new Error(`Model yanıt veremedi (${opts.task}): ${(lastError as Error)?.message ?? lastError}`);
}
