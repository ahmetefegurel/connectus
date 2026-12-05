// Eşleştirme motoru: satıcıları yükle → sert filtre (okunur ret nedenleri) → S skoru → gerekçe cümleleri.
// Karar kodda; model yalnızca gerekçeyi cümleleştirir (Muse önce, yoksa kalıp cümle).
import { z } from "zod";
import type { rfqs } from "../../db/schema";
import type { DbOrTx } from "../../lib/core";
import { chatJson, type Llm } from "../ai/llm";
import { withAi } from "../ai/run";
import { fmt, monthlyDemand, checkFilters } from "./filters";
import { loadSellers, type LoadedSeller } from "./load";
import { scoreMatch, type ScoreComponents } from "./score";
import { CERT_LABEL, type CertCode, type Manufacturer, type MatchRequest } from "./types";

export type MatchResult = {
  orgId: string;
  name: string;
  city: string;
  district: string | null;
  score: number;
  components: ScoreComponents;
  trustScore: number;
  identityVerified: boolean;
  manufacturerBadge: boolean;
  certifications: string[];
  verifiedDocs: string[];
  products: string[];
  facts: string[];
  why: string;
};
export type RejectedResult = { orgId: string; name: string; city: string; reasons: string[] };

type RfqRow = typeof rfqs.$inferSelect;

export function rfqToRequest(r: Pick<RfqRow, "hs6" | "categoryId" | "quantity" | "unit" | "deliveryCity" | "neededBy" | "specs" | "createdAt">): MatchRequest {
  const lead =
    r.specs?.leadTimeDays ??
    (r.neededBy ? Math.max(1, Math.round((+new Date(r.neededBy) - +new Date(r.createdAt ?? Date.now())) / 86_400_000)) : null);
  return {
    hs6: r.hs6 ? [r.hs6] : [],
    categoryId: r.categoryId,
    quantity: r.quantity,
    unit: r.unit,
    period: r.specs?.period ?? "tek_seferlik",
    certifications: (r.specs?.certifications ?? []) as CertCode[],
    deliveryCity: r.deliveryCity,
    leadTimeDays: lead,
  };
}

export function rfqText(r: Pick<RfqRow, "title" | "description">) {
  return [r.title, r.description].filter(Boolean).join(". ");
}

export function matchFacts(req: MatchRequest, m: Manufacturer): string[] {
  const f = m.fields;
  const facts: string[] = [];
  const demand = monthlyDemand(req);
  if (f.aylik_kapasite && demand) {
    facts.push(`Aylık kapasite ${fmt(f.aylik_kapasite)}, talebin ${(f.aylik_kapasite / demand).toLocaleString("tr-TR", { maximumFractionDigits: 1 })} katı`);
  } else if (!f.aylik_kapasite) facts.push("Kapasite beyan edilmemiş");
  const certs = (f.sertifikalar ?? []).filter((c) => req.certifications.includes(c));
  const verified = certs.filter((c) => m.verifiedDocs?.includes(c));
  const declaredOnly = certs.filter((c) => !m.verifiedDocs?.includes(c));
  if (verified.length) facts.push(`${verified.map((c) => CERT_LABEL[c]).join(", ")} belgesi AI kontrolünden geçti`);
  if (declaredOnly.length) facts.push(`${declaredOnly.map((c) => CERT_LABEL[c]).join(", ")} beyan edilmiş (belge yok)`);
  if (f.termin_gun != null) facts.push(`Termin ${f.termin_gun} gün${req.leadTimeDays ? ` (talep ${req.leadTimeDays})` : ""}`);
  if (f.moq != null) facts.push(`Minimum sipariş ${fmt(f.moq)}`);
  if (f.ihracat_ulkeleri?.length) facts.push(`İhracat: ${f.ihracat_ulkeleri.join(", ")}`);
  facts.push(`${m.city}${m.district ? ` / ${m.district}` : ""}`);
  if (m.identityVerified) facts.push("Firma doğrulanmış");
  return facts;
}

const explainSchema = z.object({ aciklamalar: z.array(z.object({ id: z.string(), cumle: z.string().max(240) })) });
const EXPLAIN_SYSTEM = `Mobilya ve hırdavat B2B pazar yerinde bir alıcı talebine eşleşen üreticiler için, her üreticiye tek kısa Türkçe cümleyle
"neden uygun" gerekçesi yaz. YALNIZCA verilen olguları kullan, sayı uydurma, abartı sıfat kullanma. Belgesi olmayan sertifikayı
"belgeli" diye yazma. Cümle 25 kelimeyi geçmesin.`;

const explainCache = new Map<string, Map<string, string>>();

async function explain(db: DbOrTx, llm: Llm | null, orgId: string | null, key: string, summary: string, items: { id: string; facts: string[] }[]) {
  const fallback = new Map(items.map((i) => [i.id, i.facts.slice(0, 3).join(" · ")]));
  if (!items.length) return { sentences: fallback, source: "kural" as const };
  const hit = explainCache.get(key);
  if (hit) return { sentences: hit, source: "model" as const };
  const { result, source } = await withAi(db, llm, "MATCH_EXPLAIN", orgId, {
    input: { summary, ids: items.map((i) => i.id) },
    model: async (m) => {
      const out = await chatJson(m, explainSchema, "match_explain", [
        { role: "system", content: EXPLAIN_SYSTEM },
        { role: "user", content: `<talep>${summary}</talep>\n<ureticiler>\n${items.map((i) => `id=${i.id}\n- ${i.facts.join("\n- ")}`).join("\n\n")}\n</ureticiler>` },
      ]);
      const map = new Map(fallback);
      for (const a of out.aciklamalar) if (map.has(a.id) && a.cumle.trim()) map.set(a.id, a.cumle.trim());
      return map;
    },
    rule: () => fallback,
  });
  if (source === "model") explainCache.set(key, result);
  return { sentences: result, source };
}

export interface RankOptions {
  /** Gerekçe cümleleri (model) istenmiyorsa false: satıcı listesi gibi toplu ekranlar */
  explain?: boolean;
  limit?: number;
  onlyOrgIds?: string[];
  excludeOrgIds?: string[];
  cacheKey?: string;
}

export async function rankSellers(db: DbOrTx, llm: Llm | null, orgId: string | null, req: MatchRequest, text: string, opts: RankOptions = {}) {
  const sellers: LoadedSeller[] = (await loadSellers(db, { onlyOrgIds: opts.onlyOrgIds, queryText: text })).filter(
    (s) => !opts.excludeOrgIds?.includes(s.m.orgId),
  );
  const passed: { s: LoadedSeller; score: number; components: ScoreComponents; facts: string[] }[] = [];
  const rejected: RejectedResult[] = [];
  for (const s of sellers) {
    const f = checkFilters(req, s.m);
    if (!f.pass) {
      rejected.push({ orgId: s.m.orgId, name: s.m.name, city: s.m.city, reasons: f.reasons });
      continue;
    }
    const { score, components } = scoreMatch(req, s.m);
    passed.push({ s, score, components, facts: matchFacts(req, s.m) });
  }
  passed.sort((a, b) => b.score - a.score);
  // Ürün grubu tutmayanları sona at: alıcı için en bilgilendirici elenenler (kapasite, belge…) başta
  const productMiss = (r: RejectedResult) => /Ürün grubu|kategoride/.test(r.reasons[0] ?? "");
  rejected.sort((a, b) => Number(productMiss(a)) - Number(productMiss(b)));

  const top = passed.slice(0, opts.limit ?? 8);
  const summary = text;
  const { sentences, source } =
    opts.explain === false
      ? { sentences: new Map(top.map((p) => [p.s.m.orgId, p.facts.slice(0, 3).join(" · ")])), source: "kural" as const }
      : await explain(db, llm, orgId, `${opts.cacheKey ?? text}|${top.map((p) => `${p.s.m.orgId}:${p.score}`).join(",")}`, summary, top.map((p) => ({ id: p.s.m.orgId, facts: p.facts })));

  const matches: MatchResult[] = top.map((p) => ({
    orgId: p.s.m.orgId,
    name: p.s.m.name,
    city: p.s.m.city,
    district: p.s.m.district ?? null,
    score: p.score,
    components: p.components,
    trustScore: p.s.m.trustScore,
    identityVerified: p.s.m.identityVerified,
    manufacturerBadge: Boolean(p.s.m.manufacturerBadge),
    certifications: p.s.m.fields.sertifikalar ?? [],
    verifiedDocs: p.s.m.verifiedDocs ?? [],
    products: p.s.m.products.map((x) => x.description).slice(0, 4),
    facts: p.facts,
    why: sentences.get(p.s.m.orgId) ?? p.facts.slice(0, 3).join(" · "),
  }));
  return { matches, rejected, passedCount: passed.length, explainSource: source, sellers };
}

/** Tek satıcının bir talebe uygunluğu (satıcının talep listesi için, model çağırmaz). */
export function fitFor(req: MatchRequest, s: LoadedSeller) {
  const f = checkFilters(req, s.m);
  if (!f.pass) return { pass: false as const, score: null, reasons: f.reasons, facts: [] as string[] };
  const { score, components } = scoreMatch(req, s.m);
  return { pass: true as const, score, components, reasons: [] as string[], facts: matchFacts(req, s.m).slice(0, 3) };
}
