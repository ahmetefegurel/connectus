// AI Mod (alıcı): tek cümleyle ister, ajan araçlarla işi yapar. NDJSON olay akışı.
// Muse Glimmer araçları kendisi seçer (tool calling); düşerse Claude; model yoksa sekmeye/anahtar kelimeye göre
// aynı araçlar sırayla çalışır ve özet kalıp metinle yazılır.
import { tool } from "ai";
import { z } from "zod";
import { AIMODE_PROMPT } from "@/lib/ai/prompts";
import type { StepMeta } from "@/lib/ai/rfq";
import { runRfqPipeline } from "@/lib/rfq/pipeline";
import { compareSuppliers } from "./compare";
import { runAgent, type AgentCall } from "./run-agent";
import { ndjsonStream, stepper, type Emit } from "./types";

export type AiModeTab = "auto" | "kaynak" | "denetim" | "pazarlik";
export type { AiEvent as AiModeEvent, MatchesCardData as MatchesCard } from "./types";

type Ctx = { rfqId?: string | null };

function src(m: StepMeta) {
  return m.source === "model" ? (m.model.includes("muse") ? "Muse Glimmer" : "Claude") : "kural yedeği";
}

/** Araçlar: hem ajan hem kural yolu bunları çağırır; adımları ve kartları kendileri yayınlar. */
function makeTools(emit: Emit, ctx: Ctx) {
  const step = stepper(emit);
  return {
    async kaynakBul(talep: string) {
      const s = step("Talep yapılandırılıyor, üreticiler taranıyor");
      try {
        const r = await runRfqPipeline(talep);
        ctx.rfqId = r.rfqId;
        emit({ t: "context", rfqId: r.rfqId });
        s.ok(`${r.matches.length} uygun · ${r.rejected.length} elendi · ayrıştırma: ${src(r.steps.rfq)}`);
        emit({
          t: "card",
          kind: "matches",
          data: {
            rfqId: r.rfqId,
            rfq: r.rfq,
            hs: r.hs.picks,
            matches: r.matches.slice(0, 6).map((m) => ({ orgId: m.orgId, name: m.name, city: m.city, score: m.score, trustScore: m.trustScore, why: m.why, verifiedDocs: m.verifiedDocs })),
            rejectedCount: r.rejected.length,
            rejectedTop: r.rejected.slice(0, 4).map((x) => ({ name: x.name, reasons: x.reasons })),
          },
        });
        return {
          rfqId: r.rfqId,
          talep: r.rfq,
          hs: r.hs.picks[0]?.code ?? null,
          uygun: r.matches.slice(0, 6).map((m) => ({ id: m.orgId, ad: m.name, sehir: m.city, eslesme: m.score, guven: m.trustScore })),
          elenen_sayisi: r.rejected.length,
        };
      } catch (e) {
        s.err((e as Error).message);
        throw e;
      }
    },

    async karsilastir(rfqId?: string | null, orgIds?: string[], limit = 3) {
      const id = rfqId || ctx.rfqId;
      if (!id) throw new Error("Önce bir talep oluşturulmalı (kaynak_bul)");
      const s = step("Üreticiler yan yana karşılaştırılıyor");
      try {
        const c = await compareSuppliers(id, orgIds, limit);
        s.ok(`${c.rows.length} üretici · tavsiye: ${src(c.meta)}`);
        emit({ t: "card", kind: "comparison", data: c });
        const best = c.rows.find((r) => r.id === c.report.oneri.id);
        return { ozet: c.report.ozet, oneri: best?.name ?? null, gerekce: c.report.oneri.gerekce };
      } catch (e) {
        s.err((e as Error).message);
        throw e;
      }
    },
  };
}

/** Kural yolu için niyet: sekme seçiliyse o, değilse anahtar kelime. */
export function detectIntent(text: string, tab: AiModeTab): Exclude<AiModeTab, "auto"> {
  if (tab !== "auto") return tab;
  const t = text.toLocaleLowerCase("tr-TR");
  if (/pazarl|teklif iste|hedef fiyat|indirim|fiyat iste|teklif topla/.test(t)) return "pazarlik";
  if (/denetle|güvenil|incele|karşılar mı|uygun mu|risk|araştır/.test(t)) return "denetim";
  return "kaynak";
}

/** "ilk ikisini", "ilk 4 üretici" → karşılaştırılacak sayı (2-5); bulunamazsa 3. */
export function compareCount(text: string): number {
  const t = text.toLocaleLowerCase("tr-TR");
  const words: Record<string, number> = { iki: 2, üç: 3, dört: 4, beş: 5 };
  const m = t.match(/ilk\s*(\d|iki|üç|dört|beş)/) ?? t.match(/\b(iki|üç|dört|beş)(si|sini|ünü|ini)\b/);
  if (!m) return 3;
  const n = /\d/.test(m[1]) ? Number(m[1]) : words[m[1]];
  return Math.min(5, Math.max(2, n || 3));
}

const wantsNewSearch = (text: string) =>
  /\d{3,}|\d+\s*(bin|adet|gün|hafta)|adet|tişört|polo|sweat|gömlek|pantolon|havlu|nevresim|eşofman|elbise|bebek|kumaş/i.test(text);

export function aiModeTurn(text: string, tab: AiModeTab, ctxIn: Ctx): ReadableStream<Uint8Array> {
  return ndjsonStream(async (emit) => {
    const ctx: Ctx = { ...ctxIn };
    const tools = makeTools(emit, ctx);
    const t0 = performance.now();
    const intent = detectIntent(text, tab);

    if (intent !== "kaynak") {
      emit({ t: "text", v: intent === "denetim" ? "Tedarikçi denetimi bir sonraki sürümde geliyor." : "AI pazarlık bir sonraki sürümde geliyor." });
      emit({ t: "done", mode: "kural", latencyMs: 0 });
      return;
    }

    const calls: AgentCall[] = [];
    const r = await runAgent({
      task: "aimode",
      promptVersion: AIMODE_PROMPT.version,
      instructions: `${AIMODE_PROMPT.text}\n\nBağlam: ${ctx.rfqId ? `mevcut rfqId=${ctx.rfqId}` : "henüz talep yok"}.`,
      userContent: `<alici>${text}</alici>`,
      calls,
      emit,
      logInput: { text, tab, rol: "alici" },
      tools: {
        kaynak_bul: tool({
          description: "Alıcının ürün talebini yapılandırır, üreticileri filtreler ve puanlar; uygun üreticileri döndürür.",
          inputSchema: z.object({ talep: z.string().describe("Alıcının talebi, kendi cümlesiyle") }),
          execute: async ({ talep }) => {
            calls.push({ name: "kaynak_bul", input: { talep } });
            return tools.kaynakBul(talep);
          },
        }),
        karsilastir: tool({
          description: "Bir talebin en iyi üreticilerini yan yana karşılaştırır ve tavsiye üretir.",
          inputSchema: z.object({
            rfqId: z.string().optional().describe("Boşsa bağlamdaki talep kullanılır"),
            ureticiIdleri: z.array(z.string()).optional().describe("Boşsa en iyi 3 üretici"),
          }),
          execute: async ({ rfqId, ureticiIdleri }) => {
            calls.push({ name: "karsilastir", input: { rfqId, ureticiIdleri } });
            return tools.karsilastir(rfqId, ureticiIdleri);
          },
        }),
      },
    });

    if (r.ok) {
      emit({ t: "done", mode: "model", model: r.model, latencyMs: Math.round(performance.now() - t0) });
      return;
    }
    if (calls.length === 0) {
      try {
        await ruleSourcing(text, ctx, tools, emit);
      } catch (e) {
        emit({ t: "error", message: (e as Error).message });
      }
    }
    emit({ t: "done", mode: "kural", latencyMs: Math.round(performance.now() - t0), error: r.error });
  });
}

async function ruleSourcing(text: string, ctx: Ctx, tools: ReturnType<typeof makeTools>, emit: Emit) {
  let matchCount = 0;
  if (!ctx.rfqId || wantsNewSearch(text)) {
    const r = await tools.kaynakBul(text);
    matchCount = r.uygun.length;
  } else matchCount = 2;
  if (matchCount >= 2) {
    const c = await tools.karsilastir(ctx.rfqId, undefined, compareCount(text));
    emit({
      t: "text",
      v: `${c.ozet} Önerim: ${c.oneri}. ${c.gerekce} İstersen bir üreticiyi "denetle" diyerek inceleyebilir ya da hedef fiyat verip teklif isteyebilirsin.`,
    });
  } else if (matchCount === 1) {
    emit({ t: "text", v: "Bu talebe uyan tek bir üretici var; karşılaştırma için şartları (miktar, termin, sertifika) biraz gevşetmeyi deneyebilirsin." });
  } else {
    emit({ t: "text", v: "Bu talebe uyan üretici bulunamadı. Elenenlerin nedenlerine bakıp şartları gevşetebilirsin." });
  }
}
