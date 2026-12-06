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
  /** Güvenli ödeme bedeli (komisyon), bps */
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
    feeRateBps: 350,
    maxActiveProducts: 2,
    monthlyQuotes: 5,
    searchBoost: 1,
    homepageShowcase: false,
    badge: null,
    perks: [
      "2 ürüne kadar yayın",
      "Ayda 5 geri teklif (alıcı taleplerine)",
      "AI Ürün Stüdyosu ve AI cevap önerisi",
      "Teslim onaylı ödeme ve e-fatura entegrasyonu",
      "%3,5 güvenli ödeme bedeli (KDV hariç tutardan)",
    ],
  },
  {
    tier: "GUMUS",
    name: "Gümüş Paket",
    tagline: "Düzenli satan toptancılar için",
    monthlyPrice: 99_000,
    yearlyMonthlyPrice: 79_000,
    feeRateBps: 260,
    maxActiveProducts: 20,
    monthlyQuotes: 20,
    searchBoost: 1.15,
    homepageShowcase: false,
    badge: "Gümüş Paket",
    perks: [
      "20 ürüne kadar yayın",
      "Ayda 20 geri teklif (alıcı taleplerine)",
      "Aramada öne çıkma (+%15 sıralama ağırlığı)",
      "“Gümüş Paket” rozeti",
      "%2,6 güvenli ödeme bedeli (KDV hariç tutardan)",
    ],
  },
  {
    tier: "ALTIN",
    name: "Altın Paket",
    tagline: "Üretici ve büyük toptancılar için",
    monthlyPrice: 249_000,
    yearlyMonthlyPrice: 199_000,
    feeRateBps: 220,
    maxActiveProducts: null,
    monthlyQuotes: null,
    searchBoost: 1.3,
    homepageShowcase: true,
    badge: "Altın Paket",
    perks: [
      "Sınırsız ürün yayını ve geri teklif",
      "Aramada en üst sıralar (+%30 sıralama ağırlığı)",
      "Ana sayfa “öne çıkanlar” vitrini",
      "“Altın Paket” rozeti",
      "%2,2 güvenli ödeme bedeli (KDV hariç tutardan)",
    ],
  },
];

export const planFor = (tier: string | null | undefined): MembershipPlan =>
  MEMBERSHIP_PLANS.find((p) => p.tier === tier) ?? MEMBERSHIP_PLANS[0]!;

export const TIER_RANK: Record<MembershipTier, number> = { BASLANGIC: 0, GUMUS: 1, ALTIN: 2 };

/**
 * Alıcı üyelik paketleri. Alıcıdan güvenli ödeme bedeli alınmaz; paketler talep hacmi,
 * ekip ve kurumsal satın alma araçları içindir. Yıllık ödemede satıcı paketleri gibi %20 indirim.
 */
export interface BuyerPlan {
  tier: MembershipTier;
  name: string;
  tagline: string;
  /** Aylık ücret, kuruş (KDV hariç) */
  monthlyPrice: number;
  /** Yıllık ödemede aylık karşılık, kuruş (%20 indirimli, 12 ay tek seferde faturalanır) */
  yearlyMonthlyPrice: number;
  /** Aynı anda açık teklif talebi (null = sınırsız) */
  maxActiveRfqs: number | null;
  /** Talep başına alınabilecek geri teklif (null = sınırsız) */
  maxQuotesPerRfq: number | null;
  /** Ekip kullanıcısı (null = sınırsız) */
  teamUsers: number | null;
  badge: string | null;
  highlight: string | null;
  perks: string[];
}

export const BUYER_PLANS: BuyerPlan[] = [
  {
    tier: "BASLANGIC",
    name: "Başlangıç",
    tagline: "Satın almaya ücretsiz başla",
    monthlyPrice: 0,
    yearlyMonthlyPrice: 0,
    maxActiveRfqs: 3,
    maxQuotesPerRfq: 10,
    teamUsers: 1,
    badge: null,
    highlight: null,
    perks: [
      "Ayda 3 aktif teklif talebi",
      "Talep başına 10 teklife kadar",
      "AI ile tek cümlelik talep ve eşleşme gerekçesi",
      "Teslim onaylı ödeme ve e-fatura entegrasyonu",
      "Alıcıya hizmet bedeli yok",
    ],
  },
  {
    tier: "GUMUS",
    name: "Gümüş Paket",
    tagline: "Düzenli alım yapan firmalar için",
    monthlyPrice: 99_000,
    yearlyMonthlyPrice: 79_000,
    maxActiveRfqs: 25,
    maxQuotesPerRfq: null,
    teamUsers: 3,
    badge: "Gümüş Paket",
    highlight: null,
    perks: [
      "Ayda 25 aktif teklif talebi",
      "Talep başına sınırsız teklif",
      "AI teklif karşılaştırma raporu (fiyat, termin, belge)",
      "3 ekip kullanıcısı ve satın alma onay akışı",
      "“Gümüş Paket” rozeti: tedarikçiler talebinize öncelik verir",
    ],
  },
  {
    tier: "ALTIN",
    name: "Altın Paket",
    tagline: "Kurumsal satın alma ekipleri için",
    monthlyPrice: 249_000,
    yearlyMonthlyPrice: 199_000,
    maxActiveRfqs: null,
    maxQuotesPerRfq: null,
    teamUsers: null,
    badge: "Altın Paket",
    highlight: "En çok tasarruf ettiren",
    perks: [
      "Sınırsız talep ve ekip kullanıcısı",
      "Vadeli ödeme seçeneği (30–60 gün, finans ortağıyla)",
      "Çeyrekte 2 tedarikçi için yerinde denetim raporu",
      "Harcama ve piyasa fiyat analitiği",
      "“Altın Paket” rozeti ve öncelikli destek",
    ],
  },
];

export const buyerPlanFor = (tier: string | null | undefined): BuyerPlan =>
  BUYER_PLANS.find((p) => p.tier === tier) ?? BUYER_PLANS[0]!;
