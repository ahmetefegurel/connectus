/**
 * Alıcının serbest metnini (ör. "10000 tane A kalite mobilya tekeri istiyorum başım ağrımasın satıcıyla anlaşabileyim")
 * yapılandırılmış isteğe çevirir: ürün ailesi, adet, kalite, öncelikler → metrik ağırlıkları.
 *
 * Model yalnızca ÖNCELİK ETİKETLERİNİ seçer; etiketten ağırlığa geçiş burada sabittir ve açıklanabilir
 * (P2B Tüzüğü 2019/1150 m.5: ana sıralama parametreleri açıklanmalı). Model yoksa ya da hata verirse kurallı ayrıştırıcı çalışır.
 */
import { z } from "zod";
import { fold } from "../catalog/search-engine";
import { chatJson, type Llm } from "../ai/llm";
import type { Metric } from "./score";
import { FAMILIES, familyOf, type Family } from "./vocab";

export const PRIORITIES = {
  sorunsuz: { label: "Başım ağrımasın", rx: /basim agrimasin|bas agrisi|sorunsuz|sikinti cikmasin|derdi olmasin|garanti|guvenilir|iade istemem|temiz is|problem istemem/, w: { sorunsuz: 2.2, termin: 1, guven: 1.5, kapanis: 0.5 } },
  kalite: { label: "A kalite", rx: /a kalite|birinci sinif|1\. sinif|kaliteli|premium|kaliteden odun/, w: { sorunsuz: 1.5, fiyat: -0.4 } },
  fiyat: { label: "Uygun fiyat", rx: /ucuz|uygun fiyat|ekonomik|butce|fiyat onemli|en iyi fiyat|hesapli|pahali olmasin/, w: { fiyat: 2.2, esneklik: 0.8 } },
  pazarlik: { label: "Anlaşabileyim", rx: /anlasabil|anlasalim|anlasmak|pazarlik|esnek|konusabil|uzlas/, w: { esneklik: 1.6, kapanis: 1.2 } },
  acil: { label: "Acil", rx: /acil|hemen|bu hafta|yarin|hizli|gecikme|cabuk|ivedi|bekleyemem/, w: { hiz: 2, termin: 1.8 } },
  cozum: { label: "Çözüm üretsin", rx: /alternatif|muadil|cozum|yaratici|parca parca|bolerek|yoksa da olur/, w: { yaraticilik: 2.2 } },
  cesit: { label: "Tek yerden çok çeşit", rx: /cesit|her sey bir yerden|tek yerden|farkli urun|hepsini bir|toplu tedarik|tek satici/, w: { cesitlilik: 2.2 } },
  surekli: { label: "Uzun vadeli çalışma", rx: /surekli|devamli|uzun vade|yillik|duzenli|her ay/, w: { kapanis: 0.8, sorunsuz: 0.8, termin: 0.6 } },
} as const satisfies Record<string, { label: string; rx: RegExp; w: Partial<Record<Metric, number>> }>;
export type PriorityKey = keyof typeof PRIORITIES;
const PRIORITY_KEYS = Object.keys(PRIORITIES) as PriorityKey[];

export const BASE_WEIGHTS: Record<Metric, number> = {
  kapanis: 0.8,
  sorunsuz: 1,
  termin: 1,
  hiz: 0.6,
  esneklik: 0.4,
  yaraticilik: 0.4,
  cesitlilik: 0.15,
  buyukSiparis: 0.4,
  guven: 1,
  fiyat: 0.8,
};

export interface MatchIntent {
  text: string;
  family: Family | null;
  quantity: number | null;
  quality: "A" | null;
  priorities: PriorityKey[];
  weights: Record<Metric, number>;
  /** Kim çözdü: model mi kurallar mı */
  parsedBy: "model" | "kural";
}

const NUM_WORDS: Record<string, number> = { bir: 1, iki: 2, uc: 3, dort: 4, bes: 5, alti: 6, yedi: 7, sekiz: 8, dokuz: 9, on: 10, yirmi: 20, otuz: 30, elli: 50, yuz: 100 };

export function parseQuantity(text: string): number | null {
  const t = fold(text).replace(/(\d)\.(\d{3})\b/g, "$1$2").replace(/(\d)\.(\d{3})\b/g, "$1$2");
  const m = t.match(/(\d+(?:[.,]\d+)?)\s*(bin|k\b|milyon)?\s*(adet|tane|takim|parca|koli|metre|top|plaka)?/);
  const w = t.match(/\b(bir|iki|uc|dort|bes|alti|yedi|sekiz|dokuz|on|yirmi|otuz|elli|yuz)\s+(bin|yuz)\b/);
  if (m && m[1]) {
    let n = Number(m[1].replace(",", "."));
    if (m[2] === "bin" || m[2] === "k") n *= 1000;
    if (m[2] === "milyon") n *= 1_000_000;
    // "50 mm" gibi ölçüler adet değildir
    const after = t.slice((m.index ?? 0) + m[0].length, (m.index ?? 0) + m[0].length + 4);
    if (!m[2] && !m[3] && /^\s*(mm|cm|kg|n\b|dns|m\b)/.test(after)) return null;
    if (Number.isFinite(n) && n > 0) return Math.round(n);
  }
  if (w) return NUM_WORDS[w[1]!]! * (w[2] === "bin" ? 1000 : 100);
  return null;
}

export function weightsFor(priorities: PriorityKey[], quantity: number | null): Record<Metric, number> {
  const w = { ...BASE_WEIGHTS };
  for (const p of priorities) for (const [m, v] of Object.entries(PRIORITIES[p].w)) w[m as Metric] = Math.max(0, w[m as Metric] + (v as number));
  if (quantity && quantity >= 5000) w.buyukSiparis += 1.2;
  return w;
}

export function parseIntentRules(text: string): MatchIntent {
  const t = fold(text);
  const priorities = PRIORITY_KEYS.filter((k) => PRIORITIES[k].rx.test(t));
  const quantity = parseQuantity(text);
  return {
    text,
    family: familyOf(text),
    quantity,
    quality: PRIORITIES.kalite.rx.test(t) ? "A" : null,
    priorities,
    weights: weightsFor(priorities, quantity),
    parsedBy: "kural",
  };
}

export const matchIntentSchema = z.object({
  family: z.enum(FAMILIES).nullable(),
  quantity: z.number().int().positive().nullable(),
  quality: z.enum(["A"]).nullable(),
  priorities: z.array(z.enum(PRIORITY_KEYS as [PriorityKey, ...PriorityKey[]])).max(5),
});

const SYSTEM = `Sen bir B2B mobilya hırdavatı pazaryerinde alıcının isteğini ayrıştıran asistansın.
Alıcının yazdığı serbest metinden şunları çıkar ve YALNIZCA JSON döndür:
- family: ${FAMILIES.join(" | ")} ya da null (teker, ayak, menteşe, çekmece rayı, amortisör, kulp, vida/bağlantı, sünger, döşemelik kumaş, sunta/MDF/kenar bandı)
- quantity: toplam adet (ör. "10 bin" → 10000) ya da null
- quality: "A" (A kalite/birinci sınıf istiyorsa) ya da null
- priorities: aşağıdaki anahtarlardan alıcının gerçekten ima ettikleri:
${PRIORITY_KEYS.map((k) => `  ${k}: ${PRIORITIES[k].label}`).join("\n")}
Esnaf dilini yorumla: "başım ağrımasın" → sorunsuz; "satıcıyla anlaşabileyim" → pazarlik; "yoksa muadili de olur" → cozum.`;

export async function parseIntent(llm: Llm | null, text: string): Promise<MatchIntent> {
  const rules = parseIntentRules(text);
  // Test modunda (sahte model) kurallı ayrıştırıcı doğrudan kullanılır
  if (!llm || "isMock" in llm) return rules;
  try {
    const r = await chatJson(llm, matchIntentSchema, "match_intent", [
      { role: "system", content: SYSTEM },
      { role: "user", content: text },
    ]);
    const priorities = [...new Set(r.priorities)];
    const quantity = r.quantity ?? rules.quantity;
    return { text, family: r.family ?? rules.family, quantity, quality: r.quality ?? rules.quality, priorities, weights: weightsFor(priorities, quantity), parsedBy: "model" };
  } catch {
    return rules;
  }
}
