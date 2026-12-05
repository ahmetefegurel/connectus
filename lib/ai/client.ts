// Tek model giriş noktası. Uygulamanın geri kalanı sağlayıcıyı ve model adını bilmez.
// Model göreve göre seçilir: MUSE_TASKS listesindeki görevler Muse Glimmer'a,
// diğerleri CHAT_MODEL'e (Claude) gider. Muse düşerse çağıran taraf fallbackModelId()'ye geçer.
import { createGateway } from "@ai-sdk/gateway";
import { createOpenRouter } from "@openrouter/ai-sdk-provider";
import { createTogetherAI } from "@ai-sdk/togetherai";
import type { EmbeddingModel, LanguageModel } from "ai";

export type Provider = "gateway" | "openrouter" | "together";

/** Uygulamadaki model görevleri. llm_calls.amac alanına da bu yazılır. */
export type Task = "rfq" | "hs" | "explain" | "discovery" | "summary" | "doc" | "offers" | "embed" | "smoke" | "aimode" | "compare" | "vet" | "negotiate";

const DEFAULTS = {
  chat: "anthropic/claude-sonnet-5.5",
  muse: "meta/muse-glimmer-30b",
  embed: "openai/text-embedding-3-small",
  museTasks: "rfq,hs,explain",
};

export function provider(): Provider {
  const p = (process.env.LLM_PROVIDER ?? "gateway").toLowerCase();
  if (p === "gateway" || p === "openrouter" || p === "together") return p;
  throw new Error(`Bilinmeyen LLM_PROVIDER: ${p}`);
}

/** Ana model (Claude). Muse'a atanmamış görevler ve Muse'un yedeği. */
export function chatModelId(): string {
  return process.env.CHAT_MODEL || DEFAULTS.chat;
}

export function museModelId(): string {
  return process.env.MUSE_MODEL || DEFAULTS.muse;
}

/** AI Mod görevleri her zaman Muse Glimmer ile başlar (yedeği Claude); MUSE_TASKS'tan bağımsız. */
export const AIMODE_MUSE_TASKS: Task[] = ["aimode", "compare", "vet", "negotiate", "offers"];

export function museTasks(): Task[] {
  const fromEnv = (process.env.MUSE_TASKS ?? DEFAULTS.museTasks)
    .split(",")
    .map((t) => t.trim())
    .filter(Boolean) as Task[];
  return [...new Set([...fromEnv, ...AIMODE_MUSE_TASKS])];
}

/** Bir görev için birincil model. */
export function modelIdFor(task: Task): string {
  return museTasks().includes(task) ? museModelId() : chatModelId();
}

/** Birincil model düşerse kullanılacak model; yedek yoksa null. */
export function fallbackModelId(task: Task): string | null {
  const primary = modelIdFor(task);
  return primary === chatModelId() ? null : chatModelId();
}

export function embedModelId(): string {
  return process.env.EMBED_MODEL || DEFAULTS.embed;
}

function requireKey(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`${name} ortam değişkeni eksik (.env.local)`);
  return v;
}

export function chatModel(modelId: string): LanguageModel {
  switch (provider()) {
    case "gateway":
      return createGateway({ apiKey: requireKey("AI_GATEWAY_API_KEY") }).languageModel(modelId);
    case "openrouter":
      return createOpenRouter({ apiKey: requireKey("OPENROUTER_API_KEY") }).chat(modelId);
    case "together":
      return createTogetherAI({ apiKey: requireKey("TOGETHER_API_KEY") }).chatModel(modelId);
  }
}

export function embedModel(modelId = embedModelId()): EmbeddingModel {
  switch (provider()) {
    case "gateway":
      return createGateway({ apiKey: requireKey("AI_GATEWAY_API_KEY") }).embeddingModel(modelId);
    case "openrouter":
      return createOpenRouter({ apiKey: requireKey("OPENROUTER_API_KEY") }).textEmbeddingModel(modelId);
    case "together":
      return createTogetherAI({ apiKey: requireKey("TOGETHER_API_KEY") }).embeddingModel(modelId);
  }
}

/** Embedding boyutu. Şema (vector(N)) bununla oluşturulur; smoke testi gerçek değeri yazdırır. */
export function embedDim(): number {
  return Number(process.env.EMBED_DIM || 1536);
}

// --- Erişim kesici ---
// Kredi / yetki hatası (ör. AI Gateway "customer_verification_required", 401, 403) tüm modelleri etkiler.
// İlk böyle hatadan sonra 5 dakika boyunca model denenmez; çağıranlar doğrudan yedeğe geçer (demo hızlı kalır).
const BLOCK_MS = 5 * 60_000;
let blockedUntil = 0;
let blockReason = "";

export function modelBlocked(): string | null {
  return Date.now() < blockedUntil ? blockReason : null;
}

export function noteModelError(err: unknown): boolean {
  const e = err as { statusCode?: number; message?: string; cause?: { statusCode?: number } };
  const status = e?.statusCode ?? e?.cause?.statusCode;
  const msg = String(e?.message ?? err);
  const access =
    status === 401 || status === 402 || status === 403 ||
    /customer_verification_required|credit card|ortam değişkeni eksik|invalid api key|unauthorized|insufficient/i.test(msg);
  if (access) {
    blockedUntil = Date.now() + BLOCK_MS;
    blockReason = /credit card|customer_verification/i.test(msg)
      ? "Model erişimi yok: AI Gateway kredisi için kart gerekli"
      : msg.startsWith("Model erişimi yok")
        ? msg.slice(0, 160)
        : `Model erişimi yok: ${msg.slice(0, 120)}`;
  }
  return access;
}
