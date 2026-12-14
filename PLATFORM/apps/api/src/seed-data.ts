import { DEMO_PHONES } from "./modules/operator/demo-lines";
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { eq } from "drizzle-orm";
import type { Db } from "./db/client";
import { isValidVkn, LEGAL_VERSION, planFor } from "@tedarikhub/shared";
import { categories, consents, organizations, orgAiDocuments, priceTiers, products, productVariants, reviews, rfqQuotes, rfqs, tradeConversations, users } from "./db/schema";
import { generateDataset, type SynthConversation } from "./synthetic/generate";
import photos from "./seed-photos.json";
import titlePhotos from "./seed-photos-titles.json";
import { hashPassword } from "./lib/core";
import { seedHsCodes } from "./modules/hs/hs";
import { ALL_ITEMS, CATEGORIES, SELLERS, type P, type SeedPhoto } from "./seed-catalog";

/** Katalog fotoğrafı web uygulamasında önbelleklenmişse (apps/web/public/img/catalog) yerel yolu, yoksa Commons adresini döndürür */
const CATALOG_DIR = new URL("../../web/public/img/catalog/", import.meta.url);
const imageUrl = (remote: string) => {
  const name = createHash("sha1").update(remote).digest("hex").slice(0, 16) + ".jpg";
  return existsSync(new URL(name, CATALOG_DIR)) ? `/img/catalog/${name}` : remote;
};

/**
 * Geliştirme / demo verisi (mobilya ve hırdavat). Buradaki hesaplar YALNIZCA yerel geliştirme içindir.
 * Şifre tüm demo hesaplarda aynı: DEMO_PASSWORD
 */
export const DEMO_PASSWORD = "Demo12345!";
export const DEMO_ACCOUNTS = {
  admin: "ops@tedarikhub.test",
  /** Alıcı: otel ve ofis projelerine mobilya alan proje firması (Kerem) */
  buyer: "proje@tedarikhub.test",
  /** Satıcı: İnegöl'de masif ahşap mobilya üreticisi */
  seller1: "demir-ahsap@tedarikhub.test",
  /** Satıcı: mobilya aksesuarı toptancısı (menteşe, ray, kulp) */
  seller2: "kaya-aksesuar@tedarikhub.test",
  /** Satıcı: doğrulama bekleyen küçük atölye (Ayşe) — profil asistanı ve belge kontrolü demosu */
  seller3: "ozturk-atolye@tedarikhub.test",
};

/**
 * Var olan demo veritabanını (içe aktarılan katalogları silmeden) güncel paket kurallarına getirir:
 * satıcıların güvenli ödeme bedeli paketinin oranı olur, demo alıcı Gümüş Paket paketinde başlar.
 */
async function syncDemoMembership(db: Db) {
  const sellers = await db.query.organizations.findMany({ where: eq(organizations.type, "SELLER") });
  for (const o of sellers) {
    const rate = planFor(o.membershipTier).feeRateBps;
    if (o.platformFeeRateOverride !== rate) await db.update(organizations).set({ platformFeeRateOverride: rate }).where(eq(organizations.id, o.id));
  }
  const buyer = await db.query.users.findFirst({ where: eq(users.email, DEMO_ACCOUNTS.buyer) });
  if (buyer) {
    const org = await db.query.organizations.findFirst({ where: eq(organizations.id, buyer.orgId) });
    if (org && org.membershipTier === "BASLANGIC" && !org.membershipRenewsAt)
      await db
        .update(organizations)
        .set({ membershipTier: "GUMUS", membershipPeriod: "YEARLY", membershipRenewsAt: new Date(Date.now() + 200 * 86_400_000) })
        .where(eq(organizations.id, org.id));
  }
}

/** Tohumda demo hesaplara verilen onaylar (kurgusal firmalar). Gerçek kullanıcılar kayıtta kendisi seçer. */
const DEMO_CONSENT_KINDS = ["aydinlatma", "uyelik", "ai_yurtdisi", "sohbet_analizi"] as const;
const DEMO_EMAIL_DOMAIN = "@tedarikhub.test";

/**
 * KVKK onayları eklenmeden önce tohumlanmış demo veritabanlarında demo hesapların hiç onay kaydı yoktu; yapay zekâ kapısı
 * (AI_CONSENT_REQUIRED) bu yüzden her model çağrısını engelleyip kural yedeğine düşürüyordu. Yalnızca tohum e-posta alan adındaki
 * demo kullanıcılar için, hiç kaydı olmayan onay türlerini ekler. Kullanıcının bilerek geri aldığı bir onaya dokunmaz.
 */
async function syncDemoConsents(db: Db) {
  const demoUsers = (await db.select({ id: users.id, orgId: users.orgId, email: users.email }).from(users)).filter((u) => u.email.endsWith(DEMO_EMAIL_DOMAIN));
  if (!demoUsers.length) return;
  const have = await db.select({ userId: consents.userId, kind: consents.kind }).from(consents);
  const seen = new Set(have.map((c) => `${c.userId}:${c.kind}`));
  const now = new Date();
  const missing = demoUsers.flatMap((u) =>
    DEMO_CONSENT_KINDS.filter((kind) => !seen.has(`${u.id}:${kind}`)).map((kind) => ({ userId: u.id, orgId: u.orgId, kind, granted: true, version: LEGAL_VERSION, channel: "tohum", createdAt: now })),
  );
  if (missing.length) await db.insert(consents).values(missing);
}

/**
 * Tohumda fotoğrafı tanımlı olup veritabanında fotoğrafsız kalan demo ürünlerine fotoğrafını ekler
 * (ör. Demir Ahşap'ın ürünleri ilk tohumda fotoğrafsızdı; mağaza sayfası boş kapaklarla görünüyordu).
 * Yalnızca hiç fotoğrafı olmayan ürüne dokunur; satıcının yüklediği fotoğraf korunur.
 */
async function syncDemoPhotos(db: Db) {
  const PHOTOS = photos as Record<string, SeedPhoto>;
  const byTitle = new Map(ALL_ITEMS.filter((it) => it.photo && PHOTOS[it.photo]).map((it) => [it.title, PHOTOS[it.photo!]!]));
  const bare = (await db.select({ id: products.id, title: products.title, images: products.images }).from(products)).filter(
    (p) => !(p.images as string[] | null)?.length && byTitle.has(p.title),
  );
  for (const p of bare) {
    const photo = byTitle.get(p.title)!;
    await db
      .update(products)
      .set({ images: [imageUrl(photo.url)], imageCredit: { artist: photo.artist, license: photo.license, page: photo.page } })
      .where(eq(products.id, p.id));
  }
}

/** Demo hesaplara kurgusal telefon numarası (operatör sinyali demosu). Kullanıcının girdiği numaraya dokunmaz. */
async function syncDemoPhones(db: Db) {
  for (const [email, phone] of Object.entries(DEMO_PHONES)) {
    const u = await db.query.users.findFirst({ where: eq(users.email, email) });
    if (u && !u.phone) await db.update(users).set({ phone }).where(eq(users.id, u.id));
  }
}

export async function seed(db: Db) {
  await seedHsCodes(db);
  const existing = await db.query.users.findFirst({ where: eq(users.email, DEMO_ACCOUNTS.admin) });
  if (existing) {
    await syncDemoMembership(db);
    await syncDemoConsents(db);
    await syncDemoPhotos(db);
    await syncDemoPhones(db);
    return { seeded: false };
  }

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
  const b1 = await org(DEMO_ACCOUNTS.buyer, "Kerem Yıldırım", {
    type: "BUYER",
    legalName: "Yıldırım Otel ve Ofis Proje Mobilyası Ltd. Şti.",
    taxId: vkn("948012345"),
    taxOffice: "Çankaya",
    city: "Ankara",
    district: "Çankaya",
    verificationStatus: "VERIFIED",
    verifiedAt: now,
  });
  // Demo alıcı Gümüş Paket paketinde (Altın Paket'ya yükseltme gösterilebilsin)
  await db
    .update(organizations)
    .set({ membershipTier: "GUMUS", membershipPeriod: "YEARLY", membershipRenewsAt: new Date(now.getTime() + 200 * 86_400_000) })
    .where(eq(organizations.id, b1.id));
  const s1 = await org(DEMO_ACCOUNTS.seller1, "Mehmet Demir", {
    type: "SELLER",
    legalName: "Demir Ahşap Mobilya San. Ltd. Şti.",
    taxId: "4765432103",
    taxOffice: "İnegöl",
    city: "Bursa",
    district: "İnegöl",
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
    legalName: "Kaya Mobilya Aksesuar Toptan A.Ş.",
    taxId: "1234567890",
    taxOffice: "İkitelli",
    city: "İstanbul",
    district: "Başakşehir / Masko",
    sellerKind: "WHOLESALER",
    iban: "TR330006100519786457841326",
    pspSubMerchantKey: "sm_demo_s2",
    verificationStatus: "VERIFIED",
    verificationMethod: "FIELD_VISIT",
    verifiedAt: now,
  });
  const s3 = await org(DEMO_ACCOUNTS.seller3, "Ayşe Öztürk", {
    type: "SELLER",
    legalName: "Öztürk Ahşap Atölyesi",
    taxId: "0010101012",
    taxOffice: "İnegöl",
    city: "Bursa",
    district: "İnegöl",
    sellerKind: "MANUFACTURER",
    iban: "TR330006100519786457841326",
    verificationStatus: "PENDING", // onay bekleyen satıcı: profilini AI profil asistanıyla tamamlar
  });

  await db.update(organizations).set({
    profile: { about: "1998'den beri İnegöl'de masif ahşap sandalye, yemek masası ve yatak odası mobilyası. Kendi CNC ve döşeme atölyemizde otel ve restoran projelerine üretim.", foundedYear: 1998, employees: "70-90", capacity: "Aylık 600 sandalye, 120 masa", certificates: ["ISO 9001", "E1", "FSC"], mainProducts: ["Ahşap sandalye", "Yemek masası", "Gardırop", "Komodin"] },
    capability: { aylik_kapasite: 600, moq: 20, termin_gun: 21, calisan_sayisi: 85, makine_parki: "CNC router 2, kenar bantlama 3, döşeme hattı 2, vakumlu pres", sertifikalar: ["ISO_9001", "E1", "FSC"], teslim_sehirleri: ["tum_turkiye"], ihracat_ulkeleri: ["Almanya", "Irak", "Azerbaycan"] },
    responseRateBps: 9600, onTimeRateBps: 9700, avgResponseMinutes: 18,
  }).where(eq(organizations.id, s1.id));
  await db.update(organizations).set({
    profile: { about: "Masko'da 3 katlı depo. Mobilya üreticilerine menteşe, çekmece rayı, kulp, ayak ve tekerlek; aynı gün sevkiyat.", foundedYear: 2009, employees: "15-25", capacity: "Günlük 300 koli sevkiyat", mainProducts: ["Menteşe", "Çekmece rayı", "Kulp", "Mobilya ayağı"] },
    capability: { moq: 100, termin_gun: 2, sertifikalar: [], teslim_sehirleri: ["tum_turkiye"] },
    responseRateBps: 9100, onTimeRateBps: 9400, avgResponseMinutes: 35,
  }).where(eq(organizations.id, s2.id));

  // ── Mobilya ve hırdavat satıcıları (Türkiye geneli) ──
  const sid: Record<string, string> = { s1: s1.id, s2: s2.id, s3: s3.id };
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
      capability: sl.capability ?? null,
      responseRateBps: sl.resp,
      onTimeRateBps: sl.onTime,
      avgResponseMinutes: sl.mins,
    });
    sid[sl.key] = o.id;
  }

  // Üyelik paketleri: demo satıcı (s1) Gümüş — Altın'a yükseltme akışı gösterilebilsin
  const TIERS: Record<string, "GUMUS" | "ALTIN"> = { s1: "GUMUS" };
  for (const m of SELLERS) if (m.tier) TIERS[m.key] = m.tier;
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

  // Numune / sevk süresi / maliyet: mobilya üretimden (termin uzun), hırdavat stoktan
  const COST_RATIO: Record<string, number> = { Mobilya: 0.7, Hırdavat: 0.76 };
  const extras = (it: P) => {
    const sector = CATEGORIES.find(([slug]) => slug === it.category)![2];
    const furniture = sector === "Mobilya";
    return {
      sampleAvailable: furniture ? (it.piecesPerPack ?? 1) > 1 : true,
      samplePrice: Math.round((it.tiers[0]![1] * 1.3) / 100) * 100,
      dropshipAvailable: furniture && (it.piecesPerPack ?? 1) === 1,
      leadTimeDays: furniture ? 5 : 2,
      unitCost: Math.round(it.tiers[it.tiers.length - 1]![1] * (COST_RATIO[sector] ?? 0.74)),
    };
  };
  const PHOTOS = photos as Record<string, SeedPhoto>;
  const productIdByTitle: Record<string, { id: string; seller: string }> = {};
  for (const it of ALL_ITEMS) {
    const sellerId = sid[it.seller];
    if (!sellerId || !CATEGORIES.some(([slug]) => slug === it.category)) {
      console.warn(`[seed] ürün atlandı: ${it.title} (${it.category}/${it.seller})`);
      continue;
    }
    const piecesPerPack =
      it.packType === "SERI" ? Object.values(it.assortment!).reduce((a, b) => a + b, 0) : it.piecesPerPack!;
    // Önce ürüne özgü fotoğraf (aynı ailedeki ürünler farklı görünsün), yoksa aile fotoğrafı
    const photo = (titlePhotos as Record<string, SeedPhoto>)[it.title] ?? (it.photo ? PHOTOS[it.photo] : undefined);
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
        hs6: it.hs6 ?? null,
        images: photo ? [imageUrl(photo.url)] : [],
        imageCredit: photo ? { artist: photo.artist, license: photo.license, page: photo.page } : null,
        ...extras(it),
      })
      .returning();
    productIdByTitle[it.title] = { id: p!.id, seller: sellerId };
    await db.insert(productVariants).values(it.colors.map(([color, stockPacks]) => ({ productId: p!.id, color, stockPacks })));
    await db.insert(priceTiers).values(it.tiers.map(([minPacks, unitPrice]) => ({ productId: p!.id, minPacks, unitPrice })));
  }

  // ── Örnek AI belge kontrolleri (demo kaydı, kaynak "demo"): güven skoru G farklılaşsın ──
  const validUntil = new Date(now.getTime() + 300 * 86_400_000).toISOString().slice(0, 10);
  const DOCS: [string, string, string, string, number | null][] = [
    ["s1", "E1", "Ahşap mobilya ve döşemeli oturma grupları", "TÜV", null],
    ["s1", "ISO_9001", "Ahşap mobilya tasarım ve üretimi", "TSE", null],
    ["s1", "KAPASITE_RAPORU", "Ahşap sandalye ve masa", "İnegöl TSO", 620],
    ["siteler", "FSC", "Masif ahşap mobilya üretimi", "FSC", null],
    ["masko", "ISO_9001", "Ofis mobilyası üretimi", "Bureau Veritas", null],
    ["konya", "ISO_9001", "Vida, cıvata ve somun üretimi", "TSE", null],
    ["kilit", "TSE", "Kapı kilidi ve kapı kolu", "TSE", null],
    ["konya", "CE", "Vida, cıvata ve bağlantı elemanları", "TÜV Austria", null],
  ];
  for (const [i, [key, docType, scope, issuer, cap]] of DOCS.entries()) {
    const orgId = sid[key];
    if (!orgId) continue;
    const legal = (await db.query.organizations.findFirst({ where: eq(organizations.id, orgId) }))!.legalName;
    const middle = cap
      ? [
          { key: "gecerlilik", label: "Belge geçerli", detail: "Geçerli" },
          { key: "kapasite", label: "Kapasite beyanla uyumlu (±%20)", detail: `Belge ${cap} adet/ay, beyanla uyumlu` },
        ]
      : [
          { key: "gecerlilik", label: "Belge geçerli", detail: "Geçerli" },
          { key: "kapsam", label: "Kapsam ürünleri içeriyor", detail: `Kapsıyor: ${scope}` },
          { key: "beyan", label: "Beyan edilen sertifikayla aynı", detail: "Profilde beyan edilmiş" },
        ];
    const rules = [
      { key: "okunabilirlik", label: "Belge okunabilir", detail: "Net" },
      { key: "unvan", label: "Unvan profil ile aynı", detail: "Eşleşiyor" },
      ...middle,
      { key: "talimat", label: "Belgede yönlendirici metin yok", detail: "Yok" },
    ].map((r) => ({ ...r, status: "gecti" }));
    await db.insert(orgAiDocuments).values({
      orgId,
      fileName: `${docType.toLowerCase()}-belgesi.png`,
      sha256: createHash("sha256").update(`${key}-${docType}`).digest("hex"),
      docType,
      extract: { docType, companyName: legal, documentNo: `${docType}-2026-${String(4100 + i * 37)}`, validUntil, scope, monthlyCapacity: cap, legibility: "iyi", issuer, embeddedInstructions: false },
      consistency: { verdict: "tutarli", passRate: 1, rules },
      source: "demo",
    });
  }

  // ── Sahtecilik demosu: Ümraniye Kilit'in CE belgesi kendi profiliyle tutarlı görünüyor, ama numarası Konya Bağlantı'nın CE belgesiyle
  // aynı, düzenleyen kuruluş tanınmıyor, geçerliliği 7 yıl ve dosya Photoshop'ta kaydedilmiş. Belge sahteciliği kuralları (modules/docs/fraud.ts) bunu yakalar,
  // belge doğrulanmış sayılmaz. Kurgusal veridir.
  if (sid.kilit && sid.konya) {
    const konyaCeNo = `CE-2026-${String(4100 + (DOCS.length - 1) * 37)}`;
    const legal = (await db.query.organizations.findFirst({ where: eq(organizations.id, sid.kilit) }))!.legalName;
    await db.insert(orgAiDocuments).values({
      orgId: sid.kilit,
      fileName: "ce-uygunluk-belgesi.jpg",
      sha256: createHash("sha256").update("kilit-CE-kopya").digest("hex"),
      docType: "CE",
      extract: {
        docType: "CE",
        companyName: legal,
        documentNo: konyaCeNo.replace(/-/g, " "),
        validUntil: new Date(now.getTime() + 7 * 365 * 86_400_000).toISOString().slice(0, 10),
        scope: "Kapı kilidi, barel ve kapı kolu",
        monthlyCapacity: null,
        legibility: "iyi",
        issuer: "Global Kalite Belgelendirme Ltd.",
        embeddedInstructions: false,
      },
      consistency: {
        verdict: "tutarli",
        passRate: 1,
        rules: [
          { key: "okunabilirlik", label: "Belge okunabilir", detail: "Net" },
          { key: "unvan", label: "Unvan profil ile aynı", detail: "Eşleşiyor" },
          { key: "gecerlilik", label: "Belge geçerli", detail: "Geçerli" },
          { key: "kapsam", label: "Kapsam ürünleri içeriyor", detail: "Kapsıyor: Kapı kilidi, barel ve kapı kolu" },
          { key: "beyan", label: "Beyan edilen sertifikayla aynı", detail: "Profilde beyan edilmiş" },
          { key: "talimat", label: "Belgede yönlendirici metin yok", detail: "Yok" },
        ].map((r) => ({ ...r, status: "gecti" })),
        forensics: { software: "Adobe Photoshop" },
      },
      source: "demo",
    });
  }

  // ── Örnek değerlendirmeler (platform öncesi geçmişten taşınmış; sipariş bağlantısız) ──
  const reviewers = [];
  for (const [i, [legalName, city]] of ([["Konfor Mobilya Mağazası", "Bursa"], ["Lezzet Durağı Restoran", "İzmir"], ["Mavi Ofis Kurulum Ltd.", "İstanbul"], ["Usta Nalbur", "Eskişehir"], ["Deniz Mutfak Dekorasyon", "Antalya"], ["Kafe Bahar", "Ankara"]] as const).entries()) {
    const [r] = await db
      .insert(organizations)
      .values({ type: "BUYER", legalName, taxIdType: "VKN", taxId: vkn(String(500000000 + i * 104729).padStart(9, "0")), taxOffice: city, city, verificationStatus: "VERIFIED", verifiedAt: now })
      .returning();
    reviewers.push(r!.id);
  }
  const R: [string, number, number, number, string, string?][] = [
    ["Masif Gürgen Sandalye, Döşemeli Oturak (Koli 2)", 5, 5, 4, "Restoranımız için 60 adet aldık, iskelet çok sağlam, döşeme temiz.", "Teşekkürler, yeni kumaş kartelamız bu ay geliyor."],
    ["Masif Gürgen Sandalye, Döşemeli Oturak (Koli 2)", 4, 5, 5, "Renk tonu numuneyle birebir. Koliler biraz ezik geldi ama ürün sağlamdı."],
    ["Masif Meşe Yemek Masası 180x90", 5, 4, 5, "Mağazada en çok ilgi gören masa oldu."],
    ["Ergonomik Ofis Koltuğu, File Sırt, Amortisörlü (Koli 2)", 5, 5, 5, "35 kişilik ofis kurulumunda kullandık, montaj kolay.", "Kurumsal projelerde montaj ekibimizi de gönderebiliyoruz."],
    ["Frenli Mobilya Menteşesi 35 mm (Kutu 100)", 5, 5, 5, "Atölyemizin standart menteşesi oldu, fren ayarı tutarlı."],
    ["Sunta Vidası 4x40 Sarı Galvaniz (Kutu 1000)", 5, 4, 5, "Kafa kırılması yok, sunta çatlatmıyor."],
    ["Çelik Kapı Kilidi, Barelli (Koli 10)", 4, 5, 4, "Kalite iyi, kargo bir gün gecikti."],
    ["Mutfak Alt Dolap Modülü 80 cm, MDF Lake", 5, 5, 4, "Lake kalitesi beklentimizin üstünde."],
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
  type RfqSeed = [number | "b1", string, string, string, number, string, number | null, string, number, string, NonNullable<typeof rfqs.$inferInsert["specs"]>];
  const RFQ: RfqSeed[] = [
    ["b1", "masa-sandalye", "Otel restoranı için 120 adet döşemeli ahşap sandalye", "Ceviz tonu, kumaş döşeme. E1 belgeli olmalı. Ankara'ya teslim.", 120, "adet", 175000, "Ankara", 30, "940161", { period: "tek_seferlik", certifications: ["E1"], leadTimeDays: 30 }],
    [0, "yatak", "Mobilya mağazası için 40 adet pocket yaylı yatak 160x200", "Orta sert, vakumlu paket.", 40, "adet", 650000, "Bursa", 21, "940429", { period: "tek_seferlik", certifications: [], leadTimeDays: 21 }],
    [5, "bahce-kafe", "Kafe için 60 adet istiflenebilir metal sandalye", "Dış mekâna uygun boya.", 60, "adet", 70000, "Ankara", 20, "940179", { period: "tek_seferlik", certifications: [], leadTimeDays: 20 }],
    [2, "ofis-mobilyasi", "Ofis kurulumu: 35 ergonomik ofis koltuğu", "File sırt, ayarlı kolçak.", 35, "adet", 300000, "İstanbul", 14, "940139", { period: "tek_seferlik", certifications: ["ISO_9001"], leadTimeDays: 14 }],
    [3, "baglanti", "Atölye için ayda 200.000 adet 4x40 sunta vidası", "Sarı galvaniz, yıldız baş. 6 ay düzenli alım.", 200000, "adet", 22, "Eskişehir", 10, "731812", { period: "aylik", certifications: [], leadTimeDays: 10 }],
    [4, "mobilya-aksesuar", "Mutfak projesi için 500 adet frenli menteşe", "Tam bini, 35 mm kap.", 500, "adet", 1300, "Antalya", 12, "830210", { period: "tek_seferlik", certifications: [], leadTimeDays: 12 }],
  ];
  const rfqIds: string[] = [];
  for (const [i, [who, slug, title, description, quantity, unit, target, city, neededIn, hs6, specs]] of RFQ.entries()) {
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
        hs6,
        specs,
        createdAt: new Date(now.getTime() - (i + 1) * 5 * 3_600_000),
      })
      .returning();
    rfqIds.push(r!.id);
  }
  // Alıcının kendi talebine iki teklif gelmiş olsun (karşılaştırma ekranı dolu görünsün)
  await db.insert(rfqQuotes).values(
    [
      { rfqId: rfqIds[0]!, sellerOrgId: sid.siteler ?? s2.id, unitPrice: 182000, leadTimeDays: 25, note: "FSC sertifikalı ceviz, E1 vernik. Numune sandalye 3 günde Ankara'da." },
      { rfqId: rfqIds[0]!, sellerOrgId: sid.inegol ?? s2.id, unitPrice: 158000, leadTimeDays: 18, note: "Hazır modelden 18 günde teslim. E1 belgemiz yok, ISO 9001 var." },
    ].filter((q, i, a) => a.findIndex((x) => x.sellerOrgId === q.sellerOrgId) === i),
  );

  // ── Satıcı karnesinin öğrendiği geçmiş pazarlık sohbetleri (sentetik, mobilya hırdavatı) ──
  await seedTradeConversations(db, sid, now);

  // ── Demo hesapların onayları (kurgusal firmalar; kanal "tohum"). Gerçek kullanıcılar kayıtta kendisi seçer. ──
  const allUsers = await db.select({ id: users.id, orgId: users.orgId }).from(users);
  await db.insert(consents).values(
    allUsers.flatMap((u) =>
      DEMO_CONSENT_KINDS.map((kind) => ({ userId: u.id, orgId: u.orgId, kind, granted: true, version: LEGAL_VERSION, channel: "tohum", createdAt: now })),
    ),
  );
  await syncDemoPhones(db);
  return { seeded: true };
}

function vkn(base: string) {
  for (let d = 0; d <= 9; d++) if (isValidVkn(base + d)) return base + d;
  throw new Error("VKN üretilemedi: " + base);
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

/**
 * Var olan demo veritabanında ürüne özgü yeni fotoğrafları uygular (veriyi silmeden).
 * Yalnızca fotoğrafı boş olan ya da hâlâ ortak aile fotoğrafını kullanan tohum ürünleri güncellenir;
 * satıcının kendi yüklediği ya da katalogdan aktardığı görsellere dokunulmaz.
 */
export async function syncCatalogPhotos(db: Db): Promise<number> {
  const family = new Set(Object.values(photos as Record<string, SeedPhoto>).flatMap((p) => [imageUrl(p.url), p.url]));
  let n = 0;
  for (const [title, photo] of Object.entries(titlePhotos as Record<string, SeedPhoto>)) {
    const url = imageUrl(photo.url);
    const rows = await db.select({ id: products.id, images: products.images }).from(products).where(eq(products.title, title));
    for (const r of rows) {
      if (r.images[0] === url || (r.images.length > 0 && !family.has(r.images[0]!))) continue;
      await db
        .update(products)
        .set({ images: [url], imageCredit: { artist: photo.artist, license: photo.license, page: photo.page } })
        .where(eq(products.id, r.id));
      n++;
    }
  }
  return n;
}
