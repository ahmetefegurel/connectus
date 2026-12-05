import { noteFallback } from "./context";
import { AiConsentRequiredError } from "../consent/gate";
import type { ChatRequest, ChatResponse, Llm } from "./llm";

/**
 * Muse önce, Claude yedek.
 *
 * Her istek önce birincil modele (Meta Muse Glimmer) gider. Hata verirse aynı istek yedek modele (Claude) gider
 * ve şeffaflık panelinde "yedek model" olarak işaretlenir. Kredi/yetki hatası (401/402/403, "credit",
 * "verification") birincil modeli 5 dakika devre dışı bırakır; bu sürede istekler doğrudan yedeğe gider ve demo
 * hızlı kalır.
 */
const BLOCK_MS = 5 * 60_000;

export class FallbackLlm implements Llm {
  readonly providerName: string;
  readonly model: string;
  readonly visionModel: string;
  readonly embeddingModel: string | null;
  private blockedUntil = 0;
  blockReason: string | null = null;

  constructor(
    readonly primary: Llm,
    readonly fallback: Llm,
  ) {
    this.providerName = `${primary.providerName} → ${fallback.providerName}`;
    this.model = primary.model;
    this.visionModel = primary.visionModel;
    this.embeddingModel = primary.embeddingModel ?? fallback.embeddingModel;
  }

  primaryBlocked(): string | null {
    return Date.now() < this.blockedUntil ? this.blockReason : null;
  }

  private noteError(e: unknown) {
    const err = e as { status?: number; message?: string };
    const msg = String(err?.message ?? e);
    const access =
      err?.status === 401 || err?.status === 402 || err?.status === 403 ||
      /credit|customer_verification|insufficient|invalid api key|unauthorized/i.test(msg);
    if (access) {
      this.blockedUntil = Date.now() + BLOCK_MS;
      this.blockReason = `${this.primary.providerName} erişimi yok: ${msg.slice(0, 140)}`;
    }
  }

  async chat(req: ChatRequest): Promise<ChatResponse> {
    if (!this.primaryBlocked()) {
      try {
        return await this.primary.chat(req);
      } catch (e) {
        if (e instanceof AiConsentRequiredError) throw e; // rıza yoksa yedek modele de gidilmez
        this.noteError(e);
      }
    }
    noteFallback();
    return this.fallback.chat(req);
  }

  async embed(texts: string[]): Promise<number[][] | null> {
    try {
      const r = await this.primary.embed(texts);
      if (r) return r;
    } catch {
      /* yedeğe düş */
    }
    return this.fallback.embed(texts);
  }
}
