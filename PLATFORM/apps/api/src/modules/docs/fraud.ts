// Belge sahteciliği sinyalleri. Tutarlılık kuralları (match/consistency.ts) belgeyi firmanın kendi beyanıyla karşılaştırır;
// buradaki kurallar belgenin kendisine ve platformdaki diğer belgelere bakar:
//  - aynı dosya ya da aynı belge numarası başka bir firmada kullanılmış mı (kopyalanmış/ödünç belge),
//  - belgeyi düzenleyen kuruluş bilinen kuruluşlardan mı,
//  - geçerlilik süresi o belge türü için olağan mı,
//  - görsel bir düzenleme programından geçmiş mi (dosyadaki yazılım izi).
// Karar kodla verilir. Platform dışı bir sicile (TÜRKAK, kuruluş veritabanları) henüz bağlanmıyor; bilinen kuruluş listesi elle tutulur.
import { inArray, or, sql } from "drizzle-orm";
import { orgAiDocuments } from "../../db/schema";
import type { DbOrTx } from "../../lib/core";
import type { RuleResult } from "../match/consistency";

export type FraudLevel = "temiz" | "supheli" | "yuksek";
/** peers: aynı dosyayı / numarayı kullanan diğer firmaların kimlikleri (satıcıya gösterilmez, yalnızca operasyon görür). */
export type FraudResult = { level: FraudLevel; rules: RuleResult[]; summary: string; peers: Peers };

type DocLike = {
  id: string;
  orgId: string;
  sha256: string;
  docType: string;
  extract: Record<string, unknown>;
  consistency: { forensics?: { software: string | null } | null };
  createdAt: Date;
};

/** Aynı dosya/numarayı kullanan diğer firmalar. earlier: o firmanın kaydı bu belgeden önce; yoksa bu belge ilk yüklenendir. */
export type Peers = { sameFile: string[]; sameNumber: string[]; earlier: boolean };

const CERT_TYPES = new Set(["ISO_9001", "CE", "TSE", "FSC", "E1", "ISO_14001"]);

/** Bilinen belgelendirme/düzenleyen kuruluşlar. Liste elle tutulur; listede olmayan kuruluş "doğrulanmalı" uyarısı alır. */
export const KNOWN_ISSUERS: { name: string; re: RegExp }[] = [
  { name: "TSE", re: /\btse\b|türk standard/i },
  { name: "TÜV", re: /\bt[üu]v\b/i },
  { name: "Bureau Veritas", re: /bureau\s*veritas/i },
  { name: "SGS", re: /\bsgs\b/i },
  { name: "Intertek", re: /intertek/i },
  { name: "DNV", re: /\bdnv\b/i },
  { name: "BSI", re: /\bbsi\b/i },
  { name: "Kiwa", re: /\bkiwa\b/i },
  { name: "LRQA", re: /\blrqa\b|lloyd'?s register/i },
  { name: "Dekra", re: /\bdekra\b/i },
  { name: "Applus", re: /applus/i },
  { name: "Eurofins", re: /eurofins/i },
  { name: "Control Union", re: /control\s*union/i },
  { name: "Türcert", re: /t[üu]rcert/i },
  { name: "FSC", re: /\bfsc\b/i },
  { name: "Ticaret/Sanayi Odası", re: /\b(tso|ito|ato)\b|sanayi odası|ticaret odası/i },
  { name: "Vergi dairesi", re: /vergi dairesi|gelir idaresi/i },
  // Örnek belgelerdeki (apps/web/public/ornek-belgeler) kurgusal kuruluş; yalnızca demo için tanınır.
  { name: "Kurgusal Belgelendirme (demo)", re: /kurgusal belgelendirme/i },
];

/** Belge türüne göre olağan en uzun geçerlilik (yıl). ISO yönetim sistemi belgeleri 3 yıllık döngüyle verilir. */
const MAX_VALID_YEARS: Record<string, number> = { ISO_9001: 3, ISO_14001: 3, FSC: 5, E1: 5, TSE: 5, KAPASITE_RAPORU: 3 };

const EDITORS: [string, RegExp][] = [
  ["Adobe Photoshop", /photoshop/i],
  ["GIMP", /\bgimp\b/i],
  ["Canva", /\bcanva\b/i],
  ["Pixlr", /pixlr/i],
  ["Paint.NET", /paint\.net/i],
  ["Affinity Photo", /affinity photo/i],
  ["Snapseed", /snapseed/i],
  ["PicsArt", /picsart/i],
  ["Adobe Illustrator", /illustrator/i],
];

/** Görsel dosyanın meta verisindeki (EXIF/XMP/PNG metin parçaları) düzenleme programı izi. Taranmış ya da telefonla çekilmiş belgede olmaz. */
export function editingSoftware(buf: Buffer): string | null {
  // Meta veri dosyanın başında ya da sonunda olur; tamamını taramaya gerek yok.
  const head = buf.subarray(0, 64 * 1024).toString("latin1");
  const tail = buf.length > 64 * 1024 ? buf.subarray(buf.length - 16 * 1024).toString("latin1") : "";
  const text = head + tail;
  for (const [name, re] of EDITORS) if (re.test(text)) return name;
  return null;
}

/** "ISO 9001-26/0412" ve "iso9001260412" aynı numaradır. */
export function normDocNo(s: unknown): string | null {
  if (typeof s !== "string") return null;
  const n = s.toLocaleUpperCase("tr-TR").replace(/[^A-Z0-9]/g, "");
  return n.length >= 4 ? n : null;
}

export function knownIssuer(issuer: string | null | undefined): string | null {
  if (!issuer) return null;
  return KNOWN_ISSUERS.find((k) => k.re.test(issuer))?.name ?? null;
}

function addYears(d: Date, years: number) {
  const x = new Date(d);
  x.setUTCFullYear(x.getUTCFullYear() + years);
  return x;
}

export function fraudRules(doc: DocLike, peers: Peers, today = new Date()): FraudResult {
  const rules: RuleResult[] = [];
  const ex = doc.extract;
  const isCert = CERT_TYPES.has(doc.docType);

  // Önce yükleyen büyük olasılıkla belgenin sahibidir: ona uyarı, sonradan aynısını yükleyene "kaldı".
  const dup = peers.earlier ? ("kaldi" as const) : ("uyari" as const);
  const later = peers.earlier ? "" : " (bu kayıt onlardan önce yüklenmiş)";
  rules.push(
    peers.sameFile.length
      ? { key: "ayni_dosya", label: "Dosya başka firmada kullanılmamış", status: dup, detail: `Birebir aynı dosya ${peers.sameFile.length} başka firmanın belgelerinde de var${later}` }
      : { key: "ayni_dosya", label: "Dosya başka firmada kullanılmamış", status: "gecti", detail: "Aynı dosya başka firmada yok" },
  );

  const no = normDocNo(ex.documentNo);
  if (!no) {
    rules.push({ key: "ayni_numara", label: "Belge numarası başka firmada kullanılmamış", status: isCert ? "uyari" : "uygulanmaz", detail: "Belge numarası okunamadı" });
  } else {
    rules.push(
      peers.sameNumber.length
        ? { key: "ayni_numara", label: "Belge numarası başka firmada kullanılmamış", status: dup, detail: `Aynı numaralı ${doc.docType} belgesi ${peers.sameNumber.length} başka firmada kayıtlı${later}` }
        : { key: "ayni_numara", label: "Belge numarası başka firmada kullanılmamış", status: "gecti", detail: "Numara bu firmaya özgü" },
    );
  }

  const issuer = typeof ex.issuer === "string" ? ex.issuer : null;
  const known = knownIssuer(issuer);
  if (doc.docType === "DIGER") {
    rules.push({ key: "kurulus", label: "Düzenleyen kuruluş tanınıyor", status: "uygulanmaz", detail: "Belge türü belirsiz" });
  } else if (!issuer) {
    rules.push({ key: "kurulus", label: "Düzenleyen kuruluş tanınıyor", status: "uyari", detail: "Düzenleyen kuruluş okunamadı" });
  } else {
    rules.push(
      known
        ? { key: "kurulus", label: "Düzenleyen kuruluş tanınıyor", status: "gecti", detail: known }
        : { key: "kurulus", label: "Düzenleyen kuruluş tanınıyor", status: "uyari", detail: `"${issuer.slice(0, 60)}" bilinen kuruluşlar listesinde yok; akreditasyonu kontrol edilmeli` },
    );
  }

  const until = typeof ex.validUntil === "string" ? new Date(ex.validUntil) : null;
  const maxYears = MAX_VALID_YEARS[doc.docType];
  if (!until || Number.isNaN(+until) || !maxYears) {
    rules.push({ key: "sure", label: "Geçerlilik süresi olağan", status: "uygulanmaz", detail: until ? "Bu belge türü için süre sınırı yok" : "Geçerlilik tarihi yok" });
  } else {
    const limit = addYears(today, maxYears);
    limit.setUTCDate(limit.getUTCDate() + 31); // yenileme takvimi için pay
    rules.push(
      until > limit
        ? { key: "sure", label: "Geçerlilik süresi olağan", status: "uyari", detail: `Geçerlilik ${ex.validUntil}; bu tür belge genelde en fazla ${maxYears} yıl geçerli olur` }
        : { key: "sure", label: "Geçerlilik süresi olağan", status: "gecti", detail: `En fazla ${maxYears} yıl içinde` },
    );
  }

  const fx = doc.consistency.forensics;
  if (!fx) {
    rules.push({ key: "duzenleme", label: "Görselde düzenleme programı izi yok", status: "uygulanmaz", detail: "Dosya incelenmedi" });
  } else {
    rules.push(
      fx.software
        ? { key: "duzenleme", label: "Görselde düzenleme programı izi yok", status: "uyari", detail: `Dosya ${fx.software} ile kaydedilmiş; asıl belgenin taraması istenmeli` }
        : { key: "duzenleme", label: "Görselde düzenleme programı izi yok", status: "gecti", detail: "İz yok" },
    );
  }

  const failed = rules.filter((r) => r.status === "kaldi");
  const warned = rules.filter((r) => r.status === "uyari");
  const level: FraudLevel = failed.length ? "yuksek" : warned.length ? "supheli" : "temiz";
  const summary =
    level === "yuksek"
      ? `Sahtecilik şüphesi yüksek: ${failed.map((r) => r.detail).join("; ")}${warned.length ? ` (+${warned.length} uyarı)` : ""}`
      : level === "supheli"
        ? `İncelenmeli: ${warned.map((r) => r.detail).join("; ")}`
        : "Sahtecilik işareti yok";
  return { level, rules, summary, peers };
}

/** Verilen belgeler için platformdaki diğer firmalarda aynı dosya / aynı numara eşleşmeleri. */
export async function peerIndex(db: DbOrTx, docs: DocLike[]): Promise<Map<string, Peers>> {
  const out = new Map<string, Peers>(docs.map((d) => [d.id, { sameFile: [], sameNumber: [], earlier: false }]));
  if (!docs.length) return out;
  const shas = [...new Set(docs.map((d) => d.sha256))];
  const nos = [...new Set(docs.map((d) => normDocNo(d.extract.documentNo)).filter((x): x is string => !!x))];
  const normExpr = sql<string>`upper(regexp_replace(coalesce(${orgAiDocuments.extract}->>'documentNo', ''), '[^A-Za-z0-9]', '', 'g'))`;
  const rows = await db
    .select({ orgId: orgAiDocuments.orgId, sha256: orgAiDocuments.sha256, docType: orgAiDocuments.docType, no: normExpr, createdAt: orgAiDocuments.createdAt })
    .from(orgAiDocuments)
    .where(nos.length ? or(inArray(orgAiDocuments.sha256, shas), inArray(normExpr, nos)) : inArray(orgAiDocuments.sha256, shas));
  for (const d of docs) {
    const p = out.get(d.id)!;
    const no = normDocNo(d.extract.documentNo);
    const file = new Set<string>();
    const num = new Set<string>();
    for (const r of rows) {
      if (r.orgId === d.orgId) continue;
      const f = r.sha256 === d.sha256;
      const n = !!no && r.no === no && r.docType === d.docType;
      if (f) file.add(r.orgId);
      if (n) num.add(r.orgId);
      if ((f || n) && +r.createdAt <= +d.createdAt) p.earlier = true;
    }
    p.sameFile = [...file];
    p.sameNumber = [...num];
  }
  return out;
}

export async function withFraud<T extends DocLike>(db: DbOrTx, docs: T[], today = new Date()): Promise<(T & { fraud: FraudResult })[]> {
  const peers = await peerIndex(db, docs);
  return docs.map((d) => ({ ...d, fraud: fraudRules(d, peers.get(d.id)!, today) }));
}
