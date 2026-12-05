// Her model çağrısı llm_calls'a yazılır. Loglama asla asıl işi bozmaz: hata yutulur.
import { db, hasDb } from "@/lib/db";

export type LlmCallLog = {
  task: string;
  model: string;
  fallbackUsed?: boolean;
  promptVersion?: string;
  ok: boolean;
  error?: string;
  inputTokens?: number;
  outputTokens?: number;
  latencyMs: number;
  costUsd?: number;
  input?: unknown;
  output?: unknown;
  toolCalls?: unknown;
  refId?: string;
};

export async function logLlmCall(e: LlmCallLog): Promise<number | null> {
  if (!hasDb()) return null;
  try {
    const sql = db();
    const [row] = await sql<{ id: string }[]>`
      insert into llm_calls
        (task, model, fallback_used, prompt_version, ok, error, input_tokens, output_tokens,
         latency_ms, cost_usd, input, output, tool_calls, ref_id)
      values
        (${e.task}, ${e.model}, ${e.fallbackUsed ?? false}, ${e.promptVersion ?? null}, ${e.ok},
         ${e.error ?? null}, ${e.inputTokens ?? null}, ${e.outputTokens ?? null}, ${e.latencyMs},
         ${e.costUsd ?? null}, ${json(e.input)}, ${json(e.output)}, ${json(e.toolCalls)}, ${e.refId ?? null})
      returning id`;
    return Number(row.id);
  } catch (err) {
    console.warn("[llm_calls] yazılamadı:", (err as Error).message);
    return null;
  }
}

function json(v: unknown) {
  if (v === undefined) return null;
  return db().json(JSON.parse(JSON.stringify(v)));
}
