/**
 * Mobilya hırdavatı dikeyi: kurgusal satıcılar, ürünleri ve GİZLİ karakterleri.
 *
 * `traits` yalnızca iki yerde kullanılır:
 *  1. Sentetik sohbet üreticisi (synthetic/generate.ts): satıcı bu karaktere göre davranır.
 *  2. Değerlendirme (modules/match/evaluate.ts): "gerçekte en uygun satıcı" hesabı.
 * Eşleştirme motoru (modules/match) bu dosyayı OKUMAZ; satıcıyı yalnızca sohbetlerden ve katalogdan tanır.
 * Böylece "sistem satıcı karakterini sohbetlerden geri çıkarabiliyor mu?" sorusu dürüstçe ölçülür.
 */
import type { P, SellerSeed } from "../seed-catalog";

export type Family = "teker" | "ayak" | "mentese" | "ray" | "amortisor" | "kulp" | "vida" | "sunger" | "kumas" | "levha";

export interface Traits {
  /** İlk yanıt süresi medyanı (dakika) */
  respMin: number;
  /** Mesajı hiç cevaplamama olasılığı */
  ghost: number;
  /** Karşı teklifi kabul etme olasılığı */
  flex: number;
  /** Stok/kapasite/ölçü sorunu çıkınca alternatif bulma olasılığı */
  creativity: number;
  /** Teslim sonrası sorun (iade/itiraz) temel olasılığı */
  returnRate: number;
  /** Ölçü/teknik detayı kendiliğinden sorup teyit etme olasılığı */
  specCare: number;
  /** Söz verilen sürede teslim olasılığı */
  onTime: number;
  /** Tek siparişte karşılayabileceği en yüksek adet */
  capacity: number;
  /** Fiyat seviyesi (1 = piyasa) */
  priceLevel: number;
  /** Alıcıyı platform dışına (WhatsApp, elden ödeme) çekmeye çalışma olasılığı */
  offPlatform: number;
  /** Sohbet hacmi ağırlığı (yeni satıcılarda düşük) */
  volume: number;
}

export interface MhSeller extends SellerSeed {
  traits: Traits;
  products: [Family, string, number, number, Record<string, string>, string[]][]; // aile, başlık, koli içi, liste fiyatı (kuruş, adet), özellikler, renkler
}

/** Bu dikeyin eklediği tek yeni kategori; diğer aileler mevcut "Menteşe, Ray & Mobilya Aksesuarı", "Vida, Cıvata & Bağlantı", "Levha, MDF & Panel" kategorilerine girer */
export const MH_CATEGORIES: [string, string, string, number][] = [["sunger-doseme", "Sünger & Döşemelik Kumaş", "Hırdavat", 2000]];

export const FAMILY_CATEGORY: Record<Family, string> = {
  teker: "mobilya-aksesuar",
  ayak: "mobilya-aksesuar",
  mentese: "mobilya-aksesuar",
  ray: "mobilya-aksesuar",
  amortisor: "mobilya-aksesuar",
  kulp: "mobilya-aksesuar",
  vida: "baglanti",
  sunger: "sunger-doseme",
  kumas: "sunger-doseme",
  levha: "levha-panel",
};

const T = (t: Partial<Traits>): Traits => ({
  respMin: 45,
  ghost: 0.06,
  flex: 0.5,
  creativity: 0.5,
  returnRate: 0.05,
  specCare: 0.6,
  onTime: 0.88,
  capacity: 20000,
  priceLevel: 1,
  offPlatform: 0.04,
  volume: 1,
  ...t,
});

const seller = (
  key: string,
  legalName: string,
  name: string,
  city: string,
  district: string,
  kind: "MANUFACTURER" | "WHOLESALER",
  about: string,
  traits: Traits,
  products: MhSeller["products"],
  extra: Partial<SellerSeed> = {},
): MhSeller => ({
  key,
  email: `${key}@tedarikhub.test`,
  name,
  legalName,
  city,
  district,
  kind,
  badge: kind === "MANUFACTURER",
  office: district,
  // Vitrindeki genel istatistikler karakterle tutarlı olsun (eşleştirme motoru bunları kullanmaz)
  orders: Math.round(40 + traits.volume * 120),
  resp: Math.round((1 - traits.ghost) * 10_000),
  onTime: Math.round(traits.onTime * 10_000),
  mins: traits.respMin,
  profile: { about, mainProducts: [...new Set(products.map((p) => p[1].split(" ").slice(0, 2).join(" ")))].slice(0, 3) },
  // ConnectUs talep eşleştirmesinin okuduğu beyan (vitrindeki diğer istatistikler gibi karakterle tutarlı)
  capability: { aylik_kapasite: traits.capacity, moq: kind === "WHOLESALER" ? 1 : 100, termin_gun: kind === "WHOLESALER" ? 3 : 10, sertifikalar: [], teslim_sehirleri: ["tum_turkiye"] },
  traits,
  products,
  ...extra,
});

// Sık kullanılan ürün kalıpları: [aile, başlık, koli içi, temel fiyat (kuruş), özellikler, renkler]
const P = {
  tekerPu50: ["teker", "Frenli Mobilya Tekeri 50 mm Poliüretan", 200, 4200, { Çap: "50 mm", Yük: "40 kg/teker", Malzeme: "Poliüretan, zamak gövde", Fren: "Var" }, ["Gri", "Siyah"]],
  tekerPu75: ["teker", "Döner Tablalı Mobilya Tekeri 75 mm Fren Yok", 100, 6500, { Çap: "75 mm", Yük: "60 kg/teker", Malzeme: "Poliüretan", Bağlantı: "Tabla 4 delik" }, ["Gri"]],
  tekerSilikon: ["teker", "Silikon Sessiz Sandalye Tekeri 50 mm Pimli", 250, 2900, { Çap: "50 mm", Bağlantı: "11 mm pim", Malzeme: "Silikon", Kullanım: "Ofis koltuğu, parke dostu" }, ["Şeffaf", "Siyah"]],
  tekerNaylon: ["teker", "Naylon Ekonomik Mobilya Tekeri 40 mm", 400, 1400, { Çap: "40 mm", Yük: "25 kg/teker", Malzeme: "Naylon" }, ["Beyaz", "Siyah"]],
  tekerAgir: ["teker", "Ağır Yük Mobilya Tekeri 100 mm Frenli Kauçuk", 50, 11800, { Çap: "100 mm", Yük: "120 kg/teker", Malzeme: "Kauçuk, çelik gövde", Fren: "Var" }, ["Siyah"]],
  ayakMetal: ["ayak", "Metal Kanepe Ayağı 15 cm Konik Altın Uçlu", 100, 7800, { Yükseklik: "15 cm", Malzeme: "Çelik, elektrostatik boya", Bağlantı: "M8 civata" }, ["Siyah", "Altın"]],
  ayakPlastik: ["ayak", "Plastik Ayarlı Dolap Ayağı 10 cm", 400, 950, { Yükseklik: "10 cm (+2 cm ayar)", Malzeme: "ABS" }, ["Siyah"]],
  ayakAhsap: ["ayak", "Ahşap Görünümlü Koltuk Ayağı 12 cm", 200, 3400, { Yükseklik: "12 cm", Malzeme: "Kayın", Bağlantı: "M8" }, ["Ceviz", "Naturel"]],
  menteseFrenli: ["mentese", "Frenli Gömme Dolap Menteşesi 35 mm Yavaş Kapanan", 400, 1750, { Kap: "35 mm", Açı: "110°", Tip: "Düz (tam bindirme)", Fren: "Hidrolik" }, ["Nikel"]],
  menteseEkonomik: ["mentese", "Ekonomik Dolap Menteşesi 35 mm Frensiz", 600, 820, { Kap: "35 mm", Açı: "95°", Tip: "Yarım bindirme" }, ["Nikel"]],
  menteseKose: ["mentese", "Köşe Dolap Menteşesi 165° Frenli", 200, 4400, { Kap: "35 mm", Açı: "165°", Fren: "Hidrolik" }, ["Nikel"]],
  rayTeleskop45: ["ray", "Teleskopik Çekmece Rayı 45 cm Frenli Tam Açılım", 20, 9600, { Boy: "45 cm", Yük: "35 kg", Açılım: "Tam", Fren: "Var" }, ["Galvaniz"]],
  rayTeleskop35: ["ray", "Teleskopik Çekmece Rayı 35 cm Bilyalı", 25, 6200, { Boy: "35 cm", Yük: "30 kg", Açılım: "Tam" }, ["Galvaniz", "Siyah"]],
  rayRulman: ["ray", "Rulmanlı Çekmece Rayı 40 cm Beyaz", 50, 2900, { Boy: "40 cm", Yük: "20 kg", Açılım: "3/4" }, ["Beyaz"]],
  rayGizli: ["ray", "Gizli Çekmece Rayı 50 cm Push Open", 10, 24500, { Boy: "50 cm", Yük: "40 kg", Mekanizma: "Bas-aç" }, ["Galvaniz"]],
  amortisorKapak: ["amortisor", "Kapak Amortisörü 100 N Yukarı Açılım", 100, 3600, { Kuvvet: "100 N", Boy: "245 mm" }, ["Gri"]],
  amortisorYatak: ["amortisor", "Baza ve Yatak Amortisörü 800 N (Çift)", 50, 15800, { Kuvvet: "800 N", Boy: "400 mm", Paket: "Çift" }, ["Siyah"]],
  amortisorAsansor: ["amortisor", "Gazlı Koltuk Piston Amortisör Ofis Sandalyesi", 40, 8800, { Boy: "Standart 100 mm strok", Sınıf: "Class 3" }, ["Siyah"]],
  kulpZamak128: ["kulp", "Zamak Kulp 128 mm Mat Siyah", 200, 2300, { "Delik arası": "128 mm", Malzeme: "Zamak" }, ["Mat Siyah", "Saten Nikel"]],
  kulpAlu: ["kulp", "Alüminyum Profil Kulp 320 mm", 100, 4300, { "Delik arası": "320 mm", Malzeme: "Alüminyum" }, ["Inox", "Siyah"]],
  kulpDugme: ["kulp", "Düğme Kulp Seramik Desenli", 400, 1100, { Çap: "32 mm", Malzeme: "Seramik, zamak" }, ["Beyaz Desenli", "Lacivert Desenli"]],
  kulpDeri: ["kulp", "Deri Görünümlü Kulp 160 mm", 200, 2700, { "Delik arası": "160 mm", Malzeme: "Suni deri, metal uç" }, ["Taba", "Siyah"]],
  vidaSunta: ["vida", "Sunta Vidası 4x16 Sarı Kutu 1000'li", 20, 16500, { Ölçü: "4x16 mm", Kaplama: "Sarı pasivize", Uç: "Yıldız" }, ["Sarı"]],
  vidaMinifiks: ["vida", "Minifiks Bağlantı Seti 15 mm (100'lü Paket)", 20, 21500, { Ölçü: "15 mm", İçerik: "Eksantrik + pim" }, ["Nikel"]],
  vidaKavela: ["vida", "Ahşap Kavela 8x35 mm (1000'li Paket)", 10, 9800, { Ölçü: "8x35 mm", Malzeme: "Kayın" }, ["Naturel"]],
  vidaTrifon: ["vida", "Trifon Vida M8x60 (100'lü Kutu)", 10, 14200, { Ölçü: "M8x60", Kaplama: "Çinko" }, ["Çinko"]],
  sungerD28: ["sunger", "Döşemelik Sünger 28 Dansite 200x100x5 cm", 10, 52000, { Dansite: "28 kg/m³", Ölçü: "200x100x5 cm" }, ["Beyaz"]],
  sungerD35: ["sunger", "Yüksek Dansite Oturum Süngeri 35 DNS 200x100x8 cm", 6, 98000, { Dansite: "35 kg/m³", Ölçü: "200x100x8 cm" }, ["Gri"]],
  sungerElyaf: ["sunger", "Kırpıntı Sünger ve Elyaf Dolgu 10 kg Çuval", 1, 42000, { Ağırlık: "10 kg", Kullanım: "Minder, yastık dolgu" }, ["Karışık"]],
  kumasKadife: ["kumas", "Döşemelik Kadife Kumaş Leke Tutmaz (Top 50 Metre)", 50, 18500, { En: "140 cm", Gramaj: "320 gr/m²", Martindale: "50.000" }, ["Antrasit", "Hardal", "Zümrüt", "Bej"]],
  kumasKeten: ["kumas", "Keten Görünümlü Döşemelik Kumaş (Top 50 Metre)", 50, 14200, { En: "140 cm", Gramaj: "280 gr/m²", Martindale: "30.000" }, ["Krem", "Gri", "Vizon"]],
  kumasDeri: ["kumas", "Suni Deri Döşemelik 0,9 mm (Top 30 Metre)", 30, 21500, { En: "140 cm", Kalınlık: "0,9 mm" }, ["Siyah", "Taba", "Beyaz"]],
  levhaMdf18: ["levha", "MDF Lam Beyaz 18 mm 210x280 cm", 1, 168000, { Kalınlık: "18 mm", Ebat: "210x280 cm", Yüzey: "Melamin beyaz" }, ["Beyaz"]],
  levhaSunta: ["levha", "Sunta 18 mm Melamin Kaplı 183x366 cm", 1, 154000, { Kalınlık: "18 mm", Ebat: "183x366 cm" }, ["Beyaz", "Antrasit", "Ceviz"]],
  levhaBant: ["levha", "PVC Kenar Bandı 22x0,8 mm (200 m Rulo)", 1, 52000, { Ölçü: "22x0,8 mm", Boy: "200 m" }, ["Beyaz", "Antrasit", "Ceviz"]],
} as const satisfies Record<string, MhSeller["products"][number]>;
type PKey = keyof typeof P;
const ps = (...keys: PKey[]) => keys.map((k) => P[k] as unknown as MhSeller["products"][number]);

export const MH_SELLERS: MhSeller[] = [
  seller("mh-kayseri-teker", "Kayseri Teker ve Ayak Sanayi A.Ş.", "Mustafa Arslan", "Kayseri", "Organize Sanayi", "MANUFACTURER",
    "1994'ten beri mobilya ve endüstriyel teker üretimi. Kendi kalıphanesi, günlük 20.000 adet kapasite, yük testi raporlu ürünler.",
    T({ respMin: 90, flex: 0.45, creativity: 0.6, returnRate: 0.015, specCare: 0.92, onTime: 0.95, capacity: 60000, priceLevel: 1.02, offPlatform: 0.01, volume: 1.6 }),
    ps("tekerPu50", "tekerPu75", "tekerAgir", "tekerSilikon", "ayakMetal"), { tier: "ALTIN" }),
  seller("mh-ostim-teker", "Ostim Döküm Teker Ltd. Şti.", "Serkan Yıldız", "Ankara", "Ostim OSB", "MANUFACTURER",
    "Uygun fiyatlı mobilya tekeri ve ayak. Hızlı sevkiyat.",
    T({ respMin: 8, flex: 0.8, creativity: 0.3, returnRate: 0.11, specCare: 0.2, onTime: 0.7, capacity: 20000, priceLevel: 0.86, offPlatform: 0.2, volume: 1.3 }),
    ps("tekerPu50", "tekerNaylon", "tekerAgir", "ayakPlastik")),
  seller("mh-masko", "Masko Mobilya Aksesuar Toptan Ltd. Şti.", "Gökhan Demirci", "İstanbul", "Masko / Başakşehir", "WHOLESALER",
    "Mobilyacıya her şey bir yerden: teker, menteşe, ray, kulp, amortisör, bağlantı. 1.200 kalem stok.",
    T({ respMin: 22, flex: 0.6, creativity: 0.88, returnRate: 0.045, specCare: 0.6, onTime: 0.88, capacity: 15000, priceLevel: 1.05, offPlatform: 0.04, volume: 1.5 }),
    ps("tekerPu50", "tekerSilikon", "menteseFrenli", "rayTeleskop45", "kulpZamak128", "kulpAlu", "amortisorKapak", "vidaMinifiks"), { tier: "GUMUS" }),
  seller("mh-inegol-hirdavat", "İnegöl Mobilya Hırdavat Tic. Ltd. Şti.", "Ali Karaca", "Bursa", "İnegöl", "WHOLESALER",
    "İnegöl mobilya üreticilerine teker, ray, menteşe ve bağlantı elemanı.",
    T({ respMin: 40, flex: 0.5, creativity: 0.5, returnRate: 0.045, specCare: 0.65, onTime: 0.9, capacity: 30000, priceLevel: 0.97, volume: 1.3 }),
    ps("tekerPu50", "tekerPu75", "menteseFrenli", "menteseEkonomik", "rayRulman", "vidaSunta")),
  seller("mh-siteler-mentese", "Siteler Menteşe ve Ray San. Ltd. Şti.", "Hüseyin Kurt", "Ankara", "Siteler", "MANUFACTURER",
    "Siteler'in köklü menteşe ve ray üreticisi. Telefonla geç döner ama işini sağlam yapar.",
    T({ respMin: 320, ghost: 0.22, flex: 0.3, creativity: 0.4, returnRate: 0.015, specCare: 0.88, onTime: 0.94, capacity: 45000, priceLevel: 1.0, volume: 1.0 }),
    ps("menteseFrenli", "menteseEkonomik", "menteseKose", "rayTeleskop45", "rayTeleskop35")),
  seller("mh-bursa-ray", "Bursa Teleskopik Ray Sanayi Ltd. Şti.", "Elif Şen", "Bursa", "Nilüfer OSB", "MANUFACTURER",
    "Premium teleskopik ve gizli ray. Küçük ama titiz üretim hattı.",
    T({ respMin: 55, flex: 0.4, creativity: 0.55, returnRate: 0.012, specCare: 0.93, onTime: 0.92, capacity: 4000, priceLevel: 1.12, volume: 0.8 }),
    ps("rayTeleskop45", "rayGizli", "rayTeleskop35")),
  seller("mh-persembe", "Perşembe Pazarı Bağlantı Elemanları Tic.", "Cemal Özkan", "İstanbul", "Karaköy / Perşembe Pazarı", "WHOLESALER",
    "Vida, minifiks, kavela, trifon. Koli koli stok, aynı gün kargo.",
    T({ respMin: 14, flex: 0.7, creativity: 0.5, returnRate: 0.035, specCare: 0.5, onTime: 0.91, capacity: 250000, priceLevel: 0.92, volume: 1.2 }),
    ps("vidaSunta", "vidaMinifiks", "vidaKavela", "vidaTrifon")),
  seller("mh-antep-kulp", "Antep Zamak Kulp İmalat San. Ltd. Şti.", "Mehmet Doğan", "Gaziantep", "Başpınar OSB", "MANUFACTURER",
    "Zamak ve alüminyum kulp üretimi. Ucuz ama termin sıkışabiliyor.",
    T({ respMin: 38, flex: 0.7, creativity: 0.4, returnRate: 0.06, specCare: 0.5, onTime: 0.64, capacity: 30000, priceLevel: 0.88, volume: 1.0 }),
    ps("kulpZamak128", "kulpAlu", "kulpDeri", "kulpDugme")),
  seller("mh-ege-sunger", "Ege Sünger ve Döşeme Malzemeleri Ltd. Şti.", "Zeynep Aydın", "İzmir", "Kemalpaşa", "MANUFACTURER",
    "Döşemelik ve yatak süngeri, elyaf dolgu. İstenen ölçüde kesim.",
    T({ respMin: 35, flex: 0.5, creativity: 0.62, returnRate: 0.05, specCare: 0.72, onTime: 0.88, capacity: 8000, priceLevel: 1.0, volume: 1.0 }),
    ps("sungerD28", "sungerD35", "sungerElyaf")),
  seller("mh-bursa-kumas", "Bursa Döşemelik Kumaş Tekstil A.Ş.", "Selin Koç", "Bursa", "Demirtaş OSB", "MANUFACTURER",
    "Kadife, keten görünümlü ve suni deri döşemelik. 300+ renk kartelası.",
    T({ respMin: 28, flex: 0.6, creativity: 0.9, returnRate: 0.07, specCare: 0.5, onTime: 0.85, capacity: 20000, priceLevel: 1.0, volume: 1.2 }),
    ps("kumasKadife", "kumasKeten", "kumasDeri"), { tier: "GUMUS" }),
  seller("mh-konya-levha", "Konya Sunta MDF ve Kenar Bandı Tic. Ltd. Şti.", "Osman Çelik", "Konya", "Karatay Sanayi", "WHOLESALER",
    "Sunta, MDF lam ve PVC kenar bandı. Ölçüye kesim ve bantlama hizmeti.",
    T({ respMin: 70, flex: 0.4, creativity: 0.3, returnRate: 0.04, specCare: 0.6, onTime: 0.9, capacity: 25000, priceLevel: 0.95, volume: 0.9 }),
    ps("levhaMdf18", "levhaSunta", "levhaBant")),
  seller("mh-kayseri-sunger", "Kayseri Yatak Süngeri Sanayi A.Ş.", "Kemal Bulut", "Kayseri", "Organize Sanayi", "MANUFACTURER",
    "Büyük hacimli sünger blok üretimi. Pazarlık payı az, kalite sabit.",
    T({ respMin: 130, flex: 0.18, creativity: 0.2, returnRate: 0.025, specCare: 0.8, onTime: 0.93, capacity: 40000, priceLevel: 0.97, volume: 0.9 }),
    ps("sungerD28", "sungerD35")),
  seller("mh-ikitelli", "İkitelli Ekonomik Hırdavat Tic.", "Volkan Güneş", "İstanbul", "İkitelli", "WHOLESALER",
    "En ucuz fiyat garantisi. Teker, menteşe, kulp.",
    T({ respMin: 18, flex: 0.9, creativity: 0.2, returnRate: 0.17, specCare: 0.1, onTime: 0.6, capacity: 50000, priceLevel: 0.8, offPlatform: 0.42, volume: 1.3 }),
    ps("tekerPu50", "tekerNaylon", "menteseEkonomik", "kulpZamak128")),
  seller("mh-modoko", "Modoko Aksesuar Market Ltd. Şti.", "Burcu Tekin", "İstanbul", "Modoko / Ümraniye", "WHOLESALER",
    "Butik mobilyacı ve iç mimara az adet, çok çeşit: kulp, ayak, teker, amortisör.",
    T({ respMin: 20, flex: 0.6, creativity: 0.75, returnRate: 0.045, specCare: 0.62, onTime: 0.9, capacity: 3000, priceLevel: 1.1, volume: 1.0 }),
    ps("tekerSilikon", "ayakMetal", "ayakAhsap", "kulpDeri", "kulpDugme", "kulpAlu", "amortisorKapak", "menteseKose")),
  seller("mh-denizli-amortisor", "Denizli Amortisör ve Piston San. Ltd. Şti.", "Gülay Erdem", "Denizli", "Organize Sanayi", "MANUFACTURER",
    "Kapak, baza ve koltuk amortisörü üretimi.",
    T({ respMin: 80, flex: 0.4, creativity: 0.5, returnRate: 0.03, specCare: 0.82, onTime: 0.9, capacity: 15000, priceLevel: 1.0, volume: 0.9 }),
    ps("amortisorKapak", "amortisorYatak", "amortisorAsansor")),
  seller("mh-ostim-baglanti", "Ostim Cıvata Somun ve Bağlantı Ltd. Şti.", "Yasin Polat", "Ankara", "Ostim OSB", "WHOLESALER",
    "Cıvata, trifon, minifiks. Büyük stok, yavaş yazışma.",
    T({ respMin: 60, ghost: 0.16, flex: 0.5, creativity: 0.4, returnRate: 0.03, specCare: 0.7, onTime: 0.85, capacity: 300000, priceLevel: 0.95, volume: 0.9 }),
    ps("vidaTrifon", "vidaMinifiks", "vidaSunta")),
  seller("mh-eskisehir-ayak", "Eskişehir Mobilya Ayakları San. Ltd. Şti.", "Murat Uçar", "Eskişehir", "Organize Sanayi", "MANUFACTURER",
    "Metal, ahşap ve plastik mobilya ayağı; tekerli ayak çözümleri.",
    T({ respMin: 50, flex: 0.5, creativity: 0.62, returnRate: 0.035, specCare: 0.72, onTime: 0.9, capacity: 20000, priceLevel: 1.0, volume: 1.0 }),
    ps("ayakMetal", "ayakAhsap", "ayakPlastik", "tekerPu75")),
  seller("mh-gebze-teker", "Gebze Poliüretan Teker San. Ltd. Şti.", "Deniz Acar", "Kocaeli", "Gebze OSB", "MANUFACTURER",
    "Yeni kurulan poliüretan teker tesisi. Avrupa standardında yük testi.",
    T({ respMin: 30, flex: 0.55, creativity: 0.6, returnRate: 0.02, specCare: 0.9, onTime: 0.95, capacity: 30000, priceLevel: 0.97, volume: 0.12 }),
    ps("tekerPu50", "tekerPu75", "tekerAgir")),
];

/** Başlık → ürün ailesi (canlı sohbetler ve sorgular için de kullanılır) */

/** Seed: kategoriler, satıcılar ve ürünler (seed-more kaydına eklenir) */
export const MH_ITEMS: P[] = MH_SELLERS.flatMap((s) =>
  s.products.map(([family, title, perPack, base, attrs, colors], i) => {
    const unit = Math.round((base * s.traits.priceLevel) / 10) * 10;
    // Kapasiteyle tutarlı stok: satıcının kapasitesinin bir kısmı rafta
    const stockPieces = Math.max(perPack * 10, Math.round(s.traits.capacity * (0.5 + ((i * 37) % 40) / 100)));
    const stockPacks = Math.max(5, Math.round(stockPieces / perPack / colors.length));
    const packName = family === "kumas" ? "top" : perPack === 1 ? "adet" : family === "sunger" || family === "levha" ? "paket" : "koli";
    return {
      seller: s.key,
      category: FAMILY_CATEGORY[family],
      title,
      description: `${title}. ${s.profile.about.split(".")[0]}.`,
      packType: "KOLI" as const,
      piecesPerPack: perPack,
      unit: family === "kumas" ? ("adet" as const) : ("adet" as const),
      packName,
      moqPacks: perPack >= 100 ? 1 : family === "levha" ? 10 : 2,
      attributes: { ...attrs, Menşei: "Türkiye" },
      colors: colors.map((c) => [c, stockPacks] as [string, number]),
      tiers: [
        [perPack >= 100 ? 1 : family === "levha" ? 10 : 2, unit],
        [perPack >= 100 ? 10 : family === "levha" ? 50 : 10, Math.round(unit * 0.94)],
        [perPack >= 100 ? 50 : family === "levha" ? 200 : 40, Math.round(unit * 0.89)],
      ] as [number, number][],
      photo: `mh-${family}`,
    };
  }),
);
