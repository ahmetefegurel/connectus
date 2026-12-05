// Eşleştirme motorunun girdileri. Model çıktısı (Rfq) buraya kod tarafından dönüştürülür;
// filtre ve skor yalnızca bu tiplerle çalışır, modele bağlı değildir.

export type Period = "tek_seferlik" | "aylik" | "yillik";
export type CertCode = "OEKO_TEX" | "GOTS" | "ISO_9001" | "BCI" | "GRS" | "SEDEX" | "DIGER";

export type MatchRequest = {
  /** Kabul edilen HS kodları (6 hane). İlk 4 hane ürün grubu filtresinde kullanılır. */
  hs6: string[];
  quantity: number | null;
  period: Period;
  certifications: CertCode[];
  deliveryCity: string | null;
  leadTimeDays: number | null;
};

export type ManufacturerFields = {
  aylik_kapasite?: number;
  moq?: number;
  termin_gun?: number;
  calisan_sayisi?: number;
  makine_parki?: string;
  sertifikalar?: CertCode[];
  ihracat_ulkeleri?: string[];
  teslim_sehirleri?: string[]; // "tum_turkiye" ya da şehir adları
  reddedilen_isler?: string;
};

export type Manufacturer = {
  orgId: string;
  name: string;
  city: string;
  district?: string | null;
  products: { description: string; hs6: string | null }[];
  fields: ManufacturerFields;
  trustScore: number; // 0-100
  identityVerified: boolean;
  /** RFQ ile anlatı embedding'i arasındaki kosinüs benzerliği (0-1); yoksa null */
  semanticSimilarity?: number | null;
  verifiedDocs?: string[];
};

export const CERT_LABEL: Record<CertCode, string> = {
  OEKO_TEX: "OEKO-TEX",
  GOTS: "GOTS",
  ISO_9001: "ISO 9001",
  BCI: "BCI",
  GRS: "GRS",
  SEDEX: "SEDEX",
  DIGER: "Diğer",
};
