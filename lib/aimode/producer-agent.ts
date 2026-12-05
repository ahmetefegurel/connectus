// AI Mod (üretici): fırsatlar, profil ve güven, teklif asistanı. Muse Glimmer öncelikli, yedeği Claude, o da yoksa kural yolu.
import { tool } from "ai";
import { z } from "zod";
import { PRODUCER_AIMODE_PROMPT } from "@/lib/ai/prompts";
import { producerRfqs } from "@/lib/offers";
import { suggestOffer } from "./offer-suggest";
import { profileHealth } from "./profile-health";
import { runAgent, type AgentCall } from "./run-agent";
import { ndjsonStream, stepper, type Emit } from "./types";

export type ProducerTab = "auto" | "firsat" | "profil" | "teklif";

export function detectProducerIntent(text: string, tab: ProducerTab): Exclude<ProducerTab, "auto"> {
  if (tab !== "auto") return tab;
  const t = text.toLocaleLowerCase("tr-TR");
  if (/teklif|fiyat|kaç tl|kaç lira|termin ver|not yaz/.test(t)) return "teklif";
  if (/profil|güven|skor|eksik|belge|rozet|elen|neden çık|görün/.test(t)) return "profil";
  return "firsat";
}

function makeTools(orgId: string, emit: Emit, ctx: { rfqId?: string | null }) {
  const step = stepper(emit);
  return {
    async uygunTalepler() {
      const s = step("Sana uyan açık talepler taranıyor");
      const items = await producerRfqs(orgId);
      s.ok(`${items.length} talep · ${items.filter((i) => !i.myOffer).length} tanesine henüz teklif vermedin`);
      emit({ t: "card", kind: "producer_rfqs", data: items });
      if (items[0]) ctx.rfqId = items.find((i) => !i.myOffer)?.rfqId ?? items[0].rfqId;
      return items.slice(0, 6).map((i) => ({ rfqId: i.rfqId, urun: i.rfq.urun, miktar: i.rfq.miktar, termin: i.rfq.terminGun, eslesme: i.score, teklifVerildi: Boolean(i.myOffer), teklifSayisi: i.offerCount }));
    },
    async profilAnalizi() {
      const s = step("Profilin ve güven skorun inceleniyor");
      const h = await profileHealth(orgId);
      s.ok(`güven ${h.trustScore} → potansiyel ${h.potential} · ${h.actions.length} öneri`);
      emit({ t: "card", kind: "profile_health", data: h });
      return { guven: h.trustScore, potansiyel: h.potential, yayinda: h.published, adimlar: h.actions.map((a) => ({ adim: a.title, puan: a.gain })), elenmeNedenleri: h.rejections, son30Gun: h.recentRfqs };
    },
    async teklifOnerisi(rfqId?: string | null) {
      const s = step("Teklif için piyasa aralığı ve termin hesaplanıyor");
      try {
        const o = await suggestOffer(orgId, rfqId || ctx.rfqId);
        ctx.rfqId = o.rfqId;
        s.ok(o.band ? `benzer işlerde ${o.band.min}-${o.band.max} TL (${o.band.n} teklif, anonim)` : "piyasa verisi yok");
        emit({ t: "card", kind: "offer_suggestion", data: o });
        return { urun: o.rfq.urun, miktar: o.rfq.miktar, piyasaAraligi: o.band, hedefFiyat: o.targetPrice, onerilenAralik: o.suggested, termin: o.leadNote, kapasite: o.capacityNote, notTaslagi: o.draftNote, dahaOnceVerilen: o.alreadyOffered };
      } catch (e) {
        s.err((e as Error).message);
        throw e;
      }
    },
  };
}

export function producerAiModeTurn(orgId: string, text: string, tab: ProducerTab, ctxIn: { rfqId?: string | null }): ReadableStream<Uint8Array> {
  return ndjsonStream(async (emit) => {
    const ctx = { ...ctxIn };
    const tools = makeTools(orgId, emit, ctx);
    const t0 = performance.now();
    const calls: AgentCall[] = [];
    const r = await runAgent({
      task: "aimode",
      promptVersion: PRODUCER_AIMODE_PROMPT.version,
      instructions: PRODUCER_AIMODE_PROMPT.text,
      userContent: `<uretici>${text}</uretici>`,
      calls,
      emit,
      logInput: { text, tab, rol: "uretici" },
      refId: orgId,
      tools: {
        uygun_talepler: tool({
          description: "Üreticinin eşleştiği açık alıcı taleplerini getirir.",
          inputSchema: z.object({}),
          execute: async () => {
            calls.push({ name: "uygun_talepler", input: {} });
            return tools.uygunTalepler();
          },
        }),
        profil_analizi: tool({
          description: "Güven skorunu artıracak adımları ve elenme nedenlerini getirir.",
          inputSchema: z.object({}),
          execute: async () => {
            calls.push({ name: "profil_analizi", input: {} });
            return tools.profilAnalizi();
          },
        }),
        teklif_onerisi: tool({
          description: "Bir talep için fiyat aralığı, termin değerlendirmesi ve teklif notu taslağı getirir.",
          inputSchema: z.object({ rfqId: z.string().optional().describe("Boşsa teklif verilmemiş en yeni talep") }),
          execute: async ({ rfqId }) => {
            calls.push({ name: "teklif_onerisi", input: { rfqId } });
            return tools.teklifOnerisi(rfqId);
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
        await ruleTurn(detectProducerIntent(text, tab), tools, emit);
      } catch (e) {
        emit({ t: "error", message: (e as Error).message });
      }
    }
    emit({ t: "done", mode: "kural", latencyMs: Math.round(performance.now() - t0), error: r.error });
  });
}

async function ruleTurn(intent: Exclude<ProducerTab, "auto">, tools: ReturnType<typeof makeTools>, emit: Emit) {
  if (intent === "firsat") {
    const items = await tools.uygunTalepler();
    const open = items.filter((i) => !i.teklifVerildi);
    emit({
      t: "text",
      v: items.length
        ? `Size uyan ${items.length} talep var${open.length ? `, ${open.length} tanesine henüz teklif vermediniz` : ""}. ${open[0] ? `En yenisi: ${open[0].miktar?.toLocaleString("tr-TR") ?? ""} adet ${open[0].urun}. “Bu talebe hangi fiyatı vereyim?” diye sorabilirsiniz.` : "Tekliflerinizin durumunu Talepler sayfasından izleyebilirsiniz."}`
        : "Şu an size uyan açık talep yok. Profilinizi güçlendirmek için “Güven skorumu nasıl artırırım?” diye sorabilirsiniz.",
    });
  } else if (intent === "profil") {
    const h = await tools.profilAnalizi();
    const top = h.adimlar.find((a) => a.puan > 0);
    emit({
      t: "text",
      v: `Güven skorunuz ${h.guven}. ${top ? `En çok puanı “${top.adim}” getirir (+${top.puan}). Önerilerin hepsini yaparsanız ${h.potansiyel}'e çıkabilirsiniz.` : "Puan getiren eksik adım kalmadı; rozetler için kapasite raporu yükleyebilirsiniz."}${h.elenmeNedenleri[0] ? ` Son 30 günde en sık elenme nedeniniz: “${h.elenmeNedenleri[0].reason}”.` : ""}`,
    });
  } else {
    const o = await tools.teklifOnerisi();
    emit({
      t: "text",
      v: `${o.onerilenAralik ? `Bu talep için ${o.onerilenAralik.low}-${o.onerilenAralik.high} TL aralığı makul görünüyor${o.piyasaAraligi ? ` (benzer işlerde ${o.piyasaAraligi.min}-${o.piyasaAraligi.max} TL)` : ""}; maliyetinize göre karar verin.` : "Bu ürün grubunda piyasa verisi yok; maliyetinize göre fiyat verin."} ${o.termin} Not taslağını teklif formuna kopyalayabilirsiniz.`,
    });
  }
}
