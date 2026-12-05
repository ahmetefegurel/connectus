// AI Mod · Kaynak bulma ve karşılaştırma: bir talebin en iyi üreticileri yan yana.
// Sayılar ve olgular koddan; tavsiye ve artı/eksi modelden (yedeği kural tabanlı).
import { COMPARE_PROMPT } from "@/lib/ai/prompts";
import type { StepMeta } from "@/lib/ai/rfq";
import { runStructured } from "@/lib/ai/run";
import { SupplierComparison, type Rfq } from "@/lib/ai/schemas";
import { db } from "@/lib/db";
import { monthlyDemand } from "@/lib/match/filters";
import { CERT_LABEL, type CertCode, type ManufacturerFields } from "@/lib/match/types";
import type { HsPick } from "@/lib/ai/hs";
import { toMatchRequest } from "@/lib/rfq/pipeline";

export type CompareRow = {
  id: string;
  name: string;
  city: string;
  district: string | null;
  score: number;
  trustScore: number;
  identityVerified: boolean;
  capacity: number | null;
  capacityRatio: number | null;
  moq: number | null;
  leadTimeDays: number | null;
  certsVerified: string[];
  certsDeclared: string[];
  capacityDocumented: boolean;
  exportCountries: string[];
  offer: { unitPrice: number; leadTimeDays: number } | null;
};

export type ComparisonResult = {
  rfqId: string;
  rfq: Rfq;
  rows: CompareRow[];
  report: SupplierComparison;
  meta: StepMeta;
};

export async function loadCompareRows(rfqId: string, orgIds?: string[], limit = 3): Promise<{ rfq: Rfq; rows: CompareRow[] }> {
  const sql = db();
  const [r] = await sql<{ structured: Rfq; hs_candidates: HsPick[] | null }[]>`
    select structured, hs_candidates from rfqs where id = ${rfqId}`;
  if (!r) throw new Error("Talep bulunamadı");
  const demand = monthlyDemand(toMatchRequest(r.structured, r.hs_candidates ?? []));
  const rows = await sql<
    { id: string; name: string; city: string; district: string | null; identity_status: string; score: number; trust_score: number; fields: ManufacturerFields; verified: string[] | null; price: string | null; lead: number | null }[]
  >`
    select o.id, o.name, o.city, o.district, o.identity_status, m.score, mp.trust_score, mp.fields,
           (select array_agg(distinct d.extract->>'docType') from documents d
             where d.org_id = o.id and d.consistency->>'verdict' = 'tutarli') as verified,
           (select unit_price_try from offers x where x.rfq_id = m.rfq_id and x.manufacturer_org_id = o.id order by created_at desc limit 1) as price,
           (select lead_time_days from offers x where x.rfq_id = m.rfq_id and x.manufacturer_org_id = o.id order by created_at desc limit 1) as lead
    from matches m
    join organizations o on o.id = m.manufacturer_org_id
    join manufacturer_profiles mp on mp.org_id = o.id
    where m.rfq_id = ${rfqId} and m.rejected = false
      ${orgIds?.length ? sql`and o.id = any(${orgIds}::uuid[])` : sql``}
    order by m.score desc
    limit ${orgIds?.length ? orgIds.length : limit}`;
  return {
    rfq: r.structured,
    rows: rows.map((x) => {
      const verified = x.verified ?? [];
      const declared = (x.fields.sertifikalar ?? []) as string[];
      return {
        id: x.id,
        name: x.name,
        city: x.city,
        district: x.district,
        score: x.score,
        trustScore: x.trust_score,
        identityVerified: x.identity_status === "dogrulandi",
        capacity: x.fields.aylik_kapasite ?? null,
        capacityRatio: x.fields.aylik_kapasite && demand ? Math.round((x.fields.aylik_kapasite / demand) * 10) / 10 : null,
        moq: x.fields.moq ?? null,
        leadTimeDays: x.fields.termin_gun ?? null,
        certsVerified: declared.filter((c) => verified.includes(c)),
        certsDeclared: declared.filter((c) => !verified.includes(c)),
        capacityDocumented: verified.includes("KAPASITE_RAPORU"),
        exportCountries: x.fields.ihracat_ulkeleri ?? [],
        offer: x.price != null ? { unitPrice: Number(x.price), leadTimeDays: x.lead ?? 0 } : null,
      };
    }),
  };
}

const cert = (c: string) => CERT_LABEL[c as CertCode] ?? c;

function factsOf(r: CompareRow, rfq: Rfq): string[] {
  const f: string[] = [];
  if (r.capacity != null) f.push(`Aylık kapasite ${r.capacity.toLocaleString("tr-TR")}${r.capacityRatio ? ` (talebin ${r.capacityRatio.toLocaleString("tr-TR")} katı)` : ""}${r.capacityDocumented ? ", kapasite raporuyla belgeli" : ", yalnızca beyan"}`);
  if (r.moq != null) f.push(`Minimum sipariş ${r.moq.toLocaleString("tr-TR")}`);
  if (r.leadTimeDays != null) f.push(`Termin ${r.leadTimeDays} gün${rfq.terminGun ? ` (talep ${rfq.terminGun})` : ""}`);
  if (r.certsVerified.length) f.push(`Belgeyle doğrulanmış: ${r.certsVerified.map(cert).join(", ")}`);
  if (r.certsDeclared.length) f.push(`Yalnızca beyan: ${r.certsDeclared.map(cert).join(", ")}`);
  f.push(`Güven skoru ${r.trustScore}/100, kimlik ${r.identityVerified ? "doğrulanmış" : "doğrulanmamış"}`);
  if (r.exportCountries.length) f.push(`İhracat: ${r.exportCountries.join(", ")}`);
  if (r.offer) f.push(`Teklif: ${r.offer.unitPrice} TL/adet, ${r.offer.leadTimeDays} gün`);
  f.push(`${r.city}${r.district ? ` / ${r.district}` : ""}, eşleşme ${r.score}`);
  return f;
}

/** Model yokken: kurallarla artı/eksi ve öneri. */
export function ruleComparison(rows: CompareRow[], rfq: Rfq): SupplierComparison {
  const rank = [...rows].sort((a, b) => b.score + b.trustScore / 10 - (a.score + a.trustScore / 10));
  const best = rank[0];
  return {
    ozet: `${rows.length} üretici karşılaştırıldı. ${best ? `${best.name} eşleşme (${best.score}) ve güven (${best.trustScore}) toplamında önde.` : ""}`,
    oneri: { id: best?.id ?? "", gerekce: best ? `Şartları karşılıyor; ${best.certsVerified.length ? `${best.certsVerified.map(cert).join(", ")} belgeli` : "güven skoru yüksek"}.` : "" },
    tedarikciler: rows.map((r) => {
      const artilar: string[] = [];
      const eksiler: string[] = [];
      if (r.capacityRatio != null && r.capacityRatio >= 1.5 && r.capacityRatio <= 4) artilar.push(`Kapasite rahat: talebin ${r.capacityRatio} katı`);
      if (r.capacityRatio != null && r.capacityRatio < 1.5) eksiler.push(`Kapasite sınırda: talebin ${r.capacityRatio} katı`);
      if (r.capacityRatio != null && r.capacityRatio > 6) eksiler.push("Büyük fabrika: küçük siparişte öncelik düşük olabilir");
      if (r.certsVerified.length) artilar.push(`${r.certsVerified.map(cert).join(", ")} belgeyle doğrulandı`);
      if (r.certsDeclared.length) eksiler.push(`${r.certsDeclared.map(cert).join(", ")} yalnızca beyan, belge yok`);
      if (r.capacityDocumented) artilar.push("Kapasite raporu var");
      if (!r.identityVerified) eksiler.push("Kimlik doğrulanmamış");
      if (r.leadTimeDays != null && rfq.terminGun != null && rfq.terminGun - r.leadTimeDays >= 7) artilar.push(`Termin ${r.leadTimeDays} gün, talepten ${rfq.terminGun - r.leadTimeDays} gün kısa`);
      if (r.exportCountries.length) artilar.push(`İhracat deneyimi: ${r.exportCountries.slice(0, 2).join(", ")}`);
      return { id: r.id, artilar: artilar.slice(0, 3), eksiler: eksiler.slice(0, 3) };
    }),
    sorulacaklar: [
      "Numune süresi ve ücreti nedir?",
      rows.some((r) => r.certsDeclared.length) ? "Beyan edilen sertifikaların güncel belgelerini paylaşır mısınız?" : "Baskı ve boyama içeride mi, fason mu?",
      "Ödeme vadesi ve kalite kontrol süreciniz nasıl?",
    ],
  };
}

export async function compareSuppliers(rfqId: string, orgIds?: string[], limit = 3): Promise<ComparisonResult> {
  const { rfq, rows } = await loadCompareRows(rfqId, orgIds, limit);
  if (rows.length === 0) throw new Error("Bu talepte karşılaştırılacak uygun üretici yok");
  try {
    const { output, meta } = await runStructured({
      task: "compare",
      schema: SupplierComparison,
      instructions: COMPARE_PROMPT.text,
      promptVersion: COMPARE_PROMPT.version,
      temperature: 0.2,
      prompt: `<talep>${JSON.stringify(rfq)}</talep>\n<ureticiler>\n${rows.map((r) => `id=${r.id} · ${r.name}\n- ${factsOf(r, rfq).join("\n- ")}`).join("\n\n")}\n</ureticiler>`,
      logInput: { rfqId, ids: rows.map((r) => r.id) },
      refId: rfqId,
    });
    const ids = new Set(rows.map((r) => r.id));
    if (!ids.has(output.oneri.id)) throw new Error("Model geçersiz üretici önerdi");
    return { rfqId, rfq, rows, report: output, meta: { ...meta, source: "model" } };
  } catch (e) {
    return { rfqId, rfq, rows, report: ruleComparison(rows, rfq), meta: { source: "kural", error: (e as Error).message } };
  }
}
