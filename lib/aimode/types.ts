// AI Mod olay ve kart tipleri (alıcı ve üretici ajanları ortak kullanır; istemci tarafı da bunları okur).
import type { HsPick } from "@/lib/ai/hs";
import type { Rfq } from "@/lib/ai/schemas";
import type { MatchResult } from "@/lib/match/engine";
import type { ProducerRfq } from "@/lib/offers";
import type { ComparisonResult } from "./compare";
import type { OfferSuggestion } from "./offer-suggest";
import type { ProfileHealth } from "./profile-health";

export type MatchesCardData = {
  rfqId: string;
  rfq: Rfq;
  hs: HsPick[];
  matches: Pick<MatchResult, "orgId" | "name" | "city" | "score" | "trustScore" | "why" | "verifiedDocs">[];
  rejectedCount: number;
  rejectedTop: { name: string; reasons: string[] }[];
};

export type AiCard =
  | { kind: "matches"; data: MatchesCardData }
  | { kind: "comparison"; data: ComparisonResult }
  | { kind: "producer_rfqs"; data: ProducerRfq[] }
  | { kind: "profile_health"; data: ProfileHealth }
  | { kind: "offer_suggestion"; data: OfferSuggestion };

export type AiEvent =
  | { t: "step"; id: string; label: string; status: "run" | "ok" | "err"; detail?: string }
  | { t: "text"; v: string }
  | ({ t: "card" } & AiCard)
  | { t: "context"; rfqId: string }
  | { t: "done"; mode: "model" | "kural"; model?: string; latencyMs: number; error?: string }
  | { t: "error"; message: string };

export type Emit = (e: AiEvent) => void;

/** Adım yardımcı: "çalışıyor" yayınlar, ok/err ile kapatır. */
export function stepper(emit: Emit) {
  let n = 0;
  return (label: string) => {
    const id = `s${++n}`;
    emit({ t: "step", id, label, status: "run" });
    return {
      ok: (detail?: string) => emit({ t: "step", id, label, status: "ok", detail }),
      err: (detail: string) => emit({ t: "step", id, label, status: "err", detail }),
    };
  };
}

export function ndjsonStream(run: (emit: Emit) => Promise<void>): ReadableStream<Uint8Array> {
  const enc = new TextEncoder();
  return new ReadableStream({
    async start(controller) {
      const emit: Emit = (e) => controller.enqueue(enc.encode(JSON.stringify(e) + "\n"));
      try {
        await run(emit);
      } catch (e) {
        emit({ t: "error", message: (e as Error).message });
      }
      controller.close();
    },
  });
}
