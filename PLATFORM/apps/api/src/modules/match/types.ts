// Eşleştirme motorunun girdileri (ConnectUs). Filtre ve skor yalnızca bu tiplerle çalışır, modele bağlı değildir.
import type { Capability, CertCode } from "../../db/schema";

export type { CertCode };
export type Period = "tek_seferlik" | "aylik" | "yillik";
export type ManufacturerFields = Capability;

export type MatchRequest = {
  /** Kabul edilen HS kodları (6 hane). İlk 4 hane ürün grubu filtresinde kullanılır. */
  hs6: string[];
  /** HS yoksa ürün grubu filtresi kategoriye bakar (Al Götür kategorileri) */
  categoryId?: string | null;
  quantity: number | null;
  unit?: string;
  period: Period;
  certifications: CertCode[];
  deliveryCity: string | null;
  leadTimeDays: number | null;
};

export type Manufacturer = {
  orgId: string;
  name: string;
  city: string;
  district?: string | null;
  products: { description: string; hs6: string | null; categoryId?: string | null }[];
  fields: ManufacturerFields;
  /** Kapasite gibi alanlar üretici tarafından beyan mı edildi, yoksa profil metninden mi türetildi */
  declared?: (keyof ManufacturerFields)[];
  trustScore: number; // 0-100
  identityVerified: boolean;
  /** Talep metni ile üreticinin ürün/profil metni arasındaki benzerlik (0-1); yoksa null */
  semanticSimilarity?: number | null;
  verifiedDocs?: string[];
  manufacturerBadge?: boolean;
  sellerKind?: string | null;
  completedOrderCount?: number;
};

export const CERT_LABEL: Record<CertCode, string> = {
  ISO_9001: "ISO 9001",
  CE: "CE",
  TSE: "TSE",
  FSC: "FSC",
  E1: "E1 (düşük formaldehit)",
  ISO_14001: "ISO 14001",
  DIGER: "Diğer",
};
export const CERT_CODES = Object.keys(CERT_LABEL) as CertCode[];

/** Profil metnindeki belge adını koda çevirir ("ISO 9001:2015" → ISO_9001, "E1 sınıfı" → E1). */
export function certCode(s: string): CertCode {
  const t = s.toLocaleLowerCase("tr-TR");
  if (/iso\s*9001/.test(t)) return "ISO_9001";
  if (/iso\s*14001/.test(t)) return "ISO_14001";
  if (/\bfsc\b/.test(t)) return "FSC";
  if (/\be1\b|formaldehit|en\s*717/.test(t)) return "E1";
  if (/\bce\b/.test(t)) return "CE";
  if (/\btse\b|türk standard/.test(t)) return "TSE";
  return "DIGER";
}
