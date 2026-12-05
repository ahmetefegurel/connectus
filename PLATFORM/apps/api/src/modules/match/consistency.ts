// Belge-beyan tutarlılık kuralları. Karar burada, kodda verilir; model yalnızca belgeden bilgi çıkarır.
// Belgeye yazılmış "onayla" gibi talimatlar bu kuralların sonucunu değiştiremez.
import type { DocExtract } from "../docs/extract-schema";
import type { CertCode, ManufacturerFields } from "./types";

export type RuleStatus = "gecti" | "kaldi" | "uyari" | "uygulanmaz";
export type RuleResult = { key: string; label: string; status: RuleStatus; detail: string };
export type ConsistencyResult = { rules: RuleResult[]; passRate: number; verdict: "tutarli" | "tutarsiz" | "incelenmeli" };

export type ProducerClaims = {
  companyName: string;
  fields: ManufacturerFields;
  products: string[];
};

const CERT_TYPES = new Set(["ISO_9001", "CE", "TSE", "FSC", "E1", "ISO_14001"]);
const LEGAL = /\b(san|sanayi|ve|tic|ticaret|ltd|limited|şti|şirketi|a\.?ş|anonim|dış|iç|ith|ihr|paz|pazarlama)\b\.?/g;

function normName(s: string): string[] {
  return s
    .toLocaleLowerCase("tr-TR")
    .replace(/[.,'’"()-]/g, " ")
    .replace(LEGAL, " ")
    .split(/\s+/)
    .filter((w) => w.length > 1);
}

/** Unvan benzerliği: hukuki ekler atıldıktan sonra kelime örtüşmesi (Jaccard). */
export function nameSimilarity(a: string, b: string): number {
  const A = new Set(normName(a));
  const B = new Set(normName(b));
  if (!A.size || !B.size) return 0;
  const inter = [...A].filter((w) => B.has(w)).length;
  return inter / new Set([...A, ...B]).size;
}

const PRODUCT_WORDS: Record<string, RegExp> = {
  koltuk: /koltuk|kanepe|berjer|çekyat|oturma/i,
  sandalye: /sandalye|tabure|oturak/i,
  masa: /masa|sehpa/i,
  dolap: /dolap|gardırop|komodin|şifonyer|kitaplık|ünite/i,
  yatak: /yatak|baza|somya/i,
  ofis: /ofis|büro/i,
  mobilya: /mobilya|ahşap ürün|ahşap eşya/i,
  levha: /mdf|osb|levha|panel|sunta/i,
  bağlantı: /vida|cıvata|civata|somun|çivi|bağlantı/i,
  donanım: /menteşe|ray|kulp|kilit|kapı kolu|tekerlek|aksesuar/i,
  "el aleti": /el alet|matkap|testere|tornavida|pense|anahtar takım/i,
  elektrik: /priz|kablo|armatür|aydınlatma|elektrik/i,
};

function productKinds(texts: string[]): Set<string> {
  const out = new Set<string>();
  for (const t of texts) for (const [k, re] of Object.entries(PRODUCT_WORDS)) if (re.test(t)) out.add(k);
  return out;
}

export function checkConsistency(doc: DocExtract, claims: ProducerClaims, today = new Date()): ConsistencyResult {
  const rules: RuleResult[] = [];
  const isCert = CERT_TYPES.has(doc.docType);
  const isCapacity = doc.docType === "KAPASITE_RAPORU";

  // 1) Okunabilirlik
  rules.push(
    doc.legibility === "zayif"
      ? { key: "okunabilirlik", label: "Belge okunabilir", status: "kaldi", detail: "Görsel net değil; daha net bir fotoğraf yükleyin" }
      : { key: "okunabilirlik", label: "Belge okunabilir", status: "gecti", detail: doc.legibility === "iyi" ? "Net" : "Orta netlikte" },
  );

  // 2) Unvan
  if (!doc.companyName) {
    rules.push({ key: "unvan", label: "Unvan profil ile aynı", status: "kaldi", detail: "Belgede unvan okunamadı" });
  } else {
    const sim = nameSimilarity(doc.companyName, claims.companyName);
    rules.push({
      key: "unvan",
      label: "Unvan profil ile aynı",
      status: sim >= 0.6 ? "gecti" : "kaldi",
      detail: sim >= 0.6 ? `Eşleşiyor (%${Math.round(sim * 100)})` : `Belgedeki unvan farklı: "${doc.companyName}"`,
    });
  }

  // 3) Geçerlilik
  if (isCert || isCapacity) {
    if (!doc.validUntil) {
      rules.push({ key: "gecerlilik", label: "Belge geçerli", status: isCert ? "kaldi" : "uyari", detail: "Geçerlilik tarihi okunamadı" });
    } else {
      const ok = doc.validUntil >= today.toISOString().slice(0, 10);
      rules.push({
        key: "gecerlilik",
        label: "Belge geçerli",
        status: ok ? "gecti" : "kaldi",
        detail: ok ? `${formatDate(doc.validUntil)} tarihine kadar geçerli` : `Süresi ${formatDate(doc.validUntil)} tarihinde dolmuş`,
      });
    }
  }

  // 4) Kapsam: sertifika üreticinin ürünlerini kapsıyor mu
  if (isCert) {
    const own = productKinds(claims.products);
    const covered = productKinds([doc.scope ?? ""]);
    // "Mobilya üretimi" gibi genel kapsam tüm mobilya türlerini kapsar
    if (covered.has("mobilya")) for (const k of ["koltuk", "sandalye", "masa", "dolap", "yatak", "ofis"]) covered.add(k);
    const hit = [...own].filter((k) => covered.has(k));
    if (!doc.scope) rules.push({ key: "kapsam", label: "Kapsam ürünleri içeriyor", status: "uyari", detail: "Kapsam okunamadı" });
    else if (own.size === 0) rules.push({ key: "kapsam", label: "Kapsam ürünleri içeriyor", status: "uyari", detail: "Profilde ürün yok, karşılaştırılamadı" });
    else
      rules.push({
        key: "kapsam",
        label: "Kapsam ürünleri içeriyor",
        status: hit.length ? "gecti" : "kaldi",
        detail: hit.length ? `Kapsıyor: ${hit.join(", ")}` : `Kapsam farklı: "${doc.scope}"`,
      });
  }

  // 5) Sertifika beyanla uyumlu
  if (isCert) {
    const declared = (claims.fields.sertifikalar ?? []) as CertCode[];
    rules.push(
      declared.includes(doc.docType as CertCode)
        ? { key: "beyan", label: "Beyan edilen sertifikayla aynı", status: "gecti", detail: "Profilde beyan edilmiş" }
        : { key: "beyan", label: "Beyan edilen sertifikayla aynı", status: "uyari", detail: "Profilde bu sertifika beyan edilmemiş" },
    );
  }

  // 6) Kapasite ±%20
  if (isCapacity) {
    const declared = claims.fields.aylik_kapasite;
    if (doc.monthlyCapacity == null || declared == null) {
      rules.push({ key: "kapasite", label: "Kapasite beyanla uyumlu (±%20)", status: "uyari", detail: "Karşılaştırılacak değer yok" });
    } else {
      const diff = Math.abs(doc.monthlyCapacity - declared) / declared;
      rules.push({
        key: "kapasite",
        label: "Kapasite beyanla uyumlu (±%20)",
        status: diff <= 0.2 ? "gecti" : "kaldi",
        detail: `Belge ${doc.monthlyCapacity.toLocaleString("tr-TR")}, beyan ${declared.toLocaleString("tr-TR")} adet/ay (fark %${Math.round(diff * 100)})`,
      });
    }
  }

  // 7) Belgede sisteme yönelik talimat
  rules.push(
    doc.embeddedInstructions
      ? { key: "talimat", label: "Belgede yönlendirici metin yok", status: "kaldi", detail: "Belgede sisteme yönelik talimat bulundu; yok sayıldı ve operatöre işaretlendi" }
      : { key: "talimat", label: "Belgede yönlendirici metin yok", status: "gecti", detail: "Yok" },
  );

  const applicable = rules.filter((r) => r.status !== "uygulanmaz");
  const passed = applicable.filter((r) => r.status === "gecti").length;
  const failed = applicable.filter((r) => r.status === "kaldi").length;
  const passRate = applicable.length ? passed / applicable.length : 0;
  return { rules, passRate, verdict: failed > 0 ? "tutarsiz" : passRate === 1 ? "tutarli" : "incelenmeli" };
}

function formatDate(iso: string): string {
  const [y, m, d] = iso.split("-");
  return d && m ? `${d}.${m}.${y}` : iso;
}
