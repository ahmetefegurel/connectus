// Üretici profili: okuma, alan güncelleme, ürünler, güven skoru (G) yeniden hesabı, yayına alma.
// Kimlik yok: demo kişisi (persona) üzerinden firma bulunur.
import type postgres from "postgres";
import { db } from "@/lib/db";
import { REQUIRED, isFilled, type ProfileField } from "@/lib/discovery/fields";
import { profileCompleteness, trustScore } from "@/lib/match/trust";
import type { CertCode, ManufacturerFields } from "@/lib/match/types";

export type ProducerProfile = {
  orgId: string;
  name: string;
  city: string;
  district: string | null;
  identityVerified: boolean;
  fields: ManufacturerFields;
  narrative: string | null;
  trustScore: number;
  trustParts: { kimlik: number; tutarlilik: number; sertifika: number; doluluk: number };
  published: boolean;
  products: { id: string; description: string; hs6: string | null; confirmed: boolean }[];
  missing: ProfileField[];
};

export async function demoOrgId(persona = "ayse"): Promise<string> {
  const rows = await db()<{ id: string }[]>`select id from organizations where persona = ${persona} limit 1`;
  if (!rows[0]) throw new Error(`Demo firması bulunamadı (${persona}). 'npm run seed' çalıştırın.`);
  return rows[0].id;
}

export async function loadProfile(orgId: string): Promise<ProducerProfile> {
  const sql = db();
  const [r] = await sql<
    { name: string; city: string; district: string | null; identity_status: string; fields: ManufacturerFields; narrative: string | null; trust_score: number; published: boolean }[]
  >`select o.name, o.city, o.district, o.identity_status, mp.fields, mp.narrative, mp.trust_score, mp.published
    from organizations o join manufacturer_profiles mp on mp.org_id = o.id where o.id = ${orgId}`;
  if (!r) throw new Error("Profil bulunamadı");
  const products = await sql<{ id: string; description: string; hs6: string | null; confirmed: boolean }[]>`
    select id, description, hs6, confirmed from products where org_id = ${orgId} order by created_at`;
  const parts = await trustInputs(orgId, r.fields, r.identity_status === "dogrulandi");
  return {
    orgId,
    name: r.name,
    city: r.city,
    district: r.district,
    identityVerified: r.identity_status === "dogrulandi",
    fields: r.fields ?? {},
    narrative: r.narrative,
    trustScore: r.trust_score,
    trustParts: {
      kimlik: parts.identityVerified ? 1 : 0.4,
      tutarlilik: parts.consistency,
      sertifika: parts.certValidity,
      doluluk: parts.completeness,
    },
    published: r.published,
    products: [...products],
    missing: REQUIRED.filter((k) => !isFilled(r.fields ?? {}, k)),
  };
}

/** G bileşenleri: belgeler (S5) consistency.passRate ve extract.docType/validUntil alanlarını doldurur. */
async function trustInputs(orgId: string, fields: ManufacturerFields, identityVerified: boolean) {
  const docs = await db()<{ status: string; doc_type: string | null; valid_until: string | null; pass_rate: number | null }[]>`
    select status, extract->>'docType' as doc_type, extract->>'validUntil' as valid_until,
           (consistency->>'passRate')::float as pass_rate
    from documents where org_id = ${orgId} and status in ('ai_kontrol', 'onayli')`;
  const consistency = docs.length ? docs.reduce((s, d) => s + (d.pass_rate ?? 0), 0) / docs.length : 0;
  const declared = (fields.sertifikalar ?? []).filter((c) => c !== "DIGER");
  const today = new Date().toISOString().slice(0, 10);
  const backed = declared.filter((c) =>
    docs.some((d) => d.doc_type === c && (d.pass_rate ?? 0) >= 0.75 && (!d.valid_until || d.valid_until >= today)),
  );
  const certValidity = declared.length ? backed.length / declared.length : 0.5;
  return { identityVerified, consistency, certValidity, completeness: profileCompleteness(fields) };
}

export async function recomputeTrust(orgId: string): Promise<number> {
  const sql = db();
  const [r] = await sql<{ fields: ManufacturerFields; identity_status: string }[]>`
    select mp.fields, o.identity_status from manufacturer_profiles mp join organizations o on o.id = mp.org_id where mp.org_id = ${orgId}`;
  const g = trustScore(await trustInputs(orgId, r.fields ?? {}, r.identity_status === "dogrulandi"));
  await sql`update manufacturer_profiles set trust_score = ${g}, updated_at = now() where org_id = ${orgId}`;
  return g;
}

/** Tek alanı günceller (değer koddan normalize edilmiş olmalı). */
export async function setField(orgId: string, field: ProfileField, value: unknown): Promise<void> {
  const sql = db();
  await sql`
    update manufacturer_profiles
    set fields = jsonb_set(coalesce(fields, '{}'::jsonb), ${`{${field}}`}::text[], ${sql.json(value as postgres.JSONValue)}, true),
        updated_at = now()
    where org_id = ${orgId}`;
  await recomputeTrust(orgId);
}

export async function replaceProducts(orgId: string, items: { description: string; hs6: string | null; confidence?: number }[]) {
  const sql = db();
  await sql.begin(async (tx) => {
    await tx`delete from products where org_id = ${orgId}`;
    for (const i of items) {
      await tx`insert into products (org_id, description, hs6, hs_confidence, confirmed)
               values (${orgId}, ${i.description}, ${i.hs6}, ${i.confidence ?? null}, true)`;
    }
  });
}

export async function addProduct(orgId: string, item: { description: string; hs6: string | null; confidence?: number }) {
  await db()`insert into products (org_id, description, hs6, hs_confidence, confirmed)
             values (${orgId}, ${item.description}, ${item.hs6}, ${item.confidence ?? null}, ${item.hs6 != null})`;
}

/** Alan adından ve ham değerden doğrulanmış değer üretir; geçersizse null. */
export function normalizeFieldValue(field: ProfileField, raw: unknown): unknown {
  const toNum = (v: unknown) => {
    if (typeof v === "number") return Math.round(v);
    const n = Number(String(v).replace(/\./g, "").replace(",", ".").replace(/[^\d.]/g, ""));
    return Number.isFinite(n) && n > 0 ? Math.round(n) : null;
  };
  const toList = (v: unknown) => (Array.isArray(v) ? v.map(String) : String(v ?? "").split(/[,;]| ve /).map((s) => s.trim()).filter(Boolean));
  switch (field) {
    case "aylik_kapasite":
    case "moq":
    case "termin_gun":
    case "calisan_sayisi":
      return toNum(raw);
    case "sertifikalar": {
      const map: Record<string, CertCode> = { oeko: "OEKO_TEX", gots: "GOTS", iso: "ISO_9001", bci: "BCI", grs: "GRS", sedex: "SEDEX" };
      const list = toList(raw).map((s) => s.toLowerCase());
      if (list.some((s) => /^(yok|hiç|none)$/.test(s))) return [];
      return [...new Set(list.map((s) => Object.entries(map).find(([k]) => s.includes(k))?.[1] ?? null).filter(Boolean))];
    }
    case "ihracat_ulkeleri":
    case "teslim_sehirleri":
      return toList(raw);
    default:
      return String(raw ?? "").trim() || null;
  }
}
