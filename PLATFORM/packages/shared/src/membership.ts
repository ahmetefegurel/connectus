/**
 * Satıcı üyelik paketleri (1688 "诚信通" / Alibaba "Gold Supplier" modelinin yerel karşılığı).
 * Platform geliri: komisyon + üyelik. Paket yükseldikçe komisyon düşer, görünürlük ve limitler artar.
 */
export type MembershipTier = "BASLANGIC" | "GUMUS" | "ALTIN";

export interface MembershipPlan {
  tier: MembershipTier;
  name: string;
  tagline: string;
  /** Aylık ücret, kuruş (KDV hariç) */
  monthlyPrice: number;
  /** Yıllık ödemede aylık karşılığı, kuruş */
  yearlyMonthlyPrice: number;
  /** Hizmet bedeli (komisyon), bps */
  feeRateBps: number;
  /** Aynı anda yayında olabilecek ürün sayısı (null = sınırsız) */
  maxActiveProducts: number | null;
  /** Ayda verilebilecek teklif (RFQ) sayısı (null = sınırsız) */
  monthlyQuotes: number | null;
  /** Arama sıralamasında çarpan (alaka puanıyla çarpılır; alakasız ürünü öne taşımaz) */
  searchBoost: number;
  /** Ana sayfa "öne çıkanlar" vitrinine girer */
  homepageShowcase: boolean;
  badge: string | null;
  perks: string[];
}

export const MEMBERSHIP_PLANS: MembershipPlan[] = [
  {
    tier: "BASLANGIC",
    name: "Başlangıç",
    tagline: "Satışa ücretsiz başla",
    monthlyPrice: 0,
    yearlyMonthlyPrice: 0,
    feeRateBps: 300,
    maxActiveProducts: 25,
    monthlyQuotes: 10,
    searchBoost: 1,
    homepageShowcase: false,
    badge: null,
    perks: [
      "25 ürüne kadar yayın",
      "Ayda 10 teklif talebine teklif",
      "AI Ürün Stüdyosu ve AI cevap önerisi",
      "Teslim onaylı ödeme ve e-fatura entegrasyonu",
      "%3 hizmet bedeli (KDV hariç tutardan)",
    ],
  },
  {
    tier: "GUMUS",
    name: "Gümüş Tedarikçi",
    tagline: "Düzenli satan toptancılar için",
    monthlyPrice: 149_000,
    yearlyMonthlyPrice: 119_000,
    feeRateBps: 250,
    maxActiveProducts: 200,
    monthlyQuotes: 60,
    searchBoost: 1.15,
    homepageShowcase: false,
    badge: "Gümüş Tedarikçi",
    perks: [
      "200 ürüne kadar yayın",
      "Ayda 60 teklif talebine teklif",
      "Aramada öne çıkma (+%15 sıralama ağırlığı)",
      "“Gümüş Tedarikçi” rozeti",
      "%2,5 hizmet bedeli (KDV hariç tutardan)",
    ],
  },
  {
    tier: "ALTIN",
    name: "Altın Tedarikçi",
    tagline: "Üretici ve büyük toptancılar için",
    monthlyPrice: 399_000,
    yearlyMonthlyPrice: 319_000,
    feeRateBps: 200,
    maxActiveProducts: null,
    monthlyQuotes: null,
    searchBoost: 1.3,
    homepageShowcase: true,
    badge: "Altın Tedarikçi",
    perks: [
      "Sınırsız ürün ve teklif",
      "Aramada en üst sıralar (+%30 sıralama ağırlığı)",
      "Ana sayfa “öne çıkanlar” vitrini",
      "“Altın Tedarikçi” rozeti",
      "%2 hizmet bedeli (KDV hariç tutardan)",
    ],
  },
];

export const planFor = (tier: string | null | undefined): MembershipPlan =>
  MEMBERSHIP_PLANS.find((p) => p.tier === tier) ?? MEMBERSHIP_PLANS[0]!;

export const TIER_RANK: Record<MembershipTier, number> = { BASLANGIC: 0, GUMUS: 1, ALTIN: 2 };
