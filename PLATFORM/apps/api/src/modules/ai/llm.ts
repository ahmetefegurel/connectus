import { z } from "zod";
import { assertAiConsent } from "../consent/gate";
import { noteCall } from "./context";
import { MockLlm } from "./mock-llm";
import { FallbackLlm } from "./router";

/**
 * Sağlayıcıdan bağımsız model katmanı.
 *
 * Birincil hedef Meta Muse Glimmer. Muse Glimmer'ın ve yedek modellerin (Llama, OpenRouter, Groq,
 * Together) sunduğu OpenAI uyumlu `/chat/completions` ve `/embeddings` uçları üzerinden konuşur.
 * Sağlayıcı değiştirmek için yalnızca ortam değişkenleri değişir (bkz. README → Model Usage).
 */

export type ContentPart = { type: "text"; text: string } | { type: "image_url"; image_url: { url: string } };

export type ChatMessage =
  | { role: "system"; content: string }
  | { role: "user"; content: string | ContentPart[] }
  | { role: "assistant"; content: string | null; tool_calls?: ToolCall[] }
  | { role: "tool"; tool_call_id: string; content: string };

export interface ToolCall {
  id: string;
  type: "function";
  function: { name: string; arguments: string };
}

export interface ToolDef {
  type: "function";
  function: { name: string; description: string; parameters: Record<string, unknown> };
}

export interface ChatRequest {
  messages: ChatMessage[];
  tools?: ToolDef[];
  /** JSON şemasıyla yapılandırılmış çıktı */
  responseSchema?: { name: string; schema: Record<string, unknown> };
  vision?: boolean;
  temperature?: number;
  maxTokens?: number;
}

export interface ChatResponse {
  content: string | null;
  toolCalls: ToolCall[];
  /** Cevabı üreten model ve token kullanımı (şeffaflık paneli için) */
  model?: string;
  usage?: { input: number; output: number };
}

export interface Llm {
  readonly providerName: string;
  readonly model: string;
  readonly visionModel: string;
  readonly embeddingModel: string | null;
  chat(req: ChatRequest): Promise<ChatResponse>;
  /** Embedding desteklenmiyorsa null döner, arama anahtar kelime moduna düşer. */
  embed(texts: string[]): Promise<number[][] | null>;
}

export class AiError extends Error {
  constructor(
    message: string,
    /** Sağlayıcının HTTP durum kodu (varsa); erişim kesici 401/402/403'te modeli bir süre atlar */
    public status?: number,
  ) {
    super(message);
  }
}

export interface LlmConfig {
  providerName: string;
  baseUrl: string;
  apiKey: string;
  model: string;
  visionModel?: string;
  embeddingModel?: string;
  timeoutMs?: number;
  /** Düşünen modellerde (Muse Glimmer) düşünme bütçesi: low | medium | high. Boşsa gönderilmez. OpenRouter "reasoning.effort" biçimi. */
  reasoningEffort?: string;
}

export class OpenAiCompatibleLlm implements Llm {
  readonly providerName: string;
  readonly model: string;
  readonly visionModel: string;
  readonly embeddingModel: string | null;
  /** Sağlayıcı json_schema desteklemiyorsa json_object moduna düşülür ve bu hatırlanır. */
  private jsonSchemaSupported = true;

  constructor(private cfg: LlmConfig) {
    this.providerName = cfg.providerName;
    this.model = cfg.model;
    this.visionModel = cfg.visionModel || cfg.model;
    this.embeddingModel = cfg.embeddingModel || null;
  }

  private async post(path: string, body: unknown) {
    const res = await fetch(`${this.cfg.baseUrl.replace(/\/$/, "")}${path}`, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${this.cfg.apiKey}` },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(this.cfg.timeoutMs ?? 60_000),
    });
    const text = await res.text();
    if (!res.ok) throw new AiError(`Model sağlayıcısı hata döndü (${res.status}): ${text.slice(0, 300)}`, res.status);
    return JSON.parse(text);
  }

  async chat(req: ChatRequest): Promise<ChatResponse> {
    await assertAiConsent();
    const body: Record<string, unknown> = {
      model: req.vision ? this.visionModel : this.model,
      messages: req.messages,
      temperature: req.temperature ?? 0.2,
      max_tokens: req.maxTokens ?? 1500,
    };
    if (this.cfg.reasoningEffort) body.reasoning = { effort: this.cfg.reasoningEffort };
    if (req.tools?.length) {
      body.tools = req.tools;
      body.tool_choice = "auto";
    }
    if (req.responseSchema) {
      body.response_format = this.jsonSchemaSupported
        ? { type: "json_schema", json_schema: { name: req.responseSchema.name, schema: req.responseSchema.schema, strict: false } }
        : { type: "json_object" };
    }
    let data;
    try {
      data = await this.post("/chat/completions", body);
    } catch (e) {
      if (req.responseSchema && this.jsonSchemaSupported && e instanceof AiError && /response_format|json_schema/i.test(e.message)) {
        this.jsonSchemaSupported = false;
        return this.chat(req);
      }
      throw e;
    }
    const msg = data.choices?.[0]?.message;
    if (!msg) throw new AiError("Model boş yanıt döndü");
    const model = String(data.model ?? body.model);
    const usage = data.usage
      ? { input: Number(data.usage.prompt_tokens ?? 0), output: Number(data.usage.completion_tokens ?? 0) }
      : undefined;
    noteCall(this.providerName, model, usage);
    return { content: msg.content ?? null, toolCalls: msg.tool_calls ?? [], model, usage };
  }

  async embed(texts: string[]): Promise<number[][] | null> {
    if (!this.embeddingModel || texts.length === 0) return null;
    await assertAiConsent();
    const data = await this.post("/embeddings", { model: this.embeddingModel, input: texts });
    return (data.data as { embedding: number[]; index: number }[])
      .sort((a, b) => a.index - b.index)
      .map((d) => d.embedding);
  }
}

/**
 * Yapılandırılmış çıktı: JSON şeması modele gönderilir, cevap Zod ile doğrulanır.
 * Geçersizse hatalar modele geri verilip bir kez onarım istenir.
 */
export async function chatJson<T extends z.ZodType>(
  llm: Llm,
  schema: T,
  name: string,
  messages: ChatMessage[],
  opts: { vision?: boolean; temperature?: number; maxTokens?: number } = {},
): Promise<z.infer<T>> {
  const jsonSchema = z.toJSONSchema(schema, { target: "draft-7" }) as Record<string, unknown>;
  const withSchemaHint: ChatMessage[] = [
    ...messages,
    {
      role: "system",
      content: `Yanıtını YALNIZCA şu JSON şemasına uyan tek bir JSON nesnesi olarak ver, başka metin yazma:\n${JSON.stringify(jsonSchema)}`,
    },
  ];
  let last = "";
  let lastError = "";
  for (let attempt = 0; attempt < 2; attempt++) {
    const res = await llm.chat({
      messages:
        attempt === 0
          ? withSchemaHint
          : [
              ...withSchemaHint,
              { role: "assistant", content: last },
              { role: "user", content: `Bu JSON şemaya uymuyor: ${lastError}. Düzeltilmiş JSON'u ver.` },
            ],
      responseSchema: { name, schema: jsonSchema },
      vision: opts.vision,
      temperature: opts.temperature ?? 0.1,
      maxTokens: opts.maxTokens,
    });
    last = res.content ?? "";
    const parsed = safeJson(last);
    const result = schema.safeParse(parsed);
    if (result.success) return result.data;
    lastError = result.error.issues
      .slice(0, 5)
      .map((i) => `${i.path.join(".")}: ${i.message}`)
      .join("; ");
  }
  throw new AiError("Model geçerli yapılandırılmış çıktı üretemedi");
}

export function safeJson(text: string): unknown {
  const trimmed = text.trim().replace(/^```(?:json)?\s*/i, "").replace(/```$/, "");
  try {
    return JSON.parse(trimmed);
  } catch {
    const m = trimmed.match(/\{[\s\S]*\}/);
    if (!m) return null;
    try {
      return JSON.parse(m[0]);
    } catch {
      return null;
    }
  }
}

export function llmFromEnv(env: NodeJS.ProcessEnv = process.env): Llm | null {
  // Test modu: gerçek model olmadan AI ekranlarını denemek için (bkz. mock-llm.ts)
  if (env.AI_PROVIDER === "mock") return new MockLlm();
  const primary = primaryFromEnv(env);
  // Yedek model (ör. Claude): Muse erişilemezse ya da hata verirse aynı istek buna gider.
  const fallback =
    env.AI_FALLBACK_API_KEY && env.AI_FALLBACK_BASE_URL && env.AI_FALLBACK_MODEL
      ? new OpenAiCompatibleLlm({
          providerName: env.AI_FALLBACK_PROVIDER_NAME || "Claude",
          baseUrl: env.AI_FALLBACK_BASE_URL,
          apiKey: env.AI_FALLBACK_API_KEY,
          model: env.AI_FALLBACK_MODEL,
          visionModel: env.AI_FALLBACK_VISION_MODEL,
          timeoutMs: env.AI_TIMEOUT_MS ? Number(env.AI_TIMEOUT_MS) : undefined,
        })
      : null;
  if (primary && fallback) return new FallbackLlm(primary, fallback);
  return primary ?? fallback;
}

function primaryFromEnv(env: NodeJS.ProcessEnv): Llm | null {
  if (!env.AI_API_KEY || !env.AI_BASE_URL || !env.AI_MODEL) return null;
  return new OpenAiCompatibleLlm({
    providerName: env.AI_PROVIDER_NAME || "Muse Glimmer",
    baseUrl: env.AI_BASE_URL,
    apiKey: env.AI_API_KEY,
    model: env.AI_MODEL,
    visionModel: env.AI_VISION_MODEL,
    embeddingModel: env.AI_EMBED_MODEL,
    timeoutMs: env.AI_TIMEOUT_MS ? Number(env.AI_TIMEOUT_MS) : undefined,
    reasoningEffort: env.AI_REASONING_EFFORT || undefined,
  });
}
