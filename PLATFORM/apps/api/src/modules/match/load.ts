// Al Götür verisinden eşleştirme motorunun "Manufacturer" girdisi: satıcı + aktif ürünler + kabiliyet + AI belgeleri.
// Kabiliyet (capability) üreticinin beyanıdır; boş alanlar mağaza profilinden ve ürünlerden türetilir.
import { and, eq, inArray, ne } from "drizzle-orm";
import { categories, organizations, orgAiDocuments, products, type Capability } from "../../db/schema";
import type { DbOrTx } from "../../lib/core";
import { withFraud, type FraudLevel, type FraudResult } from "../docs/fraud";
import { guessHs } from "../hs/hs";
import { profileCompleteness, trustScore, TRUST_WEIGHTS, type TrustInputs } from "./trust";
import { certCode, type CertCode, type Manufacturer } from "./types";

type OrgRow = typeof organizations.$inferSelect;
/** Sahtecilik şüphesi yüksek belge güven skoruna ve doğrulanmış belgelere sayılmaz. */
type DocRow = typeof orgAiDocuments.$inferSelect & { fraud?: FraudResult };
const usable = (docs: DocRow[]) => docs.filter((d) => d.fraud?.level !== "yuksek");

/** "Aylık 600 sandalye", "Haftalık 4.000 adet", "Günlük 300 koli" → aylık adet (bilinmiyorsa null) */
export function parseMonthlyCapacity(text?: string | null): number | null {
  if (!text) return null;
  const t = text.toLocaleLowerCase("tr-TR");
  const m = t.match(/(\d[\d.,]*)\s*(milyon)?/);
  if (!m) return null;
  let n = Number(m[1]!.replace(/\./g, "").replace(",", "."));
  if (m[2]) n *= 1_000_000;
  if (/ton/.test(t)) return null; // birim farklı (ağırlık)
  if (/günlük|gunluk/.test(t)) n *= 26;
  else if (/haftalık|haftalik/.test(t)) n *= 4.3;
  else if (/yıllık|yillik/.test(t)) n /= 12;
  return Number.isFinite(n) && n > 0 ? Math.round(n) : null;
}

/** Beyan + profil + ürünlerden etkili kabiliyet ve hangi alanların gerçekten beyan edildiği */
export function effectiveCapability(org: OrgRow, prods: { moqPieces: number; leadTimeDays: number }[]) {
  const cap: Capability = { ...(org.capability ?? {}) };
  const declared = Object.keys(org.capability ?? {}) as (keyof Capability)[];
  if (cap.aylik_kapasite == null) {
    const c = parseMonthlyCapacity(org.profile?.capacity);
    if (c) cap.aylik_kapasite = c;
  }
  if (cap.sertifikalar == null && org.profile?.certificates) cap.sertifikalar = [...new Set(org.profile.certificates.map(certCode))];
  if (cap.calisan_sayisi == null && org.profile?.employees) {
    const n = Number(org.profile.employees.match(/\d+/)?.[0]);
    if (n) cap.calisan_sayisi = n;
  }
  if (cap.moq == null && prods.length) cap.moq = Math.min(...prods.map((p) => p.moqPieces));
  if (cap.teslim_sehirleri == null) cap.teslim_sehirleri = ["tum_turkiye"];
  return { cap, declared };
}

export function trustInputs(org: OrgRow, cap: Capability, docs: DocRow[], today = new Date()): TrustInputs {
  const latest = new Map<string, DocRow>();
  for (const d of [...usable(docs)].sort((a, b) => +b.createdAt - +a.createdAt)) if (!latest.has(d.docType)) latest.set(d.docType, d);
  const list = [...latest.values()];
  const consistency = list.length ? list.reduce((s, d) => s + (d.consistency.passRate ?? 0), 0) / list.length : 0;
  const declaredCerts = (cap.sertifikalar ?? []).filter((c) => c !== "DIGER");
  const iso = today.toISOString().slice(0, 10);
  const backed = declaredCerts.filter((c) => {
    const d = latest.get(c);
    const until = d?.extract.validUntil as string | null | undefined;
    return d && d.consistency.passRate >= 0.75 && (!until || until >= iso);
  });
  return {
    identityVerified: org.verificationStatus === "VERIFIED",
    consistency,
    certValidity: declaredCerts.length ? backed.length / declaredCerts.length : 0.5,
    completeness: profileCompleteness(cap),
  };
}

export function verifiedDocTypes(docs: DocRow[]): string[] {
  return [...new Set(usable(docs).filter((d) => d.consistency.verdict === "tutarli").map((d) => d.docType))];
}

export interface TrustView {
  score: number;
  parts: { kimlik: number; tutarlilik: number; sertifika: number; doluluk: number };
  weights: typeof TRUST_WEIGHTS;
  verifiedDocs: string[];
  declaredCerts: CertCode[];
  docs: { docType: string; verdict: string; validUntil: string | null; source: string; createdAt: Date; fraud: FraudLevel | null; fraudSummary: string | null }[];
}

export function trustView(org: OrgRow, cap: Capability, docs: DocRow[]): TrustView {
  const i = trustInputs(org, cap, docs);
  return {
    score: trustScore(i),
    parts: { kimlik: i.identityVerified ? 1 : 0.4, tutarlilik: i.consistency, sertifika: i.certValidity, doluluk: i.completeness },
    weights: TRUST_WEIGHTS,
    verifiedDocs: verifiedDocTypes(docs),
    declaredCerts: (cap.sertifikalar ?? []) as CertCode[],
    docs: docs.map((d) => ({ docType: d.docType, verdict: d.consistency.verdict, validUntil: (d.extract.validUntil as string | null) ?? null, source: d.source, createdAt: d.createdAt, fraud: d.fraud?.level ?? null, fraudSummary: d.fraud && d.fraud.level !== "temiz" ? d.fraud.summary : null })),
  };
}

const STOP = new Set(["ve", "ile", "icin", "adet", "koli", "kutu", "toptan", "olsun", "lazim", "talep", "teslim"]);
/** Ürün eşlemede malzeme/sıfat kelimeleri ürünü belirlemez ("ahşap sandalye" ≠ "ahşap tabure") */
const MATERIAL = new Set(["ahsap", "masif", "metal", "plast", "dosem", "celik", "ceviz", "mese", "gurge", "kayin", "beyaz", "siyah", "otel", "resto", "ofis"]);

/** Talebe gerçekten karşılık gelen ürünler: aynı HS (6 ya da 4 hane) ve ürün adında ortak isim (sandalye, menteşe…) */
export function relevantProducts<T extends { title: string; hs6: string | null }>(rfq: { title: string; hs6: string | null }, list: T[]): T[] {
  const q = [...textTokens(rfq.title)].filter((w) => !MATERIAL.has(w));
  return list
    .map((p) => {
      const t = textTokens(p.title);
      const nounHit = q.some((w) => t.has(w));
      const hs = rfq.hs6 && p.hs6 ? (p.hs6 === rfq.hs6 ? 2 : p.hs6.slice(0, 4) === rfq.hs6.slice(0, 4) ? 1 : 0) : 0;
      return { p, score: (nounHit ? 2 : 0) + hs, nounHit };
    })
    .filter((x) => x.nounHit)
    .sort((a, b) => b.score - a.score)
    .map((x) => x.p);
}
const fold = (s: string) =>
  s.toLocaleLowerCase("tr-TR").normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/ı/g, "i").replace(/[^a-z0-9 ]/g, " ");
export const textTokens = (s: string) => new Set(fold(s).split(/\s+/).filter((w) => w.length > 2 && !STOP.has(w) && !/^\d+$/.test(w)).map((w) => w.slice(0, 5)));

/** Talep metni ile üreticinin ürün/profil metni arasındaki örtüşme (0-1). Embedding yoksa anlamsal yerine geçer. */
export function textSimilarity(query: Set<string>, doc: Set<string>) {
  if (!query.size || !doc.size) return null;
  let hit = 0;
  for (const w of query) if (doc.has(w)) hit++;
  return Math.min(1, hit / Math.min(query.size, 6));
}

export interface LoadedSeller {
  m: Manufacturer;
  org: OrgRow;
  docs: DocRow[];
  trust: TrustView;
}

/** Tüm satıcılar (reddedilenler hariç). `onlyOrgIds` verilirse yalnızca onlar. */
export async function loadSellers(db: DbOrTx, opts: { onlyOrgIds?: string[]; queryText?: string } = {}): Promise<LoadedSeller[]> {
  const orgs = await db
    .select()
    .from(organizations)
    .where(
      and(
        eq(organizations.type, "SELLER"),
        ne(organizations.verificationStatus, "REJECTED"),
        opts.onlyOrgIds?.length ? inArray(organizations.id, opts.onlyOrgIds) : undefined,
      ),
    );
  if (!orgs.length) return [];
  const ids = orgs.map((o) => o.id);
  const prods = await db
    .select({
      sellerOrgId: products.sellerOrgId,
      title: products.title,
      hs6: products.hs6,
      categoryId: products.categoryId,
      categoryName: categories.name,
      moqPacks: products.moqPacks,
      piecesPerPack: products.piecesPerPack,
      leadTimeDays: products.leadTimeDays,
    })
    .from(products)
    .innerJoin(categories, eq(categories.id, products.categoryId))
    .where(and(inArray(products.sellerOrgId, ids), ne(products.status, "PASSIVE")));
  const docs = await withFraud(db, await db.select().from(orgAiDocuments).where(inArray(orgAiDocuments.orgId, ids)));
  const q = opts.queryText ? textTokens(opts.queryText) : null;

  return orgs.map((org) => {
    const own = prods.filter((p) => p.sellerOrgId === org.id);
    const myDocs = docs.filter((d) => d.orgId === org.id);
    const { cap, declared } = effectiveCapability(org, own.map((p) => ({ moqPieces: p.moqPacks * p.piecesPerPack, leadTimeDays: p.leadTimeDays })));
    const trust = trustView(org, cap, myDocs);
    const docText = [org.profile?.about, ...(org.profile?.mainProducts ?? []), ...own.map((p) => `${p.title} ${p.categoryName}`)].join(" ");
    const m: Manufacturer = {
      orgId: org.id,
      name: org.legalName,
      city: org.city,
      district: org.district,
      products: own.map((p) => ({ description: p.title, hs6: p.hs6 ?? guessHs(p.title), categoryId: p.categoryId })),
      fields: cap,
      declared,
      trustScore: trust.score,
      identityVerified: org.verificationStatus === "VERIFIED",
      semanticSimilarity: q ? textSimilarity(q, textTokens(docText)) : null,
      verifiedDocs: trust.verifiedDocs,
      manufacturerBadge: org.manufacturerBadge,
      sellerKind: org.sellerKind,
      completedOrderCount: org.completedOrderCount,
    };
    return { m, org, docs: myDocs, trust };
  });
}
