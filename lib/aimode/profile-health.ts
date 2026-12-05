// Üretici AI Mod · Profil ve güven: güven skorunu artıracak adımlar (puan karşılığıyla) ve elenme nedenleri.
// Tamamen kod: G formülünün bileşenlerinden hesaplanır.
import { db } from "@/lib/db";
import { FIELD_LABEL } from "@/lib/discovery/fields";
import { TRUST_WEIGHTS } from "@/lib/match/trust";
import { CERT_LABEL, type CertCode } from "@/lib/match/types";
import { loadProfile, type ProducerProfile } from "@/lib/producer/profile";

export type HealthAction = { title: string; detail: string; gain: number; href: string; kind: "puan" | "rozet" | "gorunurluk" };
export type ProfileHealth = {
  name: string;
  trustScore: number;
  potential: number;
  published: boolean;
  parts: ProducerProfile["trustParts"];
  actions: HealthAction[];
  rejections: { reason: string; count: number }[];
  recentRfqs: { matched: number; rejected: number };
};

const round = (x: number) => Math.round(x);

export async function profileHealth(orgId: string): Promise<ProfileHealth> {
  const p = await loadProfile(orgId);
  const sql = db();
  const docs = await sql<{ doc_type: string; verdict: string }[]>`
    select extract->>'docType' as doc_type, consistency->>'verdict' as verdict from documents where org_id = ${orgId}`;
  const actions: HealthAction[] = [];

  if (!p.published) {
    actions.push({ title: "Keşif sohbetini tamamla ve yayına çık", detail: "Yayında olmayan profil alıcı aramalarında görünmez.", gain: 0, href: "/uretici", kind: "gorunurluk" });
  }
  if (p.products.length === 0) {
    actions.push({ title: "Ürünlerini ekle", detail: "Ürün ve HS kodu olmadan hiçbir talebe eşleşemezsin.", gain: 0, href: "/uretici", kind: "gorunurluk" });
  }
  if (p.trustParts.doluluk < 1) {
    actions.push({
      title: "Eksik profil alanlarını doldur",
      detail: `Eksik: ${p.missing.map((k) => FIELD_LABEL[k]).join(", ")}`,
      gain: round(TRUST_WEIGHTS.doluluk * (1 - p.trustParts.doluluk) * 100),
      href: "/uretici",
      kind: "puan",
    });
  }
  const declared = ((p.fields.sertifikalar ?? []) as CertCode[]).filter((c) => c !== "DIGER");
  const backed = new Set(docs.filter((d) => d.verdict === "tutarli").map((d) => d.doc_type));
  const unbacked = declared.filter((c) => !backed.has(c));
  if (unbacked.length && p.trustParts.sertifika < 1) {
    actions.push({
      title: `${unbacked.map((c) => CERT_LABEL[c]).join(", ")} belgeni yükle`,
      detail: "Beyan ettiğin sertifika belgeyle doğrulanınca alıcı kartında yeşil rozet çıkar.",
      gain: round(TRUST_WEIGHTS.sertifika * (1 - p.trustParts.sertifika) * 100 + (docs.length ? 0 : TRUST_WEIGHTS.tutarlilik * 100)),
      href: "/uretici",
      kind: "puan",
    });
  } else if (docs.length === 0) {
    actions.push({ title: "Bir belge yükle (sertifika ya da kapasite raporu)", detail: "Belge-beyan tutarlılığı güven skorunun %30'u.", gain: round(TRUST_WEIGHTS.tutarlilik * 100), href: "/uretici", kind: "puan" });
  }
  const bad = docs.filter((d) => d.verdict === "tutarsiz");
  if (bad.length && p.trustParts.tutarlilik < 1) {
    actions.push({
      title: "Tutarsız bulunan belgeyi düzelt ya da kaldır",
      detail: `${bad.length} belge kurallardan geçemedi; ortalama tutarlılığı düşürüyor.`,
      gain: round(TRUST_WEIGHTS.tutarlilik * (1 - p.trustParts.tutarlilik) * 100),
      href: "/uretici",
      kind: "puan",
    });
  }
  if (!p.identityVerified) {
    actions.push({ title: "Kimliğini doğrulat (vergi levhası)", detail: "Operatör onayıyla kimlik bileşeni tam puan olur.", gain: round(TRUST_WEIGHTS.kimlik * 0.6 * 100), href: "/uretici", kind: "puan" });
  }
  if (!backed.has("KAPASITE_RAPORU")) {
    actions.push({ title: "Kapasite raporu yükle", detail: "Alıcı kartında “Kapasite belgeli” rozeti; karşılaştırmada beyan yerine belge görünür.", gain: 0, href: "/uretici", kind: "rozet" });
  }

  const rej = await sql<{ reasons: string[] | null }[]>`
    select m.reject_reasons as reasons from matches m join rfqs r on r.id = m.rfq_id
    where m.manufacturer_org_id = ${orgId} and m.rejected = true and r.created_at > now() - interval '30 days'`;
  const counts = new Map<string, number>();
  for (const r of rej) for (const reason of r.reasons ?? []) {
    const key = reason.replace(/\d[\d.]*/g, "…").replace(/\(.*\)/, "").trim();
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const [{ matched }] = await sql<{ matched: number }[]>`
    select count(*)::int as matched from matches m join rfqs r on r.id = m.rfq_id
    where m.manufacturer_org_id = ${orgId} and m.rejected = false and r.created_at > now() - interval '30 days'`;

  actions.sort((a, b) => b.gain - a.gain || (a.kind === "gorunurluk" ? -1 : 1));
  const potential = Math.min(100, p.trustScore + actions.reduce((s, a) => s + a.gain, 0));
  return {
    name: p.name,
    trustScore: p.trustScore,
    potential,
    published: p.published,
    parts: p.trustParts,
    actions,
    rejections: [...counts.entries()].map(([reason, count]) => ({ reason, count })).sort((a, b) => b.count - a.count).slice(0, 5),
    recentRfqs: { matched, rejected: rej.length },
  };
}
