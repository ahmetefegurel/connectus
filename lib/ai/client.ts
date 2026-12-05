// Tek model giriş noktası. Uygulamanın geri kalanı sağlayıcıyı bilmez;
// LLM_PROVIDER değiştirmek yeterli (gateway | openrouter | together).
import { createGateway } from "@ai-sdk/gateway";
import { createOpenRouter } from "@openrouter/ai-sdk-provider";
import { createTogetherAI } from "@ai-sdk/togetherai";
import type { EmbeddingModel, LanguageModel } from "ai";

export type Provider = "gateway" | "openrouter" | "together";

const DEFAULT_CHAT_MODEL: Record<Provider, string> = {
  gateway: "meta/muse-glimmer-30b",
  openrouter: "meta/muse-glimmer-30b",
  together: "meta/muse-glimmer-30b",
};

const DEFAULT_EMBED_MODEL: Record<Provider, string> = {
  gateway: "openai/text-embedding-3-small",
  openrouter: "openai/text-embedding-3-small",
  together: "intfloat/multilingual-e5-large-instruct",
};

export function provider(): Provider {
  const p = (process.env.LLM_PROVIDER ?? "gateway").toLowerCase();
  if (p === "gateway" || p === "openrouter" || p === "together") return p;
  throw new Error(`Bilinmeyen LLM_PROVIDER: ${p}`);
}

export function chatModelId(): string {
  return process.env.CHAT_MODEL || DEFAULT_CHAT_MODEL[provider()];
}

export function embedModelId(): string {
  return process.env.EMBED_MODEL || DEFAULT_EMBED_MODEL[provider()];
}

function requireKey(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`${name} ortam değişkeni eksik (.env.local)`);
  return v;
}

export function chatModel(modelId = chatModelId()): LanguageModel {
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

/** Embedding boyutu. Şema (vector(N)) bununla oluşturulur; S1 smoke testi gerçek değeri yazdırır. */
export function embedDim(): number {
  return Number(process.env.EMBED_DIM || 1536);
}
