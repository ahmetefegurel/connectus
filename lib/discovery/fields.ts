// Keşif görüşmesinin doldurduğu profil alanları ve sıradaki soruyu seçen saf fonksiyon.
// Ajan get_profile ile bu listeyi görür; ajan düşerse aynı liste sabit soru sırası olarak kullanılır.
import type { CertCode, ManufacturerFields } from "@/lib/match/types";

export const PROFILE_FIELDS = [
  "aylik_kapasite", "moq", "termin_gun", "calisan_sayisi", "makine_parki",
  "sertifikalar", "ihracat_ulkeleri", "teslim_sehirleri", "reddedilen_isler",
] as const;
export type ProfileField = (typeof PROFILE_FIELDS)[number];

export const REQUIRED: ProfileField[] = ["aylik_kapasite", "moq", "termin_gun", "calisan_sayisi", "makine_parki", "sertifikalar"];

export const FIELD_LABEL: Record<ProfileField, string> = {
  aylik_kapasite: "Aylık kapasite",
  moq: "Minimum sipariş",
  termin_gun: "Termin",
  calisan_sayisi: "Çalışan sayısı",
  makine_parki: "Makine parkı",
  sertifikalar: "Sertifikalar",
  ihracat_ulkeleri: "İhracat ülkeleri",
  teslim_sehirleri: "Teslim bölgesi",
  reddedilen_isler: "Almadığı işler",
};

/** Sabit soru sırası: birlikte sorulabilecek alanlar tek soruda. */
const QUESTIONS: { fields: ProfileField[]; text: string }[] = [
  { fields: ["aylik_kapasite", "moq"], text: "Aylık üretim kapasiteniz kaç adet, en az kaç adetlik sipariş alıyorsunuz?" },
  { fields: ["termin_gun"], text: "Bir siparişi genelde kaç günde teslim ediyorsunuz?" },
  { fields: ["calisan_sayisi", "makine_parki"], text: "Kaç kişi çalışıyorsunuz, makine parkınızda neler var?" },
  { fields: ["sertifikalar"], text: "Hangi sertifikalarınız var? (OEKO-TEX, GOTS, ISO 9001…) Yoksa 'yok' demeniz yeterli." },
  { fields: ["ihracat_ulkeleri", "reddedilen_isler"], text: "İhracat yaptığınız ülkeler var mı, almadığınız işler neler?" },
];

export function isFilled(fields: ManufacturerFields, k: ProfileField): boolean {
  const v = fields[k];
  if (v == null) return false;
  if (typeof v === "string") return v.trim().length > 0;
  return true; // boş dizi bilinçli cevaptır ("sertifikam yok")
}

export function missingRequired(fields: ManufacturerFields): ProfileField[] {
  return REQUIRED.filter((k) => !isFilled(fields, k));
}

/** Sıradaki soru: önce zorunlu alanlar, sonra isteğe bağlılar; hepsi doluysa null. */
export function nextQuestion(fields: ManufacturerFields): { fields: ProfileField[]; text: string } | null {
  const q = QUESTIONS.find((q) => q.fields.some((f) => !isFilled(fields, f)));
  return q ?? null;
}

export function formatFieldValue(k: ProfileField, v: unknown): string {
  if (v == null) return "—";
  if (Array.isArray(v)) {
    if (v.length === 0) return "yok";
    return v.map((x) => (k === "sertifikalar" ? CERT_TEXT[x as CertCode] ?? x : k === "teslim_sehirleri" && x === "tum_turkiye" ? "Tüm Türkiye" : x)).join(", ");
  }
  if (typeof v === "number") {
    const n = v.toLocaleString("tr-TR");
    if (k === "aylik_kapasite") return `${n} adet/ay`;
    if (k === "moq") return `${n} adet`;
    if (k === "termin_gun") return `${n} gün`;
    if (k === "calisan_sayisi") return `${n} kişi`;
    return n;
  }
  return String(v);
}

const CERT_TEXT: Record<string, string> = { OEKO_TEX: "OEKO-TEX", GOTS: "GOTS", ISO_9001: "ISO 9001", BCI: "BCI", GRS: "GRS", SEDEX: "SEDEX", DIGER: "Diğer" };
