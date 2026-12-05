// Teklif akışı: üretici eşleştiği talepleri (alıcı adı gizli) görür ve teklif verir; alıcı teklifleri karşılaştırır.
import { db } from "@/lib/db";
import type { Rfq } from "@/lib/ai/schemas";

export type ProducerRfq = {
  rfqId: string;
  createdAt: string;
  buyerLabel: string; // anonim: "Hazır giyim alıcısı · İstanbul"
  rfq: Rfq;
  score: number | null;
  why: string | null;
  myOffer: { unitPrice: number; leadTimeDays: number; note: string | null } | null;
  offerCount: number;
};

export type BuyerOffer = {
  id: string;
  orgId: string;
  name: string;
  city: string;
  unitPrice: number;
  leadTimeDays: number;
  note: string | null;
  sample: boolean;
  score: number | null;
  trustScore: number;
  verifiedDocs: string[];
  createdAt: string;
};

export type BuyerRfq = { rfqId: string; createdAt: string; rawText: string; rfq: Rfq; matchCount: number; offers: BuyerOffer[] };

/** Talep oluşunca: eşleşen ve tohumda örnek teklifi olan üreticiler için teklif ekler (rakip teklifler). */
export async function addSampleOffers(rfqId: string, matchedOrgIds: string[]) {
  if (!matchedOrgIds.length) return;
  const sql = db();
  await sql`
    insert into offers (rfq_id, manufacturer_org_id, unit_price_try, lead_time_days, note, status)
    select ${rfqId}, mp.org_id, (mp.demo_offer->>'birim_fiyat_tl')::numeric, (mp.demo_offer->>'termin_gun')::int,
           mp.demo_offer->>'not', 'ornek'
    from manufacturer_profiles mp
    where mp.org_id = any(${matchedOrgIds}::uuid[]) and mp.demo_offer is not null`;
}

export async function producerRfqs(orgId: string): Promise<ProducerRfq[]> {
  const rows = await db()<
    { rfq_id: string; created_at: string; structured: Rfq; buyer_city: string | null; anonymous: boolean; buyer_name: string | null; score: number | null; reasons: { why?: string } | null; unit_price_try: string | null; lead_time_days: number | null; note: string | null; offer_count: number }[]
  >`
    select r.id as rfq_id, r.created_at, r.structured, r.anonymous, b.city as buyer_city, b.name as buyer_name,
           m.score, m.reasons, o.unit_price_try, o.lead_time_days, o.note,
           (select count(*)::int from offers x where x.rfq_id = r.id) as offer_count
    from matches m
    join rfqs r on r.id = m.rfq_id
    left join organizations b on b.id = r.buyer_org_id
    left join lateral (
      select unit_price_try, lead_time_days, note from offers
      where rfq_id = r.id and manufacturer_org_id = ${orgId} order by created_at desc limit 1
    ) o on true
    where m.manufacturer_org_id = ${orgId} and m.rejected = false
    order by r.created_at desc
    limit 20`;
  return rows.map((r) => ({
    rfqId: r.rfq_id,
    createdAt: r.created_at,
    buyerLabel: r.anonymous ? `Hazır giyim alıcısı${r.buyer_city ? ` · ${r.buyer_city}` : ""}` : (r.buyer_name ?? "Alıcı"),
    rfq: r.structured,
    score: r.score,
    why: r.reasons?.why ?? null,
    myOffer: r.unit_price_try != null ? { unitPrice: Number(r.unit_price_try), leadTimeDays: r.lead_time_days!, note: r.note } : null,
    offerCount: r.offer_count,
  }));
}

export async function submitOffer(orgId: string, input: { rfqId: string; unitPrice: number; leadTimeDays: number; note: string | null }) {
  const sql = db();
  const [ok] = await sql`select 1 from matches where rfq_id = ${input.rfqId} and manufacturer_org_id = ${orgId} and rejected = false`;
  if (!ok) throw new Error("Bu talebe teklif veremezsiniz (eşleşme yok)");
  await sql.begin(async (tx) => {
    await tx`delete from offers where rfq_id = ${input.rfqId} and manufacturer_org_id = ${orgId}`;
    await tx`insert into offers (rfq_id, manufacturer_org_id, unit_price_try, lead_time_days, note, status)
             values (${input.rfqId}, ${orgId}, ${input.unitPrice}, ${input.leadTimeDays}, ${input.note}, 'gonderildi')`;
  });
}

export async function buyerRfqs(buyerOrgId: string): Promise<BuyerRfq[]> {
  const sql = db();
  const rfqs = await sql<{ id: string; created_at: string; raw_text: string; structured: Rfq; match_count: number }[]>`
    select r.id, r.created_at, r.raw_text, r.structured,
           (select count(*)::int from matches m where m.rfq_id = r.id and not m.rejected) as match_count
    from rfqs r where r.buyer_org_id = ${buyerOrgId} order by r.created_at desc limit 10`;
  if (!rfqs.length) return [];
  const offers = await sql<
    { id: string; rfq_id: string; org_id: string; name: string; city: string; unit_price_try: string; lead_time_days: number; note: string | null; status: string; score: number | null; trust_score: number; verified_docs: string[] | null; created_at: string }[]
  >`
    select o.id, o.rfq_id, o.manufacturer_org_id as org_id, org.name, org.city, o.unit_price_try, o.lead_time_days, o.note, o.status,
           m.score, mp.trust_score, o.created_at,
           (select array_agg(distinct d.extract->>'docType') from documents d
             where d.org_id = org.id and d.consistency->>'verdict' = 'tutarli') as verified_docs
    from offers o
    join organizations org on org.id = o.manufacturer_org_id
    join manufacturer_profiles mp on mp.org_id = org.id
    left join matches m on m.rfq_id = o.rfq_id and m.manufacturer_org_id = o.manufacturer_org_id
    where o.rfq_id = any(${rfqs.map((r) => r.id)}::uuid[])
    order by o.unit_price_try asc`;
  return rfqs.map((r) => ({
    rfqId: r.id,
    createdAt: r.created_at,
    rawText: r.raw_text,
    rfq: r.structured,
    matchCount: r.match_count,
    offers: offers
      .filter((o) => o.rfq_id === r.id)
      .map((o) => ({
        id: o.id,
        orgId: o.org_id,
        name: o.name,
        city: o.city,
        unitPrice: Number(o.unit_price_try),
        leadTimeDays: o.lead_time_days,
        note: o.note,
        sample: o.status === "ornek",
        score: o.score,
        trustScore: o.trust_score,
        verifiedDocs: o.verified_docs ?? [],
        createdAt: o.created_at,
      })),
  }));
}

export async function demoBuyerOrgId(): Promise<string> {
  const rows = await db()<{ id: string }[]>`select id from organizations where persona = 'kerem' limit 1`;
  if (!rows[0]) throw new Error("Demo alıcısı bulunamadı. 'npm run seed' çalıştırın.");
  return rows[0].id;
}
