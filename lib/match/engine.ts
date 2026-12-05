// Eşleştirme motoru: yayındaki üreticileri yükle → sert filtre → (varsa) pgvector benzerliği → S skoru →
// gerekçe cümleleri → matches tablosuna yaz. Karar kodda; model yalnızca gerekçeyi cümleleştirir.
import { db, toVector } from "@/lib/db";
import type { StepMeta } from "@/lib/ai/rfq";
import { explainMatches, matchFacts } from "./explain";
import { checkFilters } from "./filters";
import { scoreMatch, type ScoreComponents } from "./score";
import type { Manufacturer, ManufacturerFields, MatchRequest } from "./types";

export type MatchResult = {
  orgId: string;
  name: string;
  city: string;
  district: string | null;
  score: number;
  components: ScoreComponents;
  trustScore: number;
  identityVerified: boolean;
  certifications: string[];
  /** Belgesi tutarlılık kurallarından geçen türler (OEKO_TEX, KAPASITE_RAPORU…) */
  verifiedDocs: string[];
  products: string[];
  facts: string[];
  why: string;
};
export type RejectedResult = { orgId: string; name: string; city: string; reasons: string[] };

type Row = {
  org_id: string;
  name: string;
  city: string;
  district: string | null;
  identity_status: string;
  fields: ManufacturerFields;
  trust_score: number;
  sim: number | null;
  products: { description: string; hs6: string | null }[] | null;
  verified_docs: string[] | null;
};

export async function loadManufacturers(rfqEmbedding: number[] | null): Promise<Manufacturer[]> {
  const sql = db();
  const v = rfqEmbedding ? toVector(rfqEmbedding) : null;
  const rows = await sql<Row[]>`
    select o.id as org_id, o.name, o.city, o.district, o.identity_status,
           mp.fields, mp.trust_score,
           ${v ? sql`case when mp.embedding is null then null else 1 - (mp.embedding <=> ${v}::vector) end` : sql`null::float8`} as sim,
           (select json_agg(json_build_object('description', p.description, 'hs6', p.hs6)) from products p where p.org_id = o.id) as products,
           (select array_agg(distinct d.extract->>'docType') from documents d
             where d.org_id = o.id and d.status in ('ai_kontrol', 'onayli') and d.consistency->>'verdict' = 'tutarli') as verified_docs
    from organizations o
    join manufacturer_profiles mp on mp.org_id = o.id
    where mp.published = true`;
  return rows.map((r) => ({
    orgId: r.org_id,
    name: r.name,
    city: r.city,
    district: r.district,
    products: r.products ?? [],
    fields: r.fields ?? {},
    trustScore: r.trust_score,
    identityVerified: r.identity_status === "dogrulandi",
    semanticSimilarity: r.sim == null ? null : Math.max(0, Math.min(1, Number(r.sim))),
    verifiedDocs: r.verified_docs ?? [],
  }));
}

export async function runMatching(opts: {
  rfqId: string;
  req: MatchRequest;
  rfqSummary: string;
  rfqEmbedding: number[] | null;
}): Promise<{ matches: MatchResult[]; rejected: RejectedResult[]; explainMeta: StepMeta }> {
  const manufacturers = await loadManufacturers(opts.rfqEmbedding);

  const passed: { m: Manufacturer; score: number; components: ScoreComponents; facts: string[] }[] = [];
  const rejected: RejectedResult[] = [];
  for (const m of manufacturers) {
    const f = checkFilters(opts.req, m);
    if (!f.pass) {
      rejected.push({ orgId: m.orgId, name: m.name, city: m.city, reasons: f.reasons });
      continue;
    }
    const { score, components } = scoreMatch(opts.req, m);
    passed.push({ m, score, components, facts: matchFacts(opts.req, m) });
  }
  passed.sort((a, b) => b.score - a.score);
  // Ürün grubu tutmayanları sona at: alıcı için en bilgilendirici elenenler (kapasite, sertifika...) başta.
  rejected.sort((a, b) => Number(a.reasons[0]?.startsWith("Ürün grubu")) - Number(b.reasons[0]?.startsWith("Ürün grubu")));

  const top = passed.slice(0, 10);
  const { sentences, meta } = await explainMatches(
    top.map((p) => ({ id: p.m.orgId, facts: p.facts })),
    opts.rfqSummary,
    opts.rfqId,
  );

  const matches: MatchResult[] = top.map((p) => ({
    orgId: p.m.orgId,
    name: p.m.name,
    city: p.m.city,
    district: p.m.district ?? null,
    score: p.score,
    components: p.components,
    trustScore: p.m.trustScore,
    identityVerified: p.m.identityVerified,
    certifications: p.m.fields.sertifikalar ?? [],
    verifiedDocs: p.m.verifiedDocs ?? [],
    products: p.m.products.map((x) => x.description),
    facts: p.facts,
    why: sentences.get(p.m.orgId) ?? p.facts.slice(0, 3).join(" · "),
  }));

  const sql = db();
  await sql`delete from matches where rfq_id = ${opts.rfqId}`;
  const rows = [
    ...matches.map((x) => ({
      rfq_id: opts.rfqId,
      manufacturer_org_id: x.orgId,
      score: x.score,
      components: sql.json(x.components),
      reasons: sql.json({ why: x.why, facts: x.facts }),
      rejected: false,
      reject_reasons: null,
    })),
    ...rejected.map((x) => ({
      rfq_id: opts.rfqId,
      manufacturer_org_id: x.orgId,
      score: null,
      components: null,
      reasons: null,
      rejected: true,
      reject_reasons: sql.json(x.reasons),
    })),
  ];
  if (rows.length) await sql`insert into matches ${sql(rows)}`;

  return { matches, rejected, explainMeta: meta };
}
