import { z } from "zod";
import { hsCodes } from "../../db/schema";
import type { Db } from "../../db/client";
import type { DbOrTx } from "../../lib/core";
import { chatJson, type Llm } from "../ai/llm";
import { withAi } from "../ai/run";
import HS from "./hs-codes.json";

/**
 * HS kodu (Armonize Sistem, 6 hane): gümrükte ürünün uluslararası kimliği. GTİP bunun Türkiye'ye özgü 12 haneli
 * uzantısıdır. Eşleştirmede "ürün grubu" filtresi HS'nin ilk 4 hanesine bakar: sandalye talebine vida üreticisi gelmez.
 *
 * Akış: kelime araması aday kodları getirir → model yalnızca bu adaylar arasından seçer (uydurulmuş kod şemaya takılır)
 * → model yoksa benzerlik sırası kullanılır.
 */
export interface HsEntry {
  code: string;
  title: string;
  chapter: string;
  keywords: string[];
}
export interface HsCandidate {
  code: string;
  title: string;
  similarity: number;
}
export interface HsPick extends HsCandidate {
  confidence: number;
  reason: string;
}

export const HS_TABLE = HS as HsEntry[];
const BY_CODE = new Map(HS_TABLE.map((h) => [h.code, h]));

export const formatHs = (code: string) => `${code.slice(0, 4)}.${code.slice(4)}`;
export const hsTitle = (code: string | null | undefined) => (code ? (BY_CODE.get(code)?.title ?? null) : null);

const STOP = new Set(["ve", "ile", "için", "bir", "adet", "toptan", "model", "yeni", "kalite", "takım", "set", "renk", "ölçü", "ebat", "mobilya"]);
const norm = (s: string) =>
  s
    .toLocaleLowerCase("tr-TR")
    .replace(/[^a-zçğıöşü0-9 ]/g, " ")
    .split(/\s+/)
    .filter(Boolean);
const stem = (w: string) => w.slice(0, 5);

const INDEX = HS_TABLE.map((h) => ({ h, words: new Set([...norm(h.title), ...h.keywords.flatMap(norm)].map(stem)), lead: stem(norm(h.title)[0] ?? "") }));

/** Kelime kökü örtüşmesi (embedding gerektirmez, demo bilgisayarında da aynı sonucu verir). */
export function keywordHs(query: string, k = 8): HsCandidate[] {
  const all = norm(query).filter((w) => w.length > 2 && !STOP.has(w) && !/\d/.test(w));
  const terms = [...new Set(all.map(stem))];
  if (!terms.length) return [];
  return INDEX.map(({ h, words, lead }) => {
    const hits = terms.filter((t) => words.has(t)).length;
    const bonus = terms.includes(lead) ? 0.1 : 0;
        const sim = hits ? Math.min(1, hits / terms.length + bonus) : 0;
    return { code: h.code, title: h.title, similarity: Math.round(sim * 100) / 100 };
  })
    .filter((c) => c.similarity > 0)
    .sort((a, b) => b.similarity - a.similarity || a.code.localeCompare(b.code))
    .slice(0, k);
}

/** Ürün başlığından tek HS tahmini (ürünlerde hs6 boşsa eşleştirme bunu kullanır). */
export function guessHs(title: string): string | null {
  const [top] = keywordHs(title, 1);
  return top && top.similarity >= 0.5 ? top.code : null;
}

export async function seedHsCodes(db: Db) {
  await db.insert(hsCodes).values(HS_TABLE).onConflictDoNothing();
}

const HS_SYSTEM = `Sen bir gümrük sınıflandırma uzmanısın. Verilen ürün tanımı için, YALNIZCA verilen aday HS kodları arasından en uygun 1-3 kodu seç.
- Bitmiş mobilya talebinde levha/aksam kodu seçme (ör. sandalye → 9401, aksamı değil). Malzemeye (ahşap/metal/plastik),
  döşemeli olup olmadığına ve kullanım yerine (büro, mutfak, yatak odası) dikkat et.
- Hırdavatta ürün tipini esas al: vida/cıvata 7318, kilit 8301, menteşe/kulp/ray 8302, el aletleri 82, elektrikli el aletleri 8467.
- Emin değilsen güveni düşük ver. Gerekçe tek kısa Türkçe cümle.`;

export async function suggestHs(db: DbOrTx, llm: Llm | null, orgId: string | null, productText: string) {
  const candidates = keywordHs(productText);
  if (!candidates.length) return { picks: [] as HsPick[], candidates, source: "kural" as const };
  const codes = candidates.map((c) => c.code) as [string, ...string[]];
  const byCode = new Map(candidates.map((c) => [c.code, c]));
  const schema = z.object({
    secimler: z.array(z.object({ kod: z.enum(codes), guven: z.number().min(0).max(1), gerekce: z.string().max(200) })).min(1).max(3),
  });
  const { result, source } = await withAi(db, llm, "HS_SUGGEST", orgId, {
    input: { productText, candidates: codes },
    model: async (m) => {
      const out = await chatJson(m, schema, "hs_pick", [
        { role: "system", content: HS_SYSTEM },
        { role: "user", content: `<urun>${productText}</urun>\n<adaylar>\n${candidates.map((c) => `${c.code}: ${c.title}`).join("\n")}\n</adaylar>` },
      ]);
      const seen = new Set<string>();
      const picks = out.secimler
        .filter((s) => byCode.has(s.kod) && !seen.has(s.kod) && seen.add(s.kod))
        .map((s) => ({ ...byCode.get(s.kod)!, confidence: s.guven, reason: s.gerekce }));
      if (!picks.length) throw new Error("Model geçerli kod seçmedi");
      return picks;
    },
    rule: () =>
      candidates.slice(0, 3).map((c) => ({ ...c, confidence: c.similarity, reason: "Kelime benzerliğine göre (model kullanılmadı)" })),
  });
  return { picks: result, candidates, source };
}
