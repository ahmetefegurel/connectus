import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { eq } from "drizzle-orm";
import type { Db } from "./db/client";
import { isValidVkn, planFor } from "@tedarikhub/shared";
import { categories, organizations, priceTiers, products, productVariants, reviews, rfqQuotes, rfqs, tradeConversations, users } from "./db/schema";
import { generateDataset, type SynthConversation } from "./synthetic/generate";
import photos from "./seed-photos.json";
import { hashPassword } from "./lib/core";
import { MORE } from "./seed-more";

/** Katalog fotoğrafı web uygulamasında önbelleklenmişse (apps/web/public/img/catalog) yerel yolu, yoksa Commons adresini döndürür */
const CATALOG_DIR = new URL("../../web/public/img/catalog/", import.meta.url);
const imageUrl = (remote: string) => {
  const name = createHash("sha1").update(remote).digest("hex").slice(0, 16) + ".jpg";
  return existsSync(new URL(name, CATALOG_DIR)) ? `/img/catalog/${name}` : remote;
};

/**
 * Geliştirme / demo verisi. Buradaki hesaplar YALNIZCA yerel geliştirme içindir.
 * Şifre tüm demo hesaplarda aynı: DEMO_PASSWORD
 */
export const DEMO_PASSWORD = "Demo12345!";
export const DEMO_ACCOUNTS = {
  admin: "ops@tedarikhub.test",
  buyer: "butik@tedarikhub.test",
  seller1: "merter-uretim@tedarikhub.test",
  seller2: "osmanbey-toptan@tedarikhub.test",
  seller3: "gungoren-triko@tedarikhub.test",
};

/** [slug, ad, sektör, varsayılan KDV (bps)] */
const BASE_CATEGORIES: [string, string, string, number][] = [
  ["kadin-elbise", "Kadın Elbise", "Tekstil", 1000],
  ["kadin-tisort", "Kadın Tişört & Bluz", "Tekstil", 1000],
  ["kadin-pantolon", "Kadın Pantolon & Jean", "Tekstil", 1000],
  ["tesettur", "Tesettür Giyim", "Tekstil", 1000],
  ["erkek-tisort", "Erkek Tişört & Polo", "Tekstil", 1000],
  ["erkek-gomlek", "Erkek Gömlek", "Tekstil", 1000],
  ["triko", "Triko & Kazak", "Tekstil", 1000],
  ["cocuk", "Çocuk Giyim", "Tekstil", 1000],
  ["esofman", "Eşofman & Spor", "Tekstil", 1000],
  ["ayakkabi-canta", "Ayakkabı & Çanta", "Tekstil", 1000],
  ["meyve", "Meyve", "Meyve & Sebze", 100],
  ["sebze", "Sebze", "Meyve & Sebze", 100],
  ["bakliyat", "Bakliyat & Tahıl", "Gıda", 100],
  ["kuruyemis", "Kuruyemiş & Şekerleme", "Gıda", 100],
  ["zeytin-yag", "Zeytin & Zeytinyağı", "Gıda", 100],
  ["cay-kahve", "Çay & Kahve", "Gıda", 100],
  ["kirtasiye", "Yazı Gereçleri", "Kırtasiye", 2000],
  ["kagit-defter", "Kağıt & Defter", "Kırtasiye", 2000],
  ["zuccaciye", "Züccaciye & Mutfak", "Ev & Yaşam", 2000],
  ["ev-tekstili", "Ev Tekstili", "Ev & Yaşam", 1000],
  ["kozmetik", "Kozmetik & Kişisel Bakım", "Kozmetik & Temizlik", 2000],
  ["temizlik", "Temizlik & Hijyen", "Kozmetik & Temizlik", 2000],
  ["elektronik-aksesuar", "Telefon & Elektronik Aksesuar", "Elektronik", 2000],
  ["ambalaj", "Koli, Poşet & Ambalaj", "Ambalaj", 2000],
  ["hirdavat", "Hırdavat & El Aletleri", "Yapı & Hırdavat", 2000],
  ["oyuncak", "Oyuncak", "Oyuncak", 2000],
];
const CATEGORIES: [string, string, string, number][] = [
  ...BASE_CATEGORIES,
  ...MORE.categories.filter(([slug], i, all) => !BASE_CATEGORIES.some(([b]) => b === slug) && all.findIndex(([x]) => x === slug) === i),
];

export async function seed(db: Db) {
  const existing = await db.query.users.findFirst({ where: eq(users.email, DEMO_ACCOUNTS.admin) });
  if (existing) return { seeded: false };

  const pw = await hashPassword(DEMO_PASSWORD);
  const now = new Date();
  const cats = await db
    .insert(categories)
    .values(CATEGORIES.map(([slug, name, sector, defaultVatRate]) => ({ slug, name, sector, defaultVatRate })))
    .returning();
  const cat = (slug: string) => cats.find((c) => c.slug === slug)!.id;
  const catVat = (slug: string) => cats.find((c) => c.slug === slug)!.defaultVatRate;

  async function org(
    email: string,
    fullName: string,
    o: Omit<typeof organizations.$inferInsert, "taxIdType"> & { taxIdType?: "VKN" | "TCKN" },
  ) {
    const [created] = await db
      .insert(organizations)
      .values({ taxIdType: "VKN", ...o })
      .returning();
    await db.insert(users).values({
      orgId: created!.id,
      email,
      passwordHash: pw,
      fullName,
      role: o.type === "PLATFORM" ? "ADMIN" : "OWNER",
      kvkkConsentAt: now,
    });
    return created!;
  }

  await org(DEMO_ACCOUNTS.admin, "Operasyon Ekibi", {
    type: "PLATFORM",
    legalName: "Al Götür Operasyon",
    taxId: "9876543217",
    taxOffice: "Zincirlikuyu",
    city: "İstanbul",
    verificationStatus: "VERIFIED",
  });
  const b1 = await org(DEMO_ACCOUNTS.buyer, "Ayşe Yılmaz", {
    type: "BUYER",
    legalName: "Ayşe Yılmaz Butik (Şahıs Şirketi)",
    taxIdType: "TCKN",
    taxId: "10000000146",
    taxOffice: "Konak",
    city: "İzmir",
    district: "Konak",
    verificationStatus: "VERIFIED",
    verifiedAt: now,
  });
  const s1 = await org(DEMO_ACCOUNTS.seller1, "Mehmet Demir", {
    type: "SELLER",
    legalName: "Demir Tekstil Üretim Ltd. Şti.",
    taxId: "4765432103",
    taxOffice: "Merter",
    city: "İstanbul",
    district: "Merter",
    sellerKind: "MANUFACTURER",
    manufacturerBadge: true,
    iban: "TR330006100519786457841326",
    pspSubMerchantKey: "sm_demo_s1",
    verificationStatus: "VERIFIED",
    verificationMethod: "FIELD_VISIT",
    verifiedAt: now,
    completedOrderCount: 14,
  });
  const s2 = await org(DEMO_ACCOUNTS.seller2, "Elif Kaya", {
    type: "SELLER",
    legalName: "Kaya Moda Toptan A.Ş.",
    taxId: "1234567890",
    taxOffice: "Şişli",
    city: "İstanbul",
    district: "Osmanbey",
    sellerKind: "WHOLESALER",
    iban: "TR330006100519786457841326",
    pspSubMerchantKey: "sm_demo_s2",
    verificationStatus: "VERIFIED",
    verificationMethod: "FIELD_VISIT",
    verifiedAt: now,
  });
  const s3 = await org(DEMO_ACCOUNTS.seller3, "Hasan Öztürk", {
    type: "SELLER",
    legalName: "Öztürk Triko Konfeksiyon",
    taxId: "0010101012",
    taxOffice: "Güngören",
    city: "İstanbul",
    district: "Güngören",
    sellerKind: "MANUFACTURER",
    iban: "TR330006100519786457841326",
    verificationStatus: "PENDING", // onay bekleyen satıcı örneği
  });

  // Mevcut moda satıcılarına mağaza profili
  await db.update(organizations).set({
    profile: { about: "1998'den beri Merter'de kadın giyim üretimi. Kendi kesim ve dikim atölyemizde haftada 4.000 adet kapasite.", foundedYear: 1998, employees: "45-60", capacity: "Haftalık 4.000 adet", certificates: ["OEKO-TEX Standard 100"], mainProducts: ["Elbise", "Tişört", "Eşofman"] },
    responseRateBps: 9600, onTimeRateBps: 9700, avgResponseMinutes: 18,
  }).where(eq(organizations.id, s1.id));
  await db.update(organizations).set({
    profile: { about: "Osmanbey'de 3 katlı showroom. 120'den fazla atölyeyle çalışan toptan moda tedarikçisi.", foundedYear: 2009, employees: "15-25", capacity: "Günlük 300 koli sevkiyat", mainProducts: ["Jean", "Tesettür", "Polo"] },
    responseRateBps: 9100, onTimeRateBps: 9400, avgResponseMinutes: 35,
  }).where(eq(organizations.id, s2.id));

  // ── Çok sektörlü satıcılar (Türkiye geneli) ──
  const vkn = (base: string) => {
    for (let d = 0; d <= 9; d++) if (isValidVkn(base + d)) return base + d;
    throw new Error("VKN üretilemedi: " + base);
  };
  type SellerSeed = { key: string; email: string; name: string; legalName: string; city: string; district: string; kind: "MANUFACTURER" | "WHOLESALER"; badge?: boolean; office: string; orders: number; resp: number; onTime: number; mins: number; profile: NonNullable<typeof organizations.$inferInsert["profile"]> };
  const SELLERS: SellerSeed[] = [
    { key: "hal", email: "antalya-hal@tedarikhub.test", name: "Murat Aksoy", legalName: "Akdeniz Yaş Sebze Meyve Komisyonculuğu Ltd. Şti.", city: "Antalya", district: "Antalya Hali", kind: "WHOLESALER", office: "Muratpaşa", orders: 212, resp: 9800, onTime: 9500, mins: 9, profile: { about: "Antalya Toptancı Hali'nde 22 yıllık komisyoncu. Kumluca ve Finike seralarından günlük sevkiyat, frigorifik araçla 24 saatte İstanbul.", foundedYear: 2002, employees: "25-40", capacity: "Günlük 40 ton", mainProducts: ["Domates", "Salatalık", "Elma", "Kiraz"] } },
    { key: "mersin", email: "mersin-narenciye@tedarikhub.test", name: "Gülsüm Erdem", legalName: "Mersin Narenciye Paketleme A.Ş.", city: "Mersin", district: "Yenişehir", kind: "MANUFACTURER", badge: true, office: "Mersin İhtisas", orders: 96, resp: 9300, onTime: 9600, mins: 25, profile: { about: "Kendi bahçelerimiz ve paketleme tesisimizle limon, portakal ve Anamur muzu. İhracat standardında kalibrasyon.", foundedYear: 1994, employees: "80-120", capacity: "Sezonda günlük 60 ton", certificates: ["GLOBALG.A.P.", "ISO 22000"], mainProducts: ["Limon", "Portakal", "Muz"] } },
    { key: "konya", email: "konya-bakliyat@tedarikhub.test", name: "Ahmet Karaca", legalName: "Konya Ova Bakliyat Gıda San. Ltd. Şti.", city: "Konya", district: "Karatay", kind: "MANUFACTURER", badge: true, office: "Selçuk", orders: 143, resp: 9500, onTime: 9800, mins: 30, profile: { about: "Konya Ovası'ndan mercimek, nohut, bulgur ve patates. Eleme, ayıklama ve paketleme kendi tesisimizde.", foundedYear: 2005, employees: "40-60", capacity: "Aylık 900 ton", certificates: ["ISO 22000", "Helal"], mainProducts: ["Mercimek", "Nohut", "Bulgur", "Patates"] } },
    { key: "antep", email: "antep-kuruyemis@tedarikhub.test", name: "Serkan Yıldız", legalName: "Antep Fıstık Kuruyemiş Şekerleme Ltd. Şti.", city: "Gaziantep", district: "Şahinbey", kind: "MANUFACTURER", badge: true, office: "Şehitkamil", orders: 78, resp: 9000, onTime: 9300, mins: 40, profile: { about: "Antep fıstığı kavurma ve fıstıklı lokum üretimi. Kuruyemişçi ve şekerlemecilere toptan.", foundedYear: 1987, employees: "30-45", capacity: "Aylık 40 ton", mainProducts: ["Antep fıstığı", "Lokum"] } },
    { key: "giresun", email: "giresun-findik@tedarikhub.test", name: "Hatice Kara", legalName: "Karadeniz Fındık Kooperatifi", city: "Giresun", district: "Merkez", kind: "MANUFACTURER", badge: true, office: "Giresun", orders: 51, resp: 8800, onTime: 9500, mins: 55, profile: { about: "Giresun tombul fındığı; üretici kooperatifinden doğrudan iç fındık.", foundedYear: 1978, employees: "Kooperatif · 640 üretici", capacity: "Yıllık 2.500 ton", mainProducts: ["İç fındık"] } },
    { key: "ege", email: "ege-zeytin@tedarikhub.test", name: "Deniz Arslan", legalName: "Ege Zeytin ve Zeytinyağı San. A.Ş.", city: "İzmir", district: "Torbalı", kind: "MANUFACTURER", badge: true, office: "Torbalı", orders: 88, resp: 9400, onTime: 9600, mins: 22, profile: { about: "Kendi sızma zeytinyağı fabrikamız ve salamura tesisimizle Ege zeytini. Restoran ve marketlere teneke ve şişe.", foundedYear: 2001, employees: "50-70", capacity: "Sezonda günlük 120 ton zeytin işleme", certificates: ["ISO 22000", "Coğrafi işaret"], mainProducts: ["Zeytinyağı", "Siyah zeytin"] } },
    { key: "rize", email: "rize-cay@tedarikhub.test", name: "Osman Çelik", legalName: "Rize Çay Paketleme Ltd. Şti.", city: "Rize", district: "Çayeli", kind: "MANUFACTURER", office: "Rize", orders: 64, resp: 9200, onTime: 9400, mins: 45, profile: { about: "Doğu Karadeniz yaş çayından kuru çay; kafe, otel ve marketlere kiloluk paket.", foundedYear: 2011, employees: "20-30", mainProducts: ["Siyah çay"] } },
    { key: "tahtakale", email: "tahtakale-kirtasiye@tedarikhub.test", name: "Kemal Doğan", legalName: "Tahtakale Kırtasiye ve Oyuncak Toptan Ltd. Şti.", city: "İstanbul", district: "Eminönü / Tahtakale", kind: "WHOLESALER", office: "Küçükpazar", orders: 305, resp: 9700, onTime: 9200, mins: 12, profile: { about: "Tahtakale'de 3 kuşaktır kırtasiye ve oyuncak toptancısı. Okul sezonunda 2.000'den fazla kırtasiyeye sevkiyat.", foundedYear: 1972, employees: "20-30", capacity: "Günlük 500 koli", mainProducts: ["Kalem", "Defter", "Oyuncak"] } },
    { key: "denizli", email: "denizli-havlu@tedarikhub.test", name: "Selin Polat", legalName: "Denizli Havlu Tekstil San. ve Tic. A.Ş.", city: "Denizli", district: "Merkezefendi", kind: "MANUFACTURER", badge: true, office: "Pamukkale", orders: 119, resp: 9500, onTime: 9700, mins: 28, profile: { about: "Kendi dokuma ve boyahanemizde %100 pamuk havlu, bornoz ve nevresim. Otel ve ev tekstili mağazalarına.", foundedYear: 1990, employees: "150-200", capacity: "Aylık 300.000 adet havlu", certificates: ["OEKO-TEX Standard 100", "GOTS"], mainProducts: ["Havlu", "Nevresim"] } },
    { key: "zuccaciye", email: "eminonu-zuccaciye@tedarikhub.test", name: "Levent Şahin", legalName: "Eminönü Züccaciye Toptan Ltd. Şti.", city: "İstanbul", district: "Eminönü", kind: "WHOLESALER", office: "Sultanahmet", orders: 167, resp: 9300, onTime: 9100, mins: 20, profile: { about: "Kafe, restoran ve züccaciye mağazalarına çay bardağı, tabak, tencere. Kırılmaya karşı özel koli.", foundedYear: 1996, employees: "10-20", mainProducts: ["Çay bardağı", "Tabak", "Tencere"] } },
    { key: "isparta", email: "isparta-gul@tedarikhub.test", name: "Ebru Güneş", legalName: "Isparta Gül Kozmetik San. Ltd. Şti.", city: "Isparta", district: "Merkez", kind: "MANUFACTURER", badge: true, office: "Isparta", orders: 72, resp: 9100, onTime: 9500, mins: 33, profile: { about: "Isparta yağ gülünden gül suyu ve doğal sabun; eczane, aktar ve kozmetik mağazalarına.", foundedYear: 2008, employees: "25-35", certificates: ["GMP", "ISO 22716"], mainProducts: ["Doğal sabun", "Gül suyu"] } },
    { key: "ambalaj", email: "gebze-ambalaj@tedarikhub.test", name: "Burak Öz", legalName: "Marmara Ambalaj San. A.Ş.", city: "Kocaeli", district: "Gebze OSB", kind: "MANUFACTURER", badge: true, office: "Gebze", orders: 254, resp: 9600, onTime: 9800, mins: 15, profile: { about: "E-ticaret kolisi, kraft poşet ve streç film üretimi. Logo baskılı koli için 5.000 adetten başlayan üretim.", foundedYear: 2003, employees: "90-130", capacity: "Günlük 80.000 koli", certificates: ["FSC"], mainProducts: ["E-ticaret kolisi", "Kraft poşet"] } },
    { key: "perpa", email: "perpa-elektronik@tedarikhub.test", name: "Can Aydın", legalName: "Perpa Elektronik Aksesuar Tic. Ltd. Şti.", city: "İstanbul", district: "Perpa / Okmeydanı", kind: "WHOLESALER", office: "Okmeydanı", orders: 188, resp: 9400, onTime: 9000, mins: 17, profile: { about: "Telefoncu ve e-ticaret satıcılarına kablo, kulaklık ve aksesuar. Tüm ürünler CE ve garanti belgeli.", foundedYear: 2012, employees: "10-15", mainProducts: ["Şarj kablosu", "Kulaklık"] } },
    { key: "ayakkabi", email: "antep-ayakkabi@tedarikhub.test", name: "Yusuf Kılıç", legalName: "Antep Ayakkabı İmalat San. Ltd. Şti.", city: "Gaziantep", district: "Ayakkabıcılar Sitesi", kind: "MANUFACTURER", badge: true, office: "Şahinbey", orders: 93, resp: 9000, onTime: 9200, mins: 38, profile: { about: "Gaziantep Ayakkabıcılar Sitesi'nde spor ayakkabı ve deri çanta imalatı. Seri bazlı toptan.", foundedYear: 2006, employees: "60-80", capacity: "Günlük 1.200 çift", mainProducts: ["Spor ayakkabı", "Çanta"] } },
    { key: "karakoy", email: "karakoy-hirdavat@tedarikhub.test", name: "İsmail Tekin", legalName: "Karaköy Hırdavat Toptan Ltd. Şti.", city: "İstanbul", district: "Karaköy", kind: "WHOLESALER", office: "Beyoğlu", orders: 131, resp: 9200, onTime: 9300, mins: 26, profile: { about: "Nalbur ve hırdavatçılara vida, bağlantı elemanı ve el aletleri.", foundedYear: 1985, employees: "10-20", mainProducts: ["Vida", "Akülü matkap"] } },
  ];
  for (const m of MORE.sellers) if (!SELLERS.some((x) => x.key === m.key || x.email === m.email)) SELLERS.push(m);
  const sid: Record<string, string> = { s1: s1.id, s2: s2.id };
  for (const [i, sl] of SELLERS.entries()) {
    const o = await org(sl.email, sl.name, {
      type: "SELLER",
      legalName: sl.legalName,
      taxId: vkn(String(300000000 + i * 7919).padStart(9, "0")),
      taxOffice: sl.office,
      city: sl.city,
      district: sl.district,
      sellerKind: sl.kind,
      manufacturerBadge: !!sl.badge,
      iban: "TR330006100519786457841326",
      pspSubMerchantKey: `sm_demo_${sl.key}`,
      verificationStatus: "VERIFIED",
      verificationMethod: "FIELD_VISIT",
      verifiedAt: now,
      completedOrderCount: sl.orders,
      profile: sl.profile,
      responseRateBps: sl.resp,
      onTimeRateBps: sl.onTime,
      avgResponseMinutes: sl.mins,
    });
    sid[sl.key] = o.id;
  }

  // Üyelik paketleri: demo satıcı (s1) Gümüş — Altın'a yükseltme akışı gösterilebilsin
  const TIERS: Record<string, "GUMUS" | "ALTIN"> = { s1: "GUMUS", hal: "ALTIN", konya: "ALTIN", ege: "ALTIN", mersin: "GUMUS", antep: "GUMUS", denizli: "GUMUS", zuccaciye: "GUMUS", tahtakale: "GUMUS" };
  for (const m of MORE.sellers) if (m.tier) TIERS[m.key] = m.tier;
  // Demo satıcının kârlılık varsayımları (Satıcı Merkezi › Kârlılık & Vergi)
  await db.update(organizations).set({ financeSettings: { monthlyOpex: 12_000_00, logisticsBps: 250, monthlyDepreciation: 1_500_00, taxType: "SAHIS" } }).where(eq(organizations.id, s1.id));
  for (const [key, tier] of Object.entries(TIERS)) {
    if (!sid[key]) continue;
    const plan = planFor(tier);
    await db
      .update(organizations)
      .set({ membershipTier: tier, membershipPeriod: "YEARLY", membershipRenewsAt: new Date(now.getTime() + 200 * 86_400_000), platformFeeRateOverride: plan.feeRateBps })
      .where(eq(organizations.id, sid[key]!));
  }

  type P = {
    seller: string;
    category: string;
    title: string;
    description: string;
    packType: "SERI" | "KOLI";
    assortment?: Record<string, number>;
    piecesPerPack?: number;
    unit?: "adet" | "kg" | "litre" | "paket";
    packName?: string;
    moqPacks: number;
    vatIncluded?: boolean;
    attributes: Record<string, string>;
    colors: [string, number][];
    tiers: [number, number][];
    photo?: string;
  };
  const S = { S: 1, M: 2, L: 2, XL: 1 };
  const STD: [string, number][] = [["Standart", 200]];
  const items: P[] = [
    // ── Tekstil ──
    { seller: "s1", category: "kadin-elbise", title: "Kruvaze Yaka Kuşaklı Viskon Midi Elbise", description: "Dökümlü viskon kumaş, gizli fermuar, astarsız. Yaz sezonu çok satan model.", packType: "SERI", assortment: S, moqPacks: 2, attributes: { Kumaş: "%100 Viskon", Kalıp: "Regular", Sezon: "İlkbahar/Yaz", Menşei: "Türkiye" }, colors: [["Siyah", 40], ["Bej", 25], ["Zümrüt Yeşili", 18]], tiers: [[2, 28500], [10, 26000], [30, 23900]] },
    { seller: "s1", category: "kadin-tisort", title: "Oversize Basic Penye Tişört 30/1 Süprem", description: "30/1 süprem penye, bisiklet yaka, düşük omuz. E-ticaret için ideal fiyat/performans.", packType: "SERI", assortment: { S: 1, M: 1, L: 1, XL: 1 }, moqPacks: 5, attributes: { Kumaş: "%100 Pamuk", Gramaj: "160 gr/m²", Kalıp: "Oversize" }, colors: [["Beyaz", 120], ["Siyah", 110], ["Taş", 60], ["Haki", 45]], tiers: [[5, 9500], [25, 8700], [100, 7900]], photo: "tisort" },
    { seller: "s1", category: "esofman", title: "Şardonlu 3 İplik Eşofman Takımı", description: "İçi şardonlu 3 iplik, kapüşonlu üst + jogger alt. Kış sezonu.", packType: "SERI", assortment: S, moqPacks: 2, attributes: { Kumaş: "3 İplik Şardonlu", İçerik: "%70 Pamuk %30 Polyester" }, colors: [["Antrasit", 30], ["Lacivert", 22]], tiers: [[2, 46000], [10, 42500]] },
    { seller: "s1", category: "erkek-gomlek", title: "Slim Fit Pamuklu Erkek Gömlek", description: "Pamuk saten, slim fit, düğmeli yaka. Kurumsal ve günlük kullanım.", packType: "SERI", assortment: { S: 1, M: 2, L: 2, XL: 1 }, moqPacks: 2, attributes: { Kumaş: "%100 Pamuk Saten", Kalıp: "Slim Fit", Yaka: "Düğmeli" }, colors: [["Beyaz", 40], ["Açık Mavi", 34]], tiers: [[2, 29000], [10, 26500]] },
    { seller: "s2", category: "kadin-pantolon", title: "Yüksek Bel Wide Leg Jean Pantolon", description: "Likralı denim, yüksek bel, geniş paça. 36-44 beden serisi.", packType: "SERI", assortment: { "36": 1, "38": 2, "40": 2, "42": 1, "44": 1 }, moqPacks: 2, vatIncluded: true, attributes: { Kumaş: "Denim %98 Pamuk %2 Elastan", Paça: "Wide Leg" }, colors: [["Açık Mavi", 35], ["Koyu Mavi", 28], ["Siyah", 20]], tiers: [[2, 39000], [8, 36500], [20, 34000]] },
    { seller: "s2", category: "tesettur", title: "Krep Kumaş Düğmeli Uzun Tesettür Tunik", description: "Ayrobin krep, gizli düğme, yan yırtmaçlı. Standart beden aralığı.", packType: "SERI", assortment: { "38": 1, "40": 2, "42": 2, "44": 1 }, moqPacks: 3, attributes: { Kumaş: "Ayrobin Krep", Boy: "110 cm" }, colors: [["Vizon", 26], ["Siyah", 30], ["Lacivert", 14]], tiers: [[3, 33000], [12, 30500]], photo: "tunik" },
    { seller: "s2", category: "erkek-tisort", title: "Erkek Pike Polo Yaka Tişört (Koli 24'lü)", description: "Pike kumaş, 3 düğmeli polo yaka. Karışık beden 24'lü koli (S-XXL).", packType: "KOLI", piecesPerPack: 24, moqPacks: 1, attributes: { Kumaş: "Pike %100 Pamuk", Yaka: "Polo" }, colors: [["Lacivert", 15], ["Beyaz", 12], ["Bordo", 8]], tiers: [[1, 15500], [5, 14200], [15, 13300]], photo: "polo" },
    { seller: "s2", category: "triko", title: "Desenli Örme Triko Kazak", description: "Yün karışımlı, jakar desenli örme kazak. Sonbahar-kış koleksiyonu.", packType: "SERI", assortment: S, moqPacks: 2, attributes: { İçerik: "%30 Yün %70 Akrilik", Desen: "Jakar", Sezon: "Sonbahar/Kış" }, colors: [["Ekru", 24], ["Kahve", 18]], tiers: [[2, 38000], [10, 34500]], photo: "kazak" },
    { seller: "ayakkabi", category: "ayakkabi-canta", title: "Unisex Günlük Spor Ayakkabı", description: "Hafif EVA taban, nefes alan file üst. 37-44 numara serisi.", packType: "SERI", assortment: { "37": 1, "38": 1, "39": 2, "40": 2, "41": 2, "42": 2, "43": 1, "44": 1 }, moqPacks: 1, attributes: { Taban: "EVA", Üst: "File / suni deri" }, colors: [["Siyah", 30], ["Beyaz", 26]], tiers: [[1, 52000], [5, 48000], [15, 44500]], photo: "sneaker" },
    { seller: "ayakkabi", category: "ayakkabi-canta", title: "Hakiki Deri Postacı Çanta", description: "Bitkisel tabaklanmış hakiki deri, ayarlanabilir askı, el dikişi.", packType: "KOLI", piecesPerPack: 10, moqPacks: 1, attributes: { Malzeme: "Hakiki deri", Ölçü: "32x25x9 cm" }, colors: [["Taba", 20], ["Kahve", 14]], tiers: [[1, 38000], [5, 35000]], photo: "canta" },
    // ── Meyve & Sebze ──
    { seller: "hal", category: "sebze", title: "1. Sınıf Sofralık Domates (Kasa 10 kg)", description: "Kumluca serası, günlük hasat. Manav ve restoranlar için kasalı sevkiyat; frigorifik araçla.", packType: "KOLI", piecesPerPack: 10, unit: "kg", packName: "kasa", moqPacks: 5, attributes: { Sınıf: "1. sınıf", Menşei: "Kumluca, Antalya", Hasat: "Günlük" }, colors: [["Standart", 400]], tiers: [[5, 2200], [20, 1950], [50, 1750]], photo: "domates" },
    { seller: "hal", category: "sebze", title: "Silor Salatalık (Kasa 12 kg)", description: "Antalya serası, çıtır silor salatalık. Market ve manavlara.", packType: "KOLI", piecesPerPack: 12, unit: "kg", packName: "kasa", moqPacks: 5, attributes: { Sınıf: "1. sınıf", Menşei: "Finike, Antalya" }, colors: [["Standart", 300]], tiers: [[5, 1800], [20, 1600]], photo: "salatalik" },
    { seller: "hal", category: "meyve", title: "Starking Elma (Kasa 18 kg)", description: "Isparta ve Karaman bahçelerinden, soğuk hava deposundan çıkış.", packType: "KOLI", piecesPerPack: 18, unit: "kg", packName: "kasa", moqPacks: 3, attributes: { Kalibre: "70-80 mm", Menşei: "Isparta" }, colors: [["Kırmızı", 220], ["Golden", 140]], tiers: [[3, 2800], [15, 2500]], photo: "elma" },
    { seller: "hal", category: "meyve", title: "Napolyon Kiraz (Kasa 5 kg)", description: "Sezonun ilk kirazı, 26+ kalibre. Pastane ve manavlara günlük sevkiyat.", packType: "KOLI", piecesPerPack: 5, unit: "kg", packName: "kasa", moqPacks: 4, attributes: { Kalibre: "26+ mm", Menşei: "Afyon" }, colors: [["Standart", 120]], tiers: [[4, 12000], [20, 10800]], photo: "kiraz" },
    { seller: "mersin", category: "meyve", title: "Mersin Limonu (Kasa 15 kg)", description: "Kendi bahçemizden, mumlanmamış, kalibreli limon.", packType: "KOLI", piecesPerPack: 15, unit: "kg", packName: "kasa", moqPacks: 5, attributes: { Kalibre: "4-5", Menşei: "Mersin", İşlem: "Mumsuz" }, colors: [["Standart", 500]], tiers: [[5, 2500], [30, 2200]], photo: "limon" },
    { seller: "mersin", category: "meyve", title: "Washington Portakal (Kasa 15 kg)", description: "Sulu ve çekirdeksiz Washington portakalı. Kafe ve meyve suyu üreticilerine.", packType: "KOLI", piecesPerPack: 15, unit: "kg", packName: "kasa", moqPacks: 5, attributes: { Çeşit: "Washington", Menşei: "Mersin" }, colors: [["Standart", 450]], tiers: [[5, 1500], [30, 1300]], photo: "portakal" },
    { seller: "mersin", category: "meyve", title: "Yerli Anamur Muzu (Kasa 13 kg)", description: "Anamur seralarından yerli muz, olgunlaştırma odasından çıkış.", packType: "KOLI", piecesPerPack: 13, unit: "kg", packName: "kasa", moqPacks: 3, attributes: { Menşei: "Anamur, Mersin" }, colors: [["Standart", 160]], tiers: [[3, 5500], [15, 5000]], photo: "muz" },
    { seller: "konya", category: "sebze", title: "Konya Patatesi (Çuval 25 kg)", description: "Kızartmalık ve yemeklik, iri boy. Restoran ve marketlere çuvalda.", packType: "KOLI", piecesPerPack: 25, unit: "kg", packName: "çuval", moqPacks: 4, attributes: { Boy: "İri", Kullanım: "Kızartmalık / yemeklik", Menşei: "Konya" }, colors: [["Standart", 600]], tiers: [[4, 1200], [20, 1050]], photo: "patates" },
    // ── Gıda ──
    { seller: "konya", category: "bakliyat", title: "Kırmızı Mercimek (Çuval 25 kg)", description: "Elenmiş, taşı ayıklanmış futbol kırmızı mercimek.", packType: "KOLI", piecesPerPack: 25, unit: "kg", packName: "çuval", moqPacks: 2, attributes: { Tip: "Futbol", Menşei: "Konya" }, colors: STD, tiers: [[2, 4500], [10, 4200], [40, 3950]], photo: "mercimek" },
    { seller: "konya", category: "bakliyat", title: "Koçbaşı Nohut 9 mm (Çuval 25 kg)", description: "9 mm kalibre koçbaşı nohut, ayıklanmış.", packType: "KOLI", piecesPerPack: 25, unit: "kg", packName: "çuval", moqPacks: 2, attributes: { Kalibre: "9 mm", Menşei: "Konya" }, colors: STD, tiers: [[2, 5500], [10, 5200]], photo: "nohut" },
    { seller: "konya", category: "bakliyat", title: "Pilavlık Bulgur (Çuval 25 kg)", description: "Sarı buğdaydan, taş değirmen pilavlık bulgur.", packType: "KOLI", piecesPerPack: 25, unit: "kg", packName: "çuval", moqPacks: 2, attributes: { Tip: "Pilavlık", Menşei: "Karaman" }, colors: STD, tiers: [[2, 3200], [10, 2950]], photo: "bulgur" },
    { seller: "antep", category: "kuruyemis", title: "Kavrulmuş Antep Fıstığı (Koli 10 kg)", description: "Hasat taze, tuzlu kavrulmuş Antep fıstığı. Kuruyemişçilere 10 kg koli.", packType: "KOLI", piecesPerPack: 10, unit: "kg", packName: "koli", moqPacks: 1, attributes: { Menşei: "Gaziantep", Kavurma: "Tuzlu" }, colors: STD, tiers: [[1, 85000], [5, 81000]], photo: "fistik" },
    { seller: "antep", category: "kuruyemis", title: "Fıstıklı Çifte Kavrulmuş Lokum (Koli 10 kg)", description: "Bol Antep fıstıklı çifte kavrulmuş lokum, pastane ve kuruyemişçilere.", packType: "KOLI", piecesPerPack: 10, unit: "kg", packName: "koli", moqPacks: 1, attributes: { Fıstık: "%25" }, colors: STD, tiers: [[1, 18000], [5, 16500]], photo: "lokum" },
    { seller: "giresun", category: "kuruyemis", title: "Giresun Tombul İç Fındık (Koli 10 kg)", description: "Kooperatif üyelerinden çiğ iç fındık, 13-15 mm kalibre.", packType: "KOLI", piecesPerPack: 10, unit: "kg", packName: "koli", moqPacks: 1, attributes: { Kalibre: "13-15 mm", Menşei: "Giresun" }, colors: STD, tiers: [[1, 42000], [5, 39500]], photo: "findik" },
    { seller: "ege", category: "zeytin-yag", title: "Natürel Sızma Zeytinyağı (Teneke 5 L)", description: "Soğuk sıkım, asit oranı %0,5 altı. Restoran ve marketler için 5 litre teneke.", packType: "KOLI", piecesPerPack: 5, unit: "litre", packName: "teneke", moqPacks: 4, attributes: { Asit: "<%0,5", Hasat: "2026", Menşei: "Ege" }, colors: STD, tiers: [[4, 38000], [20, 35500]], photo: "zeytinyagi" },
    { seller: "ege", category: "zeytin-yag", title: "Gemlik Tipi Siyah Zeytin (Teneke 10 kg)", description: "Salamura, az tuzlu, 231-260 kalibre siyah zeytin.", packType: "KOLI", piecesPerPack: 10, unit: "kg", packName: "teneke", moqPacks: 2, attributes: { Kalibre: "231-260", Tuz: "Az tuzlu" }, colors: STD, tiers: [[2, 19000], [10, 17500]], photo: "zeytin" },
    { seller: "rize", category: "cay-kahve", title: "Rize Siyah Çay 1 kg (Koli 12 kg)", description: "Birinci hasat yaprak, kafe ve otel demlik çayı.", packType: "KOLI", piecesPerPack: 12, unit: "kg", packName: "koli", moqPacks: 1, attributes: { Hasat: "Birinci hasat", Menşei: "Rize" }, colors: STD, tiers: [[1, 24000], [10, 22500]], photo: "cay" },
    // ── Kırtasiye ──
    { seller: "tahtakale", category: "kirtasiye", title: "HB Kurşun Kalem (Koli 144 adet)", description: "Silgili, altıgen gövde HB kurşun kalem. Okul sezonu çok satan.", packType: "KOLI", piecesPerPack: 144, moqPacks: 2, attributes: { Sertlik: "HB", Gövde: "Altıgen, silgili" }, colors: STD, tiers: [[2, 350], [10, 310], [50, 275]], photo: "kursun-kalem" },
    { seller: "tahtakale", category: "kirtasiye", title: "12 Renk Kuru Boya Kalemi Seti (Koli 48 set)", description: "Kutulu 12 renk, kırılmaya dayanıklı uç.", packType: "KOLI", piecesPerPack: 48, moqPacks: 1, attributes: { Renk: "12", Uzunluk: "Tam boy" }, colors: STD, tiers: [[1, 4500], [5, 4100]], photo: "boya-kalemi" },
    { seller: "tahtakale", category: "kirtasiye", title: "Mavi Tükenmez Kalem 1.0 mm (Koli 200 adet)", description: "Akıcı mürekkep, 1.0 mm uç, şeffaf gövde.", packType: "KOLI", piecesPerPack: 200, moqPacks: 1, attributes: { Uç: "1.0 mm", Renk: "Mavi" }, colors: [["Mavi", 60], ["Siyah", 40], ["Kırmızı", 20]], tiers: [[1, 450], [10, 390]], photo: "tukenmez" },
    { seller: "tahtakale", category: "kirtasiye", title: "Beyaz Teknik Silgi (Koli 240 adet)", description: "Ftalatsız, iz bırakmayan beyaz silgi.", packType: "KOLI", piecesPerPack: 240, moqPacks: 1, attributes: { Malzeme: "PVC, ftalatsız" }, colors: STD, tiers: [[1, 200], [10, 170]], photo: "silgi" },
    { seller: "tahtakale", category: "kagit-defter", title: "A4 Spiralli Kareli Defter 80 Yaprak (Koli 50)", description: "70 gr kağıt, plastik kapak, spiralli.", packType: "KOLI", piecesPerPack: 50, moqPacks: 2, attributes: { Ebat: "A4", Yaprak: "80", Çizgi: "Kareli" }, colors: STD, tiers: [[2, 2800], [10, 2550]], photo: "defter" },
    { seller: "tahtakale", category: "kagit-defter", title: "A4 Fotokopi Kağıdı 80 gr (Koli 5 top)", description: "500 yapraklık top, 80 gr/m² beyaz fotokopi kağıdı.", packType: "KOLI", piecesPerPack: 5, unit: "paket", packName: "koli", moqPacks: 4, attributes: { Gramaj: "80 gr/m²", Top: "500 yaprak" }, colors: STD, tiers: [[4, 16000], [20, 14800]] },
    // ── Oyuncak ──
    { seller: "tahtakale", category: "oyuncak", title: "Metal Döküm Oyuncak Araba (Koli 48)", description: "Çek-bırak, metal gövde, 1:36 ölçek. 3+ yaş, CE belgeli.", packType: "KOLI", piecesPerPack: 48, moqPacks: 1, attributes: { Ölçek: "1:36", Yaş: "3+", Belge: "CE" }, colors: [["Karışık renk", 40]], tiers: [[1, 3800], [5, 3400]], photo: "oyuncak-araba" },
    { seller: "tahtakale", category: "oyuncak", title: "100 Parça Yapı Blokları (Koli 24)", description: "Büyük boy, okul öncesi yapı blokları. BPA içermez.", packType: "KOLI", piecesPerPack: 24, moqPacks: 1, attributes: { Parça: "100", Yaş: "2+" }, colors: STD, tiers: [[1, 9500], [5, 8700]], photo: "lego-blok" },
    { seller: "tahtakale", category: "oyuncak", title: "Peluş Ayı 30 cm (Koli 24)", description: "Yumuşak peluş, yıkanabilir, kurdeleli.", packType: "KOLI", piecesPerPack: 24, moqPacks: 1, attributes: { Boy: "30 cm", Yaş: "0+" }, colors: [["Kahve", 30], ["Krem", 20]], tiers: [[1, 12000], [5, 10900]], photo: "pelus" },
    // ── Ev & Yaşam ──
    { seller: "denizli", category: "ev-tekstili", title: "%100 Pamuk Banyo Havlusu 70x140 (Koli 24)", description: "Denizli dokuma, 500 gr/m², yumuşak ve emici. Otel ve ev tekstili mağazaları için.", packType: "KOLI", piecesPerPack: 24, moqPacks: 1, attributes: { Malzeme: "%100 Pamuk", Gramaj: "500 gr/m²", Ölçü: "70x140 cm" }, colors: [["Beyaz", 40], ["Hardal", 18], ["Gri", 22]], tiers: [[1, 15000], [5, 13800], [20, 12900]], photo: "havlu" },
    { seller: "denizli", category: "ev-tekstili", title: "Ranforce Çift Kişilik Nevresim Takımı (Koli 10)", description: "%100 pamuk ranforce, nevresim + çarşaf + 2 yastık kılıfı.", packType: "KOLI", piecesPerPack: 10, moqPacks: 1, attributes: { Kumaş: "Ranforce %100 Pamuk", Ebat: "Çift kişilik" }, colors: [["Beyaz", 25], ["Gri", 15]], tiers: [[1, 65000], [5, 60000]], photo: "nevresim" },
    { seller: "zuccaciye", category: "zuccaciye", title: "İnce Belli Çay Bardağı (Koli 72 adet)", description: "Isıya dayanıklı cam, klasik ince belli. Kafe ve lokantalar için.", packType: "KOLI", piecesPerPack: 72, moqPacks: 2, attributes: { Hacim: "100 ml", Malzeme: "Temperli cam" }, colors: STD, tiers: [[2, 900], [10, 800]], photo: "cay-bardagi" },
    { seller: "zuccaciye", category: "zuccaciye", title: "Paslanmaz Çelik Tencere 24 cm (Koli 6)", description: "Kapsül taban, indüksiyon uyumlu, cam kapaklı.", packType: "KOLI", piecesPerPack: 6, moqPacks: 1, attributes: { Çap: "24 cm", Taban: "Kapsül, indüksiyon" }, colors: STD, tiers: [[1, 42000], [5, 38500]], photo: "tencere" },
    { seller: "zuccaciye", category: "zuccaciye", title: "Porselen Servis Tabağı 26 cm (Koli 24)", description: "Bulaşık makinesine dayanıklı, otel tipi beyaz porselen.", packType: "KOLI", piecesPerPack: 24, moqPacks: 1, attributes: { Çap: "26 cm", Malzeme: "Porselen" }, colors: STD, tiers: [[1, 5500], [5, 5000]], photo: "tabak" },
    // ── Kozmetik & Temizlik ──
    { seller: "isparta", category: "kozmetik", title: "Doğal Zeytinyağlı Sabun 150 g (Koli 48)", description: "Soğuk işlem, katkısız zeytinyağlı sabun.", packType: "KOLI", piecesPerPack: 48, moqPacks: 1, attributes: { Gramaj: "150 g", İçerik: "Zeytinyağı" }, colors: [["Zeytinyağlı", 40], ["Gül", 30]], tiers: [[1, 2800], [5, 2500]], photo: "sabun" },
    { seller: "isparta", category: "kozmetik", title: "Isparta Gül Suyu 250 ml (Koli 24)", description: "Yağ gülünden buhar damıtma, %100 doğal gül suyu.", packType: "KOLI", piecesPerPack: 24, moqPacks: 1, attributes: { Hacim: "250 ml", Menşei: "Isparta" }, colors: STD, tiers: [[1, 4500], [5, 4000]] },
    { seller: "isparta", category: "temizlik", title: "Sıvı Bulaşık Deterjanı 4 L (Koli 4)", description: "Limon kokulu, konsantre sıvı bulaşık deterjanı.", packType: "KOLI", piecesPerPack: 4, moqPacks: 2, attributes: { Hacim: "4 L", Koku: "Limon" }, colors: STD, tiers: [[2, 11000], [10, 9900]] },
    // ── Ambalaj ──
    { seller: "ambalaj", category: "ambalaj", title: "E-ticaret Kargo Kolisi 30x20x15 (Paket 50)", description: "3 katlı oluklu mukavva, kendinden kilitli. E-ticaret satıcıları için.", packType: "KOLI", piecesPerPack: 50, packName: "paket", moqPacks: 4, attributes: { Ölçü: "30x20x15 cm", Kat: "3 kat oluklu" }, colors: STD, tiers: [[4, 1200], [20, 1050], [100, 920]], photo: "koli" },
    { seller: "ambalaj", category: "ambalaj", title: "Kraft Kağıt Poşet Bükme Saplı (Koli 250)", description: "90 gr kraft kağıt, bükme saplı, 26x32 cm.", packType: "KOLI", piecesPerPack: 250, moqPacks: 1, attributes: { Ölçü: "26x32x12 cm", Kağıt: "90 gr kraft" }, colors: [["Kahverengi", 60], ["Beyaz", 40]], tiers: [[1, 280], [5, 245]], photo: "kraft-poset" },
    { seller: "ambalaj", category: "ambalaj", title: "Streç Film 17 Mikron 50 cm (Koli 6 rulo)", description: "Palet sarma streç film, 2,5 kg rulo.", packType: "KOLI", piecesPerPack: 6, moqPacks: 1, attributes: { Kalınlık: "17 mikron", En: "50 cm" }, colors: STD, tiers: [[1, 32000], [5, 29500]] },
    // ── Elektronik ──
    { seller: "perpa", category: "elektronik-aksesuar", title: "USB-C Hızlı Şarj Kablosu 1 m (Koli 50)", description: "3A hızlı şarj, örgülü kablo, 2 yıl garanti.", packType: "KOLI", piecesPerPack: 50, moqPacks: 1, attributes: { Akım: "3A", Uzunluk: "1 m", Garanti: "2 yıl" }, colors: [["Siyah", 60], ["Beyaz", 40]], tiers: [[1, 3800], [5, 3400], [20, 3050]], photo: "sarj-kablosu" },
    { seller: "perpa", category: "elektronik-aksesuar", title: "Kablolu Kulak İçi Kulaklık 3.5 mm (Koli 50)", description: "Mikrofonlu, 3.5 mm jak, silikon kulaklık uçları.", packType: "KOLI", piecesPerPack: 50, moqPacks: 1, attributes: { Bağlantı: "3.5 mm", Mikrofon: "Var" }, colors: [["Beyaz", 50], ["Siyah", 40]], tiers: [[1, 6500], [5, 5900]], photo: "kulaklik" },
    { seller: "perpa", category: "elektronik-aksesuar", title: "10.000 mAh Powerbank (Koli 20)", description: "Çift USB çıkış, LED göstergeli, CE belgeli.", packType: "KOLI", piecesPerPack: 20, moqPacks: 1, attributes: { Kapasite: "10.000 mAh", Çıkış: "2x USB-A + USB-C" }, colors: [["Siyah", 20], ["Beyaz", 15]], tiers: [[1, 42000], [5, 38500]] },
    // ── Yapı & Hırdavat ──
    { seller: "karakoy", category: "hirdavat", title: "Sunta Vidası 4x40 Kutu 1000'li (Koli 10 kutu)", description: "Çinko kaplı, yıldız başlı sunta vidası.", packType: "KOLI", piecesPerPack: 10, moqPacks: 1, attributes: { Ölçü: "4x40 mm", Kaplama: "Çinko" }, colors: STD, tiers: [[1, 18500], [5, 16900]], photo: "vida" },
    { seller: "karakoy", category: "hirdavat", title: "18V Akülü Darbeli Matkap (Koli 4)", description: "2 akü + şarj cihazı, çantalı set, 2 yıl garanti.", packType: "KOLI", piecesPerPack: 4, moqPacks: 1, attributes: { Voltaj: "18V", Akü: "2 x 2.0 Ah", Garanti: "2 yıl" }, colors: STD, tiers: [[1, 145000], [3, 136000]], photo: "matkap" },
  ];

  // Ek katalog (seed-extra + seed-more-*): bilinmeyen kategori/satıcı ya da aynı satıcıda tekrar eden başlık atlanır
  for (const it of MORE.items) {
    if (!CATEGORIES.some(([slug]) => slug === it.category) || !sid[it.seller] || items.some((x) => x.title === it.title && x.seller === it.seller)) {
      console.warn(`[seed] ek ürün atlandı: ${it.title} (${it.category}/${it.seller})`);
      continue;
    }
    items.push(it as P);
  }

  // Numune / tek adet / sevk süresi: sektöre göre gerçekçi varsayılanlar
  const FRESH = ["meyve", "sebze", "et-tavuk", "sut-peynir"];
  const DROPSHIP = ["Tekstil", "Elektronik", "Kozmetik & Temizlik", "Oyuncak", "Ev & Yaşam", "Mobilya", "Aksesuar", "Pet", "Spor & Outdoor", "Bebek", "Otomotiv", "Sağlık"];
  const COST_RATIO: Record<string, number> = { Tekstil: 0.66, "Meyve & Sebze": 0.84, Gıda: 0.8, Elektronik: 0.78, Ambalaj: 0.76, Kırtasiye: 0.72, "Ev & Yaşam": 0.7 };
  const extras = (it: P) => {
    const sector = CATEGORIES.find(([slug]) => slug === it.category)![2];
    const fresh = FRESH.includes(it.category);
    return {
      sampleAvailable: !fresh && it.unit !== "kg",
      samplePrice: !fresh ? Math.round((it.tiers[0]![1] * 1.3) / 100) * 100 : null,
      dropshipAvailable: DROPSHIP.includes(sector) && it.unit !== "kg",
      leadTimeDays: fresh ? 1 : sector === "Tekstil" ? 3 : 2,
      // Demo maliyeti: en derin kademe fiyatının sektöre göre tipik oranı (toptan marjı ince)
      unitCost: Math.round(it.tiers[it.tiers.length - 1]![1] * (COST_RATIO[sector] ?? 0.74)),
    };
  };
  const PHOTOS = { ...(photos as Record<string, { url: string; artist: string; license: string; page: string }>), ...MORE.photos };
  const productIdByTitle: Record<string, { id: string; seller: string }> = {};
  for (const it of items) {
    const piecesPerPack =
      it.packType === "SERI" ? Object.values(it.assortment!).reduce((a, b) => a + b, 0) : it.piecesPerPack!;
    const photo = it.photo ? PHOTOS[it.photo] : undefined;
    const sellerId = sid[it.seller]!;
    const [p] = await db
      .insert(products)
      .values({
        sellerOrgId: sellerId,
        categoryId: cat(it.category),
        title: it.title,
        description: it.description,
        packType: it.packType,
        assortment: it.assortment ?? null,
        piecesPerPack,
        unit: it.unit ?? "adet",
        packName: it.packType === "SERI" ? "seri" : (it.packName ?? "koli"),
        moqPacks: it.moqPacks,
        vatRate: catVat(it.category),
        vatIncluded: it.vatIncluded ?? false,
        attributes: it.attributes,
        images: photo ? [imageUrl(photo.url)] : [],
        imageCredit: photo ? { artist: photo.artist, license: photo.license, page: photo.page } : null,
        ...extras(it),
      })
      .returning();
    productIdByTitle[it.title] = { id: p!.id, seller: sellerId };
    await db.insert(productVariants).values(it.colors.map(([color, stockPacks]) => ({ productId: p!.id, color, stockPacks })));
    await db.insert(priceTiers).values(it.tiers.map(([minPacks, unitPrice]) => ({ productId: p!.id, minPacks, unitPrice })));
  }

  // ── Örnek değerlendirmeler (platform öncesi geçmişten taşınmış; sipariş bağlantısız) ──
  const reviewers = [];
  for (const [i, [legalName, city]] of ([["Kaya Market Ltd.", "Ankara"], ["Lezzet Durağı Lokantası", "Bursa"], ["Okul Yolu Kırtasiye", "Eskişehir"], ["Moda Sepeti E-Ticaret", "İstanbul"], ["Yeşil Manav", "İzmir"], ["Kafe Bahar", "Antalya"]] as const).entries()) {
    const [r] = await db
      .insert(organizations)
      .values({ type: "BUYER", legalName, taxIdType: "VKN", taxId: vkn(String(500000000 + i * 104729).padStart(9, "0")), taxOffice: city, city, verificationStatus: "VERIFIED", verifiedAt: now })
      .returning();
    reviewers.push(r!.id);
  }
  const R: [string, number, number, number, string, string?][] = [
    ["Kruvaze Yaka Kuşaklı Viskon Midi Elbise", 5, 5, 4, "Kumaş kalitesi fotoğraftaki gibi, dikişler temiz. 3. siparişimiz.", "Teşekkür ederiz, yeni sezon renkleri de yakında yayında."],
    ["Kruvaze Yaka Kuşaklı Viskon Midi Elbise", 4, 5, 5, "Seri dağılımı tam geldi, Trendyol'da iyi satıyor. Beden tablosu biraz dar."],
    ["Oversize Basic Penye Tişört 30/1 Süprem", 5, 4, 5, "Fiyat/performans çok iyi, yıkamada çekme yapmadı."],
    ["1. Sınıf Sofralık Domates (Kasa 10 kg)", 5, 5, 5, "Ertesi sabah lokantadaydı, kasalarda ezik yok.", "Her sabah 05:00 yüklemesiyle çıkıyoruz, ilginiz için sağ olun."],
    ["1. Sınıf Sofralık Domates (Kasa 10 kg)", 4, 5, 4, "Kalite iyi, bir kasada birkaç yumuşak domates vardı, satıcı hemen telafi etti."],
    ["Mersin Limonu (Kasa 15 kg)", 5, 5, 5, "Mumsuz olması kafemiz için çok önemliydi. Sulu ve iri."],
    ["Kırmızı Mercimek (Çuval 25 kg)", 5, 4, 5, "Taş çıkmadı, ayıklama gerçekten iyi."],
    ["HB Kurşun Kalem (Koli 144 adet)", 4, 5, 5, "Okul sezonu öncesi 20 koli aldık, kırık çıkmadı.", "Eylül için stoklarımız hazır, toplu alımlarda kademe fiyatı geçerli."],
    ["%100 Pamuk Banyo Havlusu 70x140 (Koli 24)", 5, 5, 4, "Otel için aldık, emiciliği çok iyi. Kargo bir gün gecikti."],
    ["İnce Belli Çay Bardağı (Koli 72 adet)", 5, 5, 5, "72'lik kolide tek kırık yok, ambalaj çok sağlam."],
    ["E-ticaret Kargo Kolisi 30x20x15 (Paket 50)", 5, 5, 5, "Mağazamızın standart kolisi oldu, sağlam ve ucuz."],
    ["USB-C Hızlı Şarj Kablosu 1 m (Koli 50)", 4, 4, 5, "Hızlı şarj destekliyor, iade oranımız çok düşük."],
    ["Natürel Sızma Zeytinyağı (Teneke 5 L)", 5, 5, 5, "Restoranımızda kullanıyoruz, tadı ve kokusu harika."],
    ["Kavrulmuş Antep Fıstığı (Koli 10 kg)", 5, 4, 4, "Fıstıklar iri ve taze, kavurma kıvamı tam."],
  ];
  for (const [i, [title, q, sv, d, comment, reply]] of R.entries()) {
    const p = productIdByTitle[title];
    if (!p) continue;
    await db.insert(reviews).values({
      buyerOrgId: reviewers[i % reviewers.length]!,
      sellerOrgId: p.seller,
      productId: p.id,
      ratingQuality: q,
      ratingService: sv,
      ratingDelivery: d,
      comment,
      sellerReply: reply ?? null,
      sellerRepliedAt: reply ? now : null,
      createdAt: new Date(now.getTime() - (i + 1) * 3 * 86_400_000),
    });
  }

  // ── Örnek teklif talepleri (RFQ) ──
  const day = 86_400_000;
  const RFQ: [number | "b1", string, string, string, number, string, number | null, string, number][] = [
    ["b1", "kadin-elbise", "Yazlık keten gömlek elbise, 6 renk", "S-XL seri, butik etiketi dikilebilir. Mayıs başı teslim.", 240, "adet", 26000, "İzmir", 21],
    [0, "kirtasiye", "Okul sezonu için 3.000 adet HB kurşun kalem", "Silgili olursa tercih sebebi. Logolu kutu baskısı opsiyonel.", 3000, "adet", 450, "Ankara", 30],
    [1, "sebze", "Lokanta için haftalık 300 kg domates + 100 kg biber", "Her pazartesi teslim, 4 hafta boyunca düzenli alım.", 400, "kg", 2200, "Bursa", 7],
    [5, "cay-kahve", "Kafe için 50 kg Rize çayı (Haziran hasadı)", "Koli veya 5 kg'lık paketler olabilir.", 50, "kg", null, "Antalya", 14],
    [3, "ambalaj", "E-ticaret kolisi 30x20x15, 5.000 adet, logolu", "Tek renk logo baskısı, çift oluklu.", 5000, "adet", 900, "İstanbul", 20],
    [4, "meyve", "Manav için 200 kg Finike portakalı", "Sulu, kabuğu ince. Kasa olarak.", 200, "kg", 1800, "İzmir", 5],
  ];
  const rfqIds: string[] = [];
  for (const [i, [who, slug, title, description, quantity, unit, target, city, neededIn]] of RFQ.entries()) {
    const [r] = await db
      .insert(rfqs)
      .values({
        buyerOrgId: who === "b1" ? b1.id : reviewers[who]!,
        categoryId: cat(slug),
        title,
        description,
        quantity,
        unit,
        targetUnitPrice: target,
        deliveryCity: city,
        neededBy: new Date(now.getTime() + neededIn * day),
        createdAt: new Date(now.getTime() - (i + 1) * 5 * 3_600_000),
      })
      .returning();
    rfqIds.push(r!.id);
  }
  // Alıcının kendi talebine iki teklif gelmiş olsun (karşılaştırma ekranı dolu görünsün)
  await db.insert(rfqQuotes).values([
    { rfqId: rfqIds[0]!, sellerOrgId: s2.id, unitPrice: 24500, leadTimeDays: 10, note: "6 renk mümkün, butik etiketi ücretsiz dikilir. Numune 2 günde kargoda." },
    { rfqId: rfqIds[0]!, sellerOrgId: sid.ayakkabi ?? s2.id, unitPrice: 27900, leadTimeDays: 5, note: "Hazır stoktan 5 iş gününde gönderim." },
  ].filter((q, i, a) => a.findIndex((x) => x.sellerOrgId === q.sellerOrgId) === i));
  void s3;

  // ── Eşleştirme motorunun öğrendiği geçmiş sohbetler (sentetik, mobilya hırdavatı) ──
  await seedTradeConversations(db, sid, now);
  return { seeded: true };
}

/** data/synthetic/conversations.jsonl varsa (npm run synth / LLM ile yeniden yazılmış sürüm) onu, yoksa aynı tohumla üretileni yükler */
export function loadSyntheticConversations(): SynthConversation[] {
  const file = new URL("../data/synthetic/conversations.jsonl", import.meta.url);
  if (existsSync(file))
    return readFileSync(file, "utf8")
      .split("\n")
      .filter(Boolean)
      .map((l) => JSON.parse(l) as SynthConversation);
  return generateDataset();
}

async function seedTradeConversations(db: Db, sid: Record<string, string>, now: Date) {
  const rows = loadSyntheticConversations()
    .filter((c) => sid[c.sellerKey])
    .map((c) => ({
      externalId: c.id,
      sellerOrgId: sid[c.sellerKey]!,
      family: c.family,
      categorySlug: c.category,
      productTitle: c.productTitle,
      buyerType: c.buyer.type,
      buyerCity: c.buyer.city,
      quantity: c.quantity,
      unitPrice: c.unitPrice,
      messages: c.messages,
      outcome: c.outcome,
      reason: c.reason,
      turningPoint: c.turningPoint,
      facts: c.facts,
      synthetic: true,
      source: c.source,
      startedAt: new Date(now.getTime() - c.daysAgo * 86_400_000),
    }));
  for (let i = 0; i < rows.length; i += 250) await db.insert(tradeConversations).values(rows.slice(i, i + 250));
}
