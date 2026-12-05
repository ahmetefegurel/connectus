// Güven skoru G (0-100):
//   G = 0,30·Kimlik + 0,30·Belge-beyan tutarlılığı + 0,20·Sertifika geçerliliği + 0,20·Profil doluluk
// Her bileşen 0-1 arasıdır. Platformda tamamlanan işlemler ileride ayrı bir bileşen olarak eklenir.
import type { ManufacturerFields } from "./types";

export const TRUST_WEIGHTS = { kimlik: 0.3, tutarlilik: 0.3, sertifika: 0.2, doluluk: 0.2 } as const;

export type TrustInputs = {
  /** Vergi no / ticaret sicili kontrolü yapıldı mı */
  identityVerified: boolean;
  /** Belge-beyan tutarlılık kurallarından geçen oran (0-1); belge yoksa 0 */
  consistency: number;
  /** Beyan edilen sertifikalardan geçerli belgeyle desteklenen oran (0-1) */
  certValidity: number;
  /** Zorunlu profil alanlarının dolu oranı (0-1) */
  completeness: number;
};

export const REQUIRED_FIELDS: (keyof ManufacturerFields)[] = [
  "aylik_kapasite", "moq", "termin_gun", "calisan_sayisi", "makine_parki", "sertifikalar",
];

export function profileCompleteness(fields: ManufacturerFields): number {
  const filled = REQUIRED_FIELDS.filter((k) => {
    const v = fields[k];
    if (v == null) return false;
    if (Array.isArray(v)) return true; // boş liste de bilinçli cevap ("sertifikam yok")
    if (typeof v === "string") return v.trim().length > 0;
    return true;
  }).length;
  return filled / REQUIRED_FIELDS.length;
}

export function missingFields(fields: ManufacturerFields): (keyof ManufacturerFields)[] {
  return REQUIRED_FIELDS.filter((k) => fields[k] == null || (typeof fields[k] === "string" && !(fields[k] as string).trim()));
}

const clamp = (x: number) => Math.min(1, Math.max(0, x));

export function trustScore(i: TrustInputs): number {
  const g =
    TRUST_WEIGHTS.kimlik * (i.identityVerified ? 1 : 0.4) +
    TRUST_WEIGHTS.tutarlilik * clamp(i.consistency) +
    TRUST_WEIGHTS.sertifika * clamp(i.certValidity) +
    TRUST_WEIGHTS.doluluk * clamp(i.completeness);
  return Math.round(g * 100);
}
