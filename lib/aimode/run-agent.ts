// Ajan döngüsü (ortak): önce Muse Glimmer, düşerse Claude; ikisi de olmazsa çağıran kural yoluna geçer.
// Araçlar çalışmaya başladıktan sonra model değiştirilmez (kartlar çiftlenmesin).
import { stepCountIs, streamText, type ToolSet } from "ai";
import { chatModel, fallbackModelId, modelBlocked, modelIdFor, noteModelError, type Task } from "@/lib/ai/client";
import { costUsd, priceFor } from "@/lib/ai/cost";
import { logLlmCall } from "@/lib/ai/log";
import type { Emit } from "./types";

export type AgentCall = { name: string; input: unknown };

export async function runAgent(opts: {
  task: Task;
  promptVersion: string;
  instructions: string;
  userContent: string;
  tools: ToolSet;
  calls: AgentCall[];
  emit: Emit;
  logInput: unknown;
  refId?: string;
}): Promise<{ ok: true; model: string } | { ok: false; error: string }> {
  const primary = modelIdFor(opts.task);
  const models = [primary, fallbackModelId(opts.task)].filter((m): m is string => Boolean(m));
  let lastError = "";
  for (const modelId of models) {
    let text = "";
    const t0 = performance.now();
    try {
      const blocked = modelBlocked();
      if (blocked) throw new Error(blocked);
      const result = streamText({
        model: chatModel(modelId),
        instructions: opts.instructions,
        temperature: 0.3,
        stopWhen: stepCountIs(5),
        abortSignal: AbortSignal.timeout(50_000),
        onError: () => {},
        messages: [{ role: "user", content: opts.userContent }],
        tools: opts.tools,
      });
      for await (const part of result.stream) {
        if (part.type === "text-delta") {
          text += part.text;
          opts.emit({ t: "text", v: part.text });
        } else if (part.type === "error") {
          throw part.error instanceof Error ? part.error : new Error(String(part.error));
        }
      }
      const usage = await result.totalUsage;
      await logLlmCall({
        task: opts.task, model: modelId, fallbackUsed: modelId !== primary, promptVersion: opts.promptVersion, ok: true,
        inputTokens: usage.inputTokens, outputTokens: usage.outputTokens, latencyMs: Math.round(performance.now() - t0),
        costUsd: costUsd(usage, priceFor(modelId)), input: opts.logInput, output: { text }, toolCalls: opts.calls, refId: opts.refId,
      });
      return { ok: true, model: modelId };
    } catch (err) {
      const access = noteModelError(err);
      lastError = String((err as Error).message ?? err).slice(0, 200);
      await logLlmCall({
        task: opts.task, model: modelId, fallbackUsed: modelId !== primary, promptVersion: opts.promptVersion, ok: false,
        error: lastError, latencyMs: Math.round(performance.now() - t0), input: opts.logInput, toolCalls: opts.calls, refId: opts.refId,
      });
      if (access || opts.calls.length > 0 || text) break;
    }
  }
  return { ok: false, error: lastError };
}
