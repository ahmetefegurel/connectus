// HS kodu önerisi: retrieval (pgvector, yoksa kelime eşleşmesi) → model yalnızca getirilen adaylar arasından seçer.
// Uydurulmuş kod şemadaki enum'a takılır; model düşerse retrieval sırası kullanılır.
import { db, toVector } from "@/lib/db";
import { embedOne } from "./embed";
import { HS_PROMPT } from "./prompts";
import { runStructured } from "./run";
import { hsPickSchema } from "./schemas";
import type { StepMeta } from "./rfq";

export type HsCandidate = { code: string; description: string; similarity: number };
export type HsPick = { code: string; description: string; confidence: number; reason: string };

export function formatHs(code: string): string {
  return `${code.slice(0, 4)}.${code.slice(4)}`;
}

/** Embedding ile en yakın k kod; embedding yoksa / alınamazsa kelime örtüşmesi. */
export async function retrieveHs(query: string, k = 8): Promise<{ candidates: HsCandidate[]; method: "vektor" | "kelime" }> {
  const sql = db();
  const [{ n }] = await sql<{ n: number }[]>`select count(*)::int as n from hs_codes where embedding is not null`;
  if (n > 0) {
    try {
      const v = toVector(await embedOne(query));
      const rows = await sql<{ code: string; description_tr: string; sim: number }[]>`
        select code, description_tr, 1 - (embedding <=> ${v}::vector) as sim
        from hs_codes where embedding is not null
        order by embedding <=> ${v}::vector limit ${k}`;
      return { candidates: rows.map((r) => ({ code: r.code, description: r.description_tr, similarity: Number(r.sim) })), method: "vektor" };
    } catch (e) {
      console.warn("[hs] vektör araması başarısız, kelime aramasına geçiliyor:", (e as Error).message);
    }
  }
  return { candidates: await keywordHs(query, k), method: "kelime" };
}

const STOP = new Set(["ve", "ile", "için", "bir", "adet", "basic", "baskılı", "kısa", "uzun"]);

/** Kelime kökü örtüşmesine göre sıralama (embedding olmadan çalışan yedek). */
async function keywordHs(query: string, k: number): Promise<HsCandidate[]> {
  const rows = await db()<{ code: string; description_tr: string }[]>`select code, description_tr from hs_codes`;
  const norm = (s: string) => s.toLocaleLowerCase("tr-TR").replace(/[^a-zçğıöşü0-9 ]/g, " ");
  const terms = norm(query).split(/\s+/).filter((w) => w.length > 2 && !STOP.has(w)).map((w) => w.slice(0, 5));
  const scored = rows.map((r) => {
    const words = norm(r.description_tr).split(/\s+/).map((w) => w.slice(0, 5));
    const hits = terms.filter((t) => words.includes(t)).length;
    // Açıklama doğrudan aranan ürünle başlıyorsa (ör. "Tişört, ...") küçük öncelik
    const lead = terms.includes(words[0]) ? 0.1 : 0;
    const sim = terms.length ? Math.min(1, hits / terms.length + lead) : 0;
    return { code: r.code, description: r.description_tr, similarity: Math.round(sim * 100) / 100 };
  });
  return scored.filter((s) => s.similarity > 0).sort((a, b) => b.similarity - a.similarity).slice(0, k);
}

export async function suggestHs(productText: string, refId?: string): Promise<{ picks: HsPick[]; candidates: HsCandidate[]; retrieval: "vektor" | "kelime"; meta: StepMeta }> {
  const { candidates, method } = await retrieveHs(productText);
  if (candidates.length === 0) {
    return { picks: [], candidates, retrieval: method, meta: { source: "kural", error: "Aday kod bulunamadı" } };
  }
  const byCode = new Map(candidates.map((c) => [c.code, c]));
  try {
    const { output, meta } = await runStructured({
      task: "hs",
      schema: hsPickSchema(candidates.map((c) => c.code)),
      instructions: HS_PROMPT.text,
      promptVersion: HS_PROMPT.version,
      prompt: `<urun>${productText}</urun>\n<adaylar>\n${candidates.map((c) => `${c.code}: ${c.description}`).join("\n")}\n</adaylar>`,
      logInput: { productText, candidates: candidates.map((c) => c.code) },
      refId,
    });
    const seen = new Set<string>();
    const picks = output.secimler
      .filter((s) => byCode.has(s.kod) && !seen.has(s.kod) && seen.add(s.kod))
      .slice(0, 3)
      .map((s) => ({
        code: s.kod,
        description: byCode.get(s.kod)!.description,
        confidence: Math.min(1, Math.max(0, s.guven)),
        reason: s.gerekce,
      }));
    if (picks.length) return { picks, candidates, retrieval: method, meta: { ...meta, source: "model" } };
    throw new Error("Model geçerli kod seçmedi");
  } catch (e) {
    const picks = candidates.slice(0, 3).map((c) => ({
      code: c.code,
      description: c.description,
      confidence: Math.round(c.similarity * 100) / 100,
      reason: "Benzerlik sırasına göre (model kullanılamadı)",
    }));
    return { picks, candidates, retrieval: method, meta: { source: "kural", error: (e as Error).message } };
  }
}
