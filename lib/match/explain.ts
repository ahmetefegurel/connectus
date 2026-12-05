// "Neden uygun" gerekçeleri. Olgular koddan üretilir; model yalnızca cümleleştirir (görev: explain).
// Model düşerse olgular kalıp cümleyle birleştirilir.
import { EXPLAIN_PROMPT } from "@/lib/ai/prompts";
import { runStructured } from "@/lib/ai/run";
import { MatchExplanations } from "@/lib/ai/schemas";
import type { StepMeta } from "@/lib/ai/rfq";
import { fmt, monthlyDemand } from "./filters";
import { CERT_LABEL, type Manufacturer, type MatchRequest } from "./types";

export function matchFacts(req: MatchRequest, m: Manufacturer): string[] {
  const f = m.fields;
  const facts: string[] = [];
  const demand = monthlyDemand(req);
  if (f.aylik_kapasite && demand) {
    facts.push(`Aylık kapasite ${fmt(f.aylik_kapasite)} adet, talebin ${(f.aylik_kapasite / demand).toLocaleString("tr-TR", { maximumFractionDigits: 1 })} katı`);
  }
  const certs = (f.sertifikalar ?? []).filter((c) => req.certifications.includes(c));
  const verified = certs.filter((c) => m.verifiedDocs?.includes(c));
  const declaredOnly = certs.filter((c) => !m.verifiedDocs?.includes(c));
  if (verified.length) facts.push(`${verified.map((c) => CERT_LABEL[c]).join(", ")} belgesi AI kontrolünden geçti`);
  if (declaredOnly.length) facts.push(`${declaredOnly.map((c) => CERT_LABEL[c]).join(", ")} sertifikası beyan edilmiş`);
  if (f.termin_gun != null) facts.push(`Termin ${f.termin_gun} gün${req.leadTimeDays ? ` (talep ${req.leadTimeDays})` : ""}`);
  if (f.moq != null) facts.push(`Minimum sipariş ${fmt(f.moq)}`);
  if (f.ihracat_ulkeleri?.length) facts.push(`İhracat: ${f.ihracat_ulkeleri.join(", ")}`);
  facts.push(`${m.city}${m.district ? ` / ${m.district}` : ""}`);
  if (m.identityVerified) facts.push("Kimliği doğrulanmış");
  return facts;
}

export function templateSentence(facts: string[]): string {
  return facts.slice(0, 3).join(" · ");
}

export async function explainMatches(
  items: { id: string; facts: string[] }[],
  rfqSummary: string,
  refId?: string,
): Promise<{ sentences: Map<string, string>; meta: StepMeta }> {
  const fallback = new Map(items.map((i) => [i.id, templateSentence(i.facts)]));
  if (items.length === 0) return { sentences: fallback, meta: { source: "kural", error: "Eşleşme yok" } };
  try {
    const { output, meta } = await runStructured({
      task: "explain",
      schema: MatchExplanations,
      instructions: EXPLAIN_PROMPT.text,
      promptVersion: EXPLAIN_PROMPT.version,
      temperature: 0.3,
      prompt: `<talep>${rfqSummary}</talep>\n<ureticiler>\n${items
        .map((i) => `id=${i.id}\n- ${i.facts.join("\n- ")}`)
        .join("\n\n")}\n</ureticiler>`,
      logInput: { rfqSummary, count: items.length },
      refId,
    });
    const out = new Map(fallback);
    for (const a of output.aciklamalar) if (out.has(a.id) && a.cumle.trim()) out.set(a.id, a.cumle.trim());
    return { sentences: out, meta: { ...meta, source: "model" } };
  } catch (e) {
    return { sentences: fallback, meta: { source: "kural", error: (e as Error).message } };
  }
}
