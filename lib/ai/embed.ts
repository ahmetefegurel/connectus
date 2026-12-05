// Embedding yardımcıları. Her çağrı llm_calls'a "embed" görevi olarak yazılır.
import { embed, embedMany } from "ai";
import { embedModel, embedModelId, modelBlocked, noteModelError } from "./client";
import { logLlmCall } from "./log";

export async function embedOne(text: string, refId?: string): Promise<number[]> {
  const blocked = modelBlocked();
  if (blocked) throw new Error(blocked);
  const t0 = performance.now();
  const r = await embed({ model: embedModel(), value: text }).catch((e) => {
    noteModelError(e);
    throw e;
  });
  await logLlmCall({
    task: "embed",
    model: embedModelId(),
    ok: true,
    inputTokens: r.usage?.tokens,
    latencyMs: Math.round(performance.now() - t0),
    input: text.slice(0, 500),
    refId,
  });
  return r.embedding;
}

export async function embedBatch(texts: string[]): Promise<number[][]> {
  const blocked = modelBlocked();
  if (blocked) throw new Error(blocked);
  const t0 = performance.now();
  const r = await embedMany({ model: embedModel(), values: texts }).catch((e) => {
    noteModelError(e);
    throw e;
  });
  await logLlmCall({
    task: "embed",
    model: embedModelId(),
    ok: true,
    inputTokens: r.usage?.tokens,
    latencyMs: Math.round(performance.now() - t0),
    input: { count: texts.length },
  });
  return r.embeddings;
}
