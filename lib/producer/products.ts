// Üretici ürün tarifi → ayrı ürünler (Muse, yedeği virgül/"ve" ile bölme) → her biri için HS önerisi.
import { suggestHs, type HsPick } from "@/lib/ai/hs";
import { PRODUCT_SPLIT_PROMPT } from "@/lib/ai/prompts";
import type { StepMeta } from "@/lib/ai/rfq";
import { runStructured } from "@/lib/ai/run";
import { ProductSplit } from "@/lib/ai/schemas";
import { heuristicRfq } from "@/lib/rfq/heuristic";

export type ProductSuggestion = { description: string; query: string; picks: HsPick[]; hsMeta: StepMeta };

export function splitHeuristic(text: string): { tanim: string; hsArama: string }[] {
  const cleaned = text.replace(/(^|\s)(üretiyoruz|yapıyoruz|imal ediyoruz|çalışıyoruz|var)(?=[\s.,;!]|$)/giu, " ").trim();
  return cleaned
    .split(/,|;|\sve\s/iu)
    .map((s) => s.trim().replace(/\.$/, "").trim())
    .filter((s) => s.length > 2)
    .map((t) => ({ tanim: t.charAt(0).toLocaleUpperCase("tr-TR") + t.slice(1), hsArama: heuristicRfq(t).hsArama }));
}

export async function suggestProducts(text: string, orgId?: string): Promise<{ items: ProductSuggestion[]; splitMeta: StepMeta }> {
  let parts: { tanim: string; hsArama: string }[];
  let splitMeta: StepMeta;
  try {
    const r = await runStructured({
      task: "hs",
      schema: ProductSplit,
      instructions: PRODUCT_SPLIT_PROMPT.text,
      promptVersion: PRODUCT_SPLIT_PROMPT.version,
      prompt: `<tarif>${text}</tarif>`,
      logInput: { text },
      refId: orgId,
    });
    parts = r.output.urunler.slice(0, 6);
    splitMeta = { ...r.meta, source: "model" };
  } catch (e) {
    parts = splitHeuristic(text).slice(0, 6);
    splitMeta = { source: "kural", error: (e as Error).message };
  }
  const items = await Promise.all(
    parts.map(async (p) => {
      const hs = await suggestHs(`${p.hsArama}, ${p.tanim}`, orgId);
      return { description: p.tanim, query: p.hsArama, picks: hs.picks, hsMeta: hs.meta };
    }),
  );
  return { items, splitMeta };
}
