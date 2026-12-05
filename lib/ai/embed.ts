// Embedding yardımcıları. Her çağrı llm_calls'a "embed" görevi olarak yazılır.
import { embed, embedMany } from "ai";
import { embedModel, embedModelId } from "./client";
import { logLlmCall } from "./log";

export async function embedOne(text: string, refId?: string): Promise<number[]> {
  const t0 = performance.now();
  const r = await embed({ model: embedModel(), value: text });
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
  const t0 = performance.now();
  const r = await embedMany({ model: embedModel(), values: texts });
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
