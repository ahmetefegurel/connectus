// Üretici AI Mod · Teklif asistanı: bir talep için fiyat aralığı, termin ve teklif notu taslağı.
// Piyasa aralığı anonimdir: aynı ürün grubundaki (HS ilk 4 hane) başka taleplere verilen teklifler ve örnek teklifler;
// üreticinin cevap vereceği talepteki rakip teklifler gösterilmez (kapalı zarf).
import { db } from "@/lib/db";
import type { Rfq } from "@/lib/ai/schemas";
import type { HsPick } from "@/lib/ai/hs";
import { loadProfile } from "@/lib/producer/profile";

export type OfferSuggestion = {
  rfqId: string;
  rfq: Rfq;
  buyerLabel: string;
  hs4: string | null;
  band: { min: number; median: number; max: number; n: number } | null;
  targetPrice: number | null;
  suggested: { low: number; high: number } | null;
  leadTimeDays: number | null;
  leadNote: string;
  capacityNote: string;
  draftNote: string;
  alreadyOffered: { unitPrice: number; leadTimeDays: number } | null;
};

const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

export async function suggestOffer(orgId: string, rfqId?: string | null): Promise<OfferSuggestion> {
  const sql = db();
  const [r] = await sql<{ id: string; structured: Rfq; hs_candidates: HsPick[] | null; anonymous: boolean; city: string | null }[]>`
    select r.id, r.structured, r.hs_candidates, r.anonymous, b.city
    from rfqs r join matches m on m.rfq_id = r.id and m.manufacturer_org_id = ${orgId} and not m.rejected
    left join organizations b on b.id = r.buyer_org_id
    where ${rfqId ? sql`r.id = ${rfqId}` : sql`true`}
    order by (exists (select 1 from offers o where o.rfq_id = r.id and o.manufacturer_org_id = ${orgId})) asc, r.created_at desc
    limit 1`;
  if (!r) throw new Error("Teklif verebileceğin bir talep yok. Önce Fırsatlar sekmesine bak.");

  const p = await loadProfile(orgId);
  const hs4 = r.hs_candidates?.[0]?.code.slice(0, 4) ?? null;
  const prices = hs4
    ? (
        await sql<{ price: string }[]>`
          select o.unit_price_try as price from offers o join rfqs x on x.id = o.rfq_id
          where o.manufacturer_org_id <> ${orgId} and o.rfq_id <> ${r.id}
            and (x.hs_candidates->0->>'code') like ${hs4 + "%"}
          union all
          select (mp.demo_offer->>'birim_fiyat_tl')::numeric from manufacturer_profiles mp
          join products pr on pr.org_id = mp.org_id
          where mp.demo_offer is not null and mp.org_id <> ${orgId} and pr.hs6 like ${hs4 + "%"}`
      ).map((x) => Number(x.price)).filter((x) => x > 0)
    : [];
  const band = prices.length ? { min: Math.min(...prices), median: median(prices), max: Math.max(...prices), n: prices.length } : null;
  const target = r.structured.hedefBirimFiyatTl ?? null;
  const suggested = band
    ? { low: Math.round(Math.max(band.min - 2, target ?? 0) || band.min - 2), high: Math.round(band.median) }
    : target
      ? { low: Math.round(target), high: Math.round(target * 1.08) }
      : null;
  if (suggested && suggested.low > suggested.high) suggested.high = suggested.low;

  const own = p.fields.termin_gun ?? null;
  const want = r.structured.terminGun;
  const leadNote = own == null ? "Profilinde termin yok; teklifte net bir gün ver." : want == null ? `Kendi terminin ${own} gün.` : own <= want ? `Kendi terminin ${own} gün, talep ${want} gün: ${want - own} gün payın var.` : `Kendi terminin ${own} gün, talep ${want} gün: ${own - want} gün açık var, termin kısaltma ya da parçalı teslim öner.`;
  const qty = r.structured.miktar;
  const cap = p.fields.aylik_kapasite;
  const capacityNote = qty && cap ? `Bu iş kapasitenin %${Math.round((qty / cap) * 100)}'ini kullanır${r.structured.periyot === "aylik" ? " (aylık)" : ""}.` : "Kapasite oranı hesaplanamadı.";
  const certs = (p.fields.sertifikalar ?? []).filter((c) => r.structured.sertifikalar.includes(c));
  const draftNote = [
    r.structured.urunDetay?.includes("baskı") ? "Baskı dahil" : null,
    certs.length ? `${certs.join(", ").replace("OEKO_TEX", "OEKO-TEX")} sertifikalı üretim` : null,
    "numune 3-5 iş günü",
    own && want && own <= want ? `${own} günde teslim` : null,
  ].filter(Boolean).join(", ") + ".";

  const [mine] = await sql<{ unit_price_try: string; lead_time_days: number }[]>`
    select unit_price_try, lead_time_days from offers where rfq_id = ${r.id} and manufacturer_org_id = ${orgId} order by created_at desc limit 1`;

  return {
    rfqId: r.id,
    rfq: r.structured,
    buyerLabel: r.anonymous ? `Hazır giyim alıcısı${r.city ? ` · ${r.city}` : ""}` : "Alıcı",
    hs4,
    band,
    targetPrice: target,
    suggested,
    leadTimeDays: own,
    leadNote,
    capacityNote,
    draftNote: draftNote.charAt(0).toUpperCase() + draftNote.slice(1),
    alreadyOffered: mine ? { unitPrice: Number(mine.unit_price_try), leadTimeDays: mine.lead_time_days } : null,
  };
}
