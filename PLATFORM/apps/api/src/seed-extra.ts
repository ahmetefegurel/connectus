/**
 * Ek demo kataloğu (seed-data.ts'deki `items` ile aynı şekil). Her kategoride en az 4 aktif ürün için.
 * Fotoğraf anahtarları `x-` önekiyle seed-photos-extra.json içindedir.
 */
export type ExtraItem = {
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
const S4 = { S: 1, M: 1, L: 1, XL: 1 };
const S5 = { S: 1, M: 2, L: 2, XL: 1, XXL: 1 };
const W = { "36": 1, "38": 2, "40": 2, "42": 1, "44": 1 };
const TH = { "38": 1, "40": 2, "42": 2, "44": 1 };
const KIDS = { "2 Yaş": 1, "3 Yaş": 2, "4 Yaş": 2, "5 Yaş": 2, "6 Yaş": 1 };
const KIDS2 = { "7 Yaş": 1, "8 Yaş": 2, "9 Yaş": 2, "10 Yaş": 2, "11 Yaş": 1 };
const STD: [string, number][] = [["Standart", 200]];

export const EXTRA_ITEMS: ExtraItem[] = [
  // ── Kadın Elbise ──
  { seller: "s1", category: "kadin-elbise", title: "Çiçek Desenli Şifon Yazlık Elbise", description: "Astarlı şifon, V yaka, beli lastikli volanlı etek. Yaz koleksiyonu.", packType: "SERI", assortment: S, moqPacks: 2, attributes: { Kumaş: "Şifon, polyester", Desen: "Çiçekli", Boy: "Midi", Sezon: "İlkbahar/Yaz" }, colors: [["Mavi Çiçekli", 30], ["Pembe Çiçekli", 24]], tiers: [[2, 24500], [10, 22500], [30, 20900]] },
  { seller: "s1", category: "kadin-elbise", title: "Saten Kayık Yaka Abiye Elbise", description: "Parlak saten, astarlı, yırtmaçlı uzun abiye. Davet ve nişan sezonu için.", packType: "SERI", assortment: S4, moqPacks: 2, attributes: { Kumaş: "Saten", Boy: "Uzun", Astar: "Var", Menşei: "Türkiye" }, colors: [["Bordo", 18], ["Gece Mavisi", 16], ["Siyah", 22]], tiers: [[2, 48000], [8, 44500], [20, 41500]], photo: "x-elbise-evening" },
  { seller: "s2", category: "kadin-elbise", title: "Örme Kaşkorse Günlük Elbise", description: "Esnek kaşkorse, diz altı boy, cepli. Her gün rahat kullanım.", packType: "SERI", assortment: S4, moqPacks: 3, attributes: { Kumaş: "%95 Viskon %5 Elastan", Boy: "Diz altı", Cep: "Var" }, colors: [["Siyah", 40], ["Antrasit", 28], ["Mürdüm", 20]], tiers: [[3, 17500], [12, 16000], [40, 14800]] },
  { seller: "s2", category: "kadin-elbise", title: "Gömlek Yaka Keten Karışımlı Elbise", description: "Keten görünümlü dokuma, düğmeli, kuşaklı gömlek elbise.", packType: "SERI", assortment: S, moqPacks: 2, attributes: { Kumaş: "%55 Keten %45 Viskon", Yaka: "Gömlek", Boy: "Midi" }, colors: [["Taş", 22], ["Beyaz", 26], ["Haki", 14]], tiers: [[2, 29500], [10, 27000], [25, 25000]] },

  // ── Kadın Tişört & Bluz ──
  { seller: "s1", category: "kadin-tisort", title: "Crop Fit Ribana Tişört", description: "Ribana kumaş, kısa kesim, bisiklet yaka. Genç kadın giyim için.", packType: "SERI", assortment: S4, moqPacks: 5, attributes: { Kumaş: "%95 Pamuk %5 Elastan", Kalıp: "Crop", Gramaj: "180 gr/m²" }, colors: [["Beyaz", 80], ["Siyah", 90], ["Pudra", 50], ["Lila", 40]], tiers: [[5, 7800], [25, 7100], [100, 6500]] },
  { seller: "s1", category: "kadin-tisort", title: "Baskılı Bisiklet Yaka Pamuk Tişört", description: "Dijital baskılı, %100 pamuk, rahat kalıp. Karışık desen serisi.", packType: "SERI", assortment: S4, moqPacks: 5, attributes: { Kumaş: "%100 Pamuk", Baskı: "Dijital", Kalıp: "Regular" }, colors: [["Beyaz", 70], ["Ekru", 50], ["Sarı", 30]], tiers: [[5, 8900], [25, 8100], [100, 7400]], photo: "x-tisort-rack2" },
  { seller: "s2", category: "kadin-tisort", title: "Saten Görünümlü Fırfırlı Bluz", description: "Akışkan krep saten, fırfırlı yaka, uzun kollu. Ofis ve günlük.", packType: "SERI", assortment: S, moqPacks: 3, attributes: { Kumaş: "Polyester krep saten", Kol: "Uzun", Yaka: "Fırfırlı" }, colors: [["Krem", 24], ["Pudra", 20], ["Siyah", 28]], tiers: [[3, 19500], [12, 17900], [30, 16500]] },
  { seller: "s2", category: "kadin-tisort", title: "Basic Kolsuz Atlet Bluz (Koli 36'lı)", description: "Ribana, kolsuz, çok renkli koli. Standart-L karışık beden.", packType: "KOLI", piecesPerPack: 36, moqPacks: 1, attributes: { Kumaş: "%95 Pamuk %5 Elastan", Beden: "S-L karışık" }, colors: [["Karışık renk", 30]], tiers: [[1, 5200], [5, 4700], [15, 4300]], photo: "x-tisort-rack5" },

  // ── Kadın Pantolon & Jean ──
  { seller: "s2", category: "kadin-pantolon", title: "Mom Fit Yüksek Bel Jean", description: "Rahat kesim mom jean, %100 pamuk denim, 5 cep.", packType: "SERI", assortment: W, moqPacks: 2, vatIncluded: true, attributes: { Kumaş: "Denim %100 Pamuk", Paça: "Mom Fit", Bel: "Yüksek" }, colors: [["Açık Mavi", 32], ["Orta Mavi", 28]], tiers: [[2, 37000], [8, 34500], [20, 32000]], photo: "x-jean-stack" },
  { seller: "s2", category: "kadin-pantolon", title: "Kumaş Pantolon Bol Paça Palazzo", description: "Krep kumaş, yüksek bel, bol paça palazzo. Cepli, astarsız.", packType: "SERI", assortment: W, moqPacks: 2, attributes: { Kumaş: "Krep, %96 Polyester %4 Elastan", Paça: "Palazzo", Bel: "Yüksek" }, colors: [["Siyah", 36], ["Bej", 24], ["Lacivert", 20]], tiers: [[2, 25500], [10, 23500], [25, 21800]] },
  { seller: "s1", category: "kadin-pantolon", title: "Cepli Kargo Pantolon Paraşüt Kumaş", description: "Paraşüt kumaş, bel ve paçası lastikli, yanları cepli. Genç stil.", packType: "SERI", assortment: S4, moqPacks: 3, attributes: { Kumaş: "Paraşüt, %100 Polyester", Kalıp: "Oversize", Cep: "Kargo" }, colors: [["Haki", 28], ["Siyah", 34], ["Gri", 22]], tiers: [[3, 22000], [12, 20000], [30, 18500]] },
  { seller: "s1", category: "kadin-pantolon", title: "Likralı Tayt (Koli 24'lü)", description: "Yüksek bel, dikişsiz görünümlü, esnek tayt. Standart beden.", packType: "KOLI", piecesPerPack: 24, moqPacks: 1, attributes: { Kumaş: "%90 Pamuk %10 Elastan", Bel: "Yüksek", Beden: "S-L" }, colors: [["Siyah", 40], ["Antrasit", 20], ["Lacivert", 15]], tiers: [[1, 8200], [5, 7500], [15, 6900]] },

  // ── Tesettür ──
  { seller: "s2", category: "tesettur", title: "Pamuk Poplin Tesettür Gömlek Elbise", description: "Düğmeli, kuşaklı, uzun kollu gömlek elbise. Bilek boyu, astarsız poplin.", packType: "SERI", assortment: TH, moqPacks: 3, attributes: { Kumaş: "%100 Pamuk poplin", Boy: "130 cm", Kol: "Bilek boy" }, colors: [["Mavi", 22], ["Haki", 20], ["Ekru", 24]], tiers: [[3, 36000], [12, 33000], [30, 30500]] },
  { seller: "s2", category: "tesettur", title: "Pamuk Jarse Şal 70x180 (Koli 24)", description: "Yumuşak pamuk jarse, ince, kolay şekil alan sade şal.", packType: "KOLI", piecesPerPack: 24, moqPacks: 1, attributes: { Kumaş: "%100 Pamuk jarse", Ölçü: "70x180 cm" }, colors: [["Karışık renk", 40], ["Siyah", 30]], tiers: [[1, 6800], [5, 6200], [20, 5700]], photo: "x-hijab" },
  { seller: "s2", category: "tesettur", title: "Tesettür Ferace Kap (Uzun Boy)", description: "Ayrobin kumaş, önü açık kap, kemerli. 4 mevsim kullanıma uygun.", packType: "SERI", assortment: TH, moqPacks: 2, attributes: { Kumaş: "Ayrobin", Boy: "140 cm", Kemer: "Var" }, colors: [["Siyah", 18], ["Vizon", 16], ["Lacivert", 12]], tiers: [[2, 41000], [8, 38000], [20, 35500]] },
  { seller: "s1", category: "tesettur", title: "Viskon Şal Eşarp 90x90 (Koli 36)", description: "Desenli viskon eşarp, el yapımı kenar. Karışık desen koli.", packType: "KOLI", piecesPerPack: 36, moqPacks: 1, attributes: { Kumaş: "Viskon", Ölçü: "90x90 cm", Desen: "Karışık" }, colors: [["Karışık desen", 30]], tiers: [[1, 4800], [5, 4400], [15, 4000]], photo: "x-headscarf" },

  // ── Erkek Tişört & Polo ──
  { seller: "s1", category: "erkek-tisort", title: "Erkek Bisiklet Yaka Basic Tişört (Koli 36'lı)", description: "%100 pamuk süprem, 180 gr, S-XXL karışık beden koli.", packType: "KOLI", piecesPerPack: 36, moqPacks: 1, attributes: { Kumaş: "%100 Pamuk süprem", Gramaj: "180 gr/m²", Beden: "S-XXL" }, colors: [["Beyaz", 30], ["Siyah", 30], ["Lacivert", 20], ["Gri Melanj", 20]], tiers: [[1, 7200], [5, 6700], [20, 6200]], photo: "x-tisort-rack" },
  { seller: "s1", category: "erkek-tisort", title: "Erkek Oversize Baskılı Tişört", description: "Düşük omuz, sırt baskılı, 220 gr ağır pamuk. Genç erkek modası.", packType: "SERI", assortment: S5, moqPacks: 3, attributes: { Kumaş: "%100 Pamuk", Gramaj: "220 gr/m²", Kalıp: "Oversize" }, colors: [["Siyah", 40], ["Ekru", 35], ["Kahve", 20]], tiers: [[3, 11500], [15, 10500], [50, 9600]], photo: "x-tisort-rack3" },
  { seller: "s2", category: "erkek-tisort", title: "Pike Dokulu Polo Yaka Tişört Seti", description: "Pike dokulu, patlı polo yaka, yarım kollu. Orta kalite polo serisi.", packType: "SERI", assortment: S5, moqPacks: 2, attributes: { Kumaş: "%60 Pamuk %40 Polyester pike", Yaka: "Polo", Kalıp: "Regular" }, colors: [["Siyah", 24], ["Lacivert", 28], ["Haki", 16], ["Bordo", 14]], tiers: [[2, 13500], [10, 12400], [30, 11400]], photo: "x-polo" },
  { seller: "s2", category: "erkek-tisort", title: "V Yaka Pamuklu İç Tişört (Koli 48'li)", description: "Penye pamuk, V yaka, ince dikişli. Beden karışık koli.", packType: "KOLI", piecesPerPack: 48, moqPacks: 1, attributes: { Kumaş: "%100 Pamuk penye", Yaka: "V yaka" }, colors: [["Beyaz", 40], ["Siyah", 20]], tiers: [[1, 4400], [5, 4000], [20, 3700]] },

  // ── Erkek Gömlek ──
  { seller: "s1", category: "erkek-gomlek", title: "Uzun Kollu Ekose Flanel Gömlek", description: "Çift katlı flanel, cepli, düğmeli. Sonbahar-kış sezon ürünü.", packType: "SERI", assortment: S5, moqPacks: 2, attributes: { Kumaş: "%100 Pamuk flanel", Desen: "Ekose", Kol: "Uzun" }, colors: [["Kırmızı Ekose", 26], ["Mavi Ekose", 30], ["Yeşil Ekose", 18]], tiers: [[2, 25500], [10, 23500], [30, 21800]], photo: "x-gomlek-flannel" },
  { seller: "s1", category: "erkek-gomlek", title: "Klasik Yaka Non-Iron Erkek Gömlek", description: "Ütü gerektirmeyen pamuk karışımlı kumaş, klasik kesim, kurumsal.", packType: "SERI", assortment: S5, moqPacks: 2, attributes: { Kumaş: "%65 Pamuk %35 Polyester", Kalıp: "Klasik", Yaka: "İtalyan" }, colors: [["Beyaz", 45], ["Açık Mavi", 38], ["Pembe", 14]], tiers: [[2, 27500], [10, 25000], [30, 23000]], photo: "x-gomlek" },
  { seller: "s2", category: "erkek-gomlek", title: "Kısa Kollu Keten Yazlık Gömlek", description: "Hafif keten karışımlı, kısa kollu, rahat kesim. Tatil ve yazlık.", packType: "SERI", assortment: S5, moqPacks: 2, attributes: { Kumaş: "%50 Keten %50 Pamuk", Kol: "Kısa", Sezon: "Yaz" }, colors: [["Beyaz", 30], ["Bej", 26], ["Açık Mavi", 22]], tiers: [[2, 23500], [10, 21500], [30, 19800]], photo: "x-gomlek" },
  { seller: "s2", category: "erkek-gomlek", title: "Oduncu Tipi Kalın Gömlek Ceket", description: "Kalın dokuma, iki cepli, sezonluk gömlek ceket. Oversize kesim.", packType: "SERI", assortment: S5, moqPacks: 2, attributes: { Kumaş: "Kalın pamuk dokuma", Kalıp: "Oversize", Cep: "2 cepli" }, colors: [["Haki", 20], ["Kahve", 16], ["Lacivert", 18]], tiers: [[2, 34000], [10, 31500], [25, 29000]], photo: "x-gomlek-flannel0" },

  // ── Triko & Kazak ──
  { seller: "s1", category: "triko", title: "Balıkçı Yaka Triko Kazak", description: "Yumuşak akrilik karışım, balıkçı yaka, ince örgü. Kışlık basic.", packType: "SERI", assortment: S4, moqPacks: 3, attributes: { İçerik: "%60 Akrilik %40 Pamuk", Yaka: "Balıkçı", Sezon: "Sonbahar/Kış" }, colors: [["Siyah", 28], ["Ekru", 26], ["Bordo", 18], ["Hardal", 14]], tiers: [[3, 24000], [12, 22000], [40, 20500]] },
  { seller: "s1", category: "triko", title: "Önü Düğmeli Triko Hırka", description: "Kalın örgü, V yaka, cepli, düğmeli hırka. Unisex kalıp.", packType: "SERI", assortment: S4, moqPacks: 3, attributes: { İçerik: "%70 Akrilik %30 Yün", Yaka: "V yaka", Cep: "2 cepli" }, colors: [["Gri", 24], ["Kahve", 20], ["Lacivert", 22]], tiers: [[3, 33000], [12, 30500], [30, 28000]], photo: "x-cardigan" },
  { seller: "s1", category: "triko", title: "Bisiklet Yaka Düz Triko Süveter (Koli 20)", description: "İnce yün karışımlı süveter, S-XL karışık beden koli.", packType: "KOLI", piecesPerPack: 20, moqPacks: 1, attributes: { İçerik: "%50 Yün %50 Akrilik", Yaka: "Bisiklet" }, colors: [["Lacivert", 24], ["Antrasit", 20], ["Kahve", 12]], tiers: [[1, 21500], [5, 19800], [15, 18200]], photo: "x-sweater-shelf" },
  { seller: "s1", category: "triko", title: "Triko Atkı Bere Takımı (Koli 30 takım)", description: "Çift katlı örgü, atkı ve bere seti. Kış sezonu aksesuar.", packType: "KOLI", piecesPerPack: 30, moqPacks: 1, attributes: { İçerik: "%100 Akrilik", Set: "Atkı + bere" }, colors: [["Karışık renk", 40]], tiers: [[1, 9800], [5, 9000], [20, 8300]] },

  // ── Eşofman & Spor ──
  { seller: "s1", category: "esofman", title: "Kapüşonlu Kanguru Cepli Sweatshirt", description: "2 iplik şardonlu, kapüşonlu, kanguru cepli. Unisex.", packType: "SERI", assortment: S5, moqPacks: 3, attributes: { Kumaş: "2 İplik Şardonlu", İçerik: "%80 Pamuk %20 Polyester", Kapüşon: "Var" }, colors: [["Siyah", 40], ["Gri Melanj", 36], ["Lacivert", 24]], tiers: [[3, 22500], [12, 20500], [40, 18800]], photo: "x-hoodie" },
  { seller: "s1", category: "esofman", title: "Jogger Eşofman Altı Paçası Lastikli", description: "Cepli, beli ipli jogger eşofman altı. Pamuklu, 3 iplik.", packType: "SERI", assortment: S5, moqPacks: 3, attributes: { Kumaş: "3 İplik Pamuk", Paça: "Lastikli", Cep: "2 cepli" }, colors: [["Antrasit", 30], ["Siyah", 34], ["Gri Melanj", 22]], tiers: [[3, 19500], [12, 18000], [40, 16500]], photo: "x-esofman" },
  { seller: "s2", category: "esofman", title: "Polyester Spor Şort (Koli 36'lı)", description: "Hızlı kuruyan polyester, cepli, belden bağcıklı spor şort.", packType: "KOLI", piecesPerPack: 36, moqPacks: 1, attributes: { Kumaş: "%100 Polyester", Cep: "2 cepli", Beden: "S-XXL" }, colors: [["Siyah", 40], ["Lacivert", 30], ["Kırmızı", 15]], tiers: [[1, 6800], [5, 6200], [20, 5700]] },
  { seller: "s2", category: "esofman", title: "Fermuarlı Eşofman Takımı Paraşüt", description: "Fermuarlı üst + paça lastikli alt, hafif paraşüt kumaş, astarlı.", packType: "SERI", assortment: S5, moqPacks: 2, attributes: { Kumaş: "Paraşüt, polyester", Astar: "Pamuklu", Sezon: "İlkbahar/Sonbahar" }, colors: [["Siyah", 22], ["Lacivert", 20], ["Bordo", 12]], tiers: [[2, 38000], [10, 35000], [30, 32500]], photo: "x-hoodie" },

  // ── Çocuk Giyim ──
  { seller: "s1", category: "cocuk", title: "Kız Çocuk Elbise 2-6 Yaş", description: "Pamuklu, astarlı, kolsuz yazlık kız çocuk elbisesi, desenli.", packType: "SERI", assortment: KIDS, moqPacks: 2, attributes: { Kumaş: "%100 Pamuk", Yaş: "2-6", Sezon: "Yaz" }, colors: [["Pembe", 30], ["Mavi", 26], ["Sarı", 20]], tiers: [[2, 15500], [10, 14200], [30, 13000]] },
  { seller: "s1", category: "cocuk", title: "Erkek Çocuk Baskılı Tişört 3-8 Yaş", description: "Penye pamuk, karakter baskılı, bisiklet yaka. Okul öncesi.", packType: "SERI", assortment: KIDS, moqPacks: 3, attributes: { Kumaş: "%100 Pamuk penye", Yaş: "3-8", Baskı: "Dijital" }, colors: [["Beyaz", 50], ["Lacivert", 40], ["Kırmızı", 30]], tiers: [[3, 6200], [12, 5700], [50, 5200]] },
  { seller: "s2", category: "cocuk", title: "Bebek Çıtçıtlı Body Zıbın 5'li Set", description: "Organik pamuk, çıtçıtlı, 0-18 ay. 5'li paket (kutulu).", packType: "KOLI", piecesPerPack: 24, unit: "paket", packName: "koli", moqPacks: 1, attributes: { Kumaş: "%100 Organik pamuk", Yaş: "0-18 ay", Set: "5'li" }, colors: [["Beyaz", 30], ["Krem", 25], ["Mint", 20]], tiers: [[1, 17500], [5, 16000], [20, 14800]], photo: "x-baby-onesie" },
  { seller: "s1", category: "cocuk", title: "Çocuk Eşofman Takımı 7-11 Yaş", description: "İki iplik, cepli, lastikli paça. Okul ve günlük kullanım.", packType: "SERI", assortment: KIDS2, moqPacks: 2, attributes: { Kumaş: "2 İplik %100 Pamuk", Yaş: "7-11", Takım: "Üst + alt" }, colors: [["Gri", 24], ["Lacivert", 28], ["Siyah", 20]], tiers: [[2, 21500], [10, 19800], [30, 18200]] },
  { seller: "s2", category: "cocuk", title: "Çocuk Pamuklu Pijama Takımı 3-10 Yaş", description: "Baskılı, uzun kollu pamuklu pijama takımı. Karışık desen.", packType: "SERI", assortment: KIDS, moqPacks: 2, attributes: { Kumaş: "%100 Pamuk", Yaş: "3-10", Takım: "Üst + alt" }, colors: [["Mavi", 22], ["Pembe", 22], ["Gri", 16]], tiers: [[2, 14500], [10, 13400], [30, 12400]] },

  // ── Ayakkabı & Çanta ──
  { seller: "ayakkabi", category: "ayakkabi-canta", title: "Hakiki Deri Erkek Klasik Ayakkabı", description: "Hakiki deri üst, termo taban, bağcıklı klasik. 40-45 numara.", packType: "SERI", assortment: { "40": 1, "41": 2, "42": 2, "43": 2, "44": 1, "45": 1 }, moqPacks: 1, attributes: { Üst: "Hakiki deri", Taban: "Termo", Menşei: "Gaziantep" }, colors: [["Siyah", 18], ["Taba", 14]], tiers: [[1, 78000], [5, 72000], [12, 67000]], photo: "x-leather-shoes" },
  { seller: "ayakkabi", category: "ayakkabi-canta", title: "Kadın Hafif Terlik Sandalet (Koli 24 çift)", description: "Hafif taban, deri görünümlü bantlı, yazlık sandalet. 36-40 karışık.", packType: "KOLI", piecesPerPack: 24, moqPacks: 1, attributes: { Malzeme: "Suni deri, EVA taban", Numara: "36-40" }, colors: [["Siyah", 20], ["Bej", 16], ["Beyaz", 12]], tiers: [[1, 11500], [5, 10600], [15, 9800]], photo: "x-sandals" },
  { seller: "ayakkabi", category: "ayakkabi-canta", title: "Su Geçirmez Okul Sırt Çantası (Koli 20)", description: "Ortopedik sırt, 3 bölmeli, su itici kumaş. İlkokul-ortaokul.", packType: "KOLI", piecesPerPack: 20, moqPacks: 1, attributes: { Malzeme: "Su itici polyester", Hacim: "22 L", Garanti: "1 yıl" }, colors: [["Lacivert", 20], ["Siyah", 18], ["Pembe", 14]], tiers: [[1, 29000], [5, 26500], [15, 24500]], photo: "x-backpack" },

  // ── Çay & Kahve ──
  { seller: "rize", category: "cay-kahve", title: "Süzen Poşet Çay 2 g (Koli 12 kutu x 100)", description: "Demlik poşet siyah çay, 100'lük kutu. Market ve kafelere.", packType: "KOLI", piecesPerPack: 12, unit: "paket", packName: "koli", moqPacks: 3, attributes: { Poşet: "2 g x 100", Menşei: "Rize" }, colors: STD, tiers: [[3, 4800], [15, 4400], [50, 4000]], photo: "x-tea-bags" },
  { seller: "rize", category: "cay-kahve", title: "Bitki Çayı Karışık Ihlamur Kutusu (Koli 24)", description: "Kurutulmuş ihlamur çiçeği, kutulu, kış çayı.", packType: "KOLI", piecesPerPack: 24, unit: "paket", packName: "koli", moqPacks: 2, attributes: { Net: "50 g", Menşei: "Kastamonu" }, colors: STD, tiers: [[2, 4200], [10, 3800]], photo: "x-herbal-tea" },
  { seller: "antep", category: "cay-kahve", title: "Dibek Kahvesi Menengiç 250 g (Koli 20)", description: "Antep menengiç kahvesi, geleneksel öğütme, vakumlu.", packType: "KOLI", piecesPerPack: 20, unit: "paket", packName: "koli", moqPacks: 1, attributes: { Net: "250 g", Menşei: "Gaziantep" }, colors: STD, tiers: [[1, 12500], [5, 11500]], photo: "x-turkish-coffee" },
  { seller: "rize", category: "cay-kahve", title: "Filtre Kahve Çekirdeği 1 kg (Koli 10 kg)", description: "Orta kavrum Brezilya blend çekirdek kahve, kafe için.", packType: "KOLI", piecesPerPack: 10, unit: "kg", packName: "koli", moqPacks: 1, attributes: { Kavrum: "Orta", Menşei: "Brezilya blend" }, colors: STD, tiers: [[1, 52000], [5, 48500]], photo: "x-coffee-beans" },

  // ── Temizlik ──
  { seller: "isparta", category: "temizlik", title: "Toz Çamaşır Deterjanı 9 kg (Koli 2)", description: "Renkliler ve beyazlar için, 9 kg toz deterjan.", packType: "KOLI", piecesPerPack: 2, unit: "adet", packName: "koli", moqPacks: 5, attributes: { Net: "9 kg", Tip: "Toz" }, colors: STD, tiers: [[5, 38500], [20, 35500]], photo: "x-detergent" },
  { seller: "isparta", category: "temizlik", title: "Sıvı El Sabunu 5 L Bidon (Koli 4)", description: "Gliserinli, pompalı kullanım için 5 L, otel ve işletmelere.", packType: "KOLI", piecesPerPack: 4, unit: "adet", packName: "koli", moqPacks: 2, attributes: { Hacim: "5 L", İçerik: "Gliserinli" }, colors: [["Gül", 30], ["Okyanus", 25]], tiers: [[2, 15500], [10, 14000]], photo: "x-liquid-soap" },
  { seller: "ambalaj", category: "temizlik", title: "Jumbo Tuvalet Kağıdı 12'li Paket (Koli 6)", description: "3 katlı, kokusuz, 12 rulo paket, kafe ve ofislere.", packType: "KOLI", piecesPerPack: 6, unit: "paket", packName: "koli", moqPacks: 5, attributes: { Rulo: "12'li", Kat: "3" }, colors: STD, tiers: [[5, 21000], [25, 19500]], photo: "x-toilet-paper" },

  // ── Ev Tekstili ──
  { seller: "denizli", category: "ev-tekstili", title: "Pamuk Peştemal 100x180 (Koli 50)", description: "Hamam ve plaj peştemalı, %100 pamuk, saçaklı Denizli dokuma.", packType: "KOLI", piecesPerPack: 50, moqPacks: 1, attributes: { Malzeme: "%100 Pamuk", Ölçü: "100x180 cm" }, colors: [["Çizgili Mavi", 30], ["Çizgili Kırmızı", 24], ["Gri", 20]], tiers: [[1, 6200], [5, 5700], [20, 5200]], photo: "x-bathrobe" },
  { seller: "denizli", category: "ev-tekstili", title: "Pamuklu Çift Kişilik Pike Takımı (Koli 10)", description: "Pamuk karışım pike örtüsü + 2 yastık kılıfı, yıkamada çekmez.", packType: "KOLI", piecesPerPack: 10, moqPacks: 1, attributes: { Kumaş: "%70 Pamuk %30 Polyester", Ebat: "200x220 cm" }, colors: [["Gri", 18], ["Bej", 14], ["Mint", 10]], tiers: [[1, 52000], [5, 48500]], photo: "x-blanket" },
  { seller: "denizli", category: "ev-tekstili", title: "Jakarlı Masa Örtüsü 140x180 (Koli 30)", description: "Leke tutmaz kaplamalı, jakar desenli masa örtüsü.", packType: "KOLI", piecesPerPack: 30, moqPacks: 1, attributes: { Ölçü: "140x180 cm", Özellik: "Leke tutmaz" }, colors: [["Bordo", 20], ["Krem", 24]], tiers: [[1, 8500], [5, 7800]], photo: "x-tablecloth" },
  { seller: "denizli", category: "ev-tekstili", title: "Silikon Elyaf Yastık 50x70 (Koli 20)", description: "Antialerjik silikon elyaf, pamuk kılıflı, orta sertlik.", packType: "KOLI", piecesPerPack: 20, moqPacks: 1, attributes: { Dolgu: "Silikon elyaf", Ölçü: "50x70 cm", Kılıf: "%100 Pamuk" }, colors: STD, tiers: [[1, 9500], [5, 8700]], photo: "x-pillows" },

  // ── Hırdavat ──
  { seller: "karakoy", category: "hirdavat", title: "Tornavida Seti 32 Parça (Koli 12)", description: "CRV çelik uçlar, manyetik, plastik kutulu. Yedek uç dahil.", packType: "KOLI", piecesPerPack: 12, moqPacks: 1, attributes: { Parça: "32", Malzeme: "CRV çelik" }, colors: STD, tiers: [[1, 22000], [5, 20000]], photo: "x-screwdriver" },
  { seller: "karakoy", category: "hirdavat", title: "Çelik Çekiç 500 g Fiber Saplı (Koli 24)", description: "Dövme çelik başlık, kaymaz fiber sap.", packType: "KOLI", piecesPerPack: 24, moqPacks: 1, attributes: { Ağırlık: "500 g", Sap: "Fiber" }, colors: STD, tiers: [[1, 9800], [5, 8900]], photo: "x-hammer" },
  { seller: "karakoy", category: "hirdavat", title: "Kombine Pense ve Anahtar Takımı (Koli 6)", description: "Pense, kargaburun, yan keski ve 8 parça anahtar seti.", packType: "KOLI", piecesPerPack: 6, moqPacks: 1, attributes: { Set: "Pense + anahtar", Malzeme: "CRV çelik" }, colors: STD, tiers: [[1, 38500], [5, 35000]], photo: "x-pliers" },
  { seller: "karakoy", category: "hirdavat", title: "Boya Fırçası Seti 5'li (Koli 36 set)", description: "Doğal kıllı, 1-3 inç boya fırçası seti.", packType: "KOLI", piecesPerPack: 36, moqPacks: 1, attributes: { Set: "5'li", Kıl: "Doğal" }, colors: STD, tiers: [[1, 3200], [5, 2900]], photo: "x-paintbrush" },

  // ── Kağıt & Defter ──
  { seller: "tahtakale", category: "kagit-defter", title: "Yapışkanlı Not Kağıdı 76x76 (Koli 120 adet)", description: "Sarı, 100 yaprak, sıyrılabilir yapışkan.", packType: "KOLI", piecesPerPack: 120, moqPacks: 1, attributes: { Ebat: "76x76 mm", Yaprak: "100" }, colors: [["Sarı", 40], ["Karışık neon", 25]], tiers: [[1, 780], [5, 700]], photo: "x-sticky" },
  { seller: "tahtakale", category: "kagit-defter", title: "A5 Çizgili Sert Kapak Defter 96 Yaprak (Koli 60)", description: "Kuşe sert kapak, dikişli, krem iç kağıt.", packType: "KOLI", piecesPerPack: 60, moqPacks: 1, attributes: { Ebat: "A5", Yaprak: "96", Çizgi: "Çizgili" }, colors: [["Karışık kapak", 35]], tiers: [[1, 2200], [5, 2000]], photo: "x-notebooks" },
  { seller: "tahtakale", category: "kagit-defter", title: "Beyaz Zarf 11x22 Silikonlu (Koli 1000)", description: "Silikonlu kapaklı, 90 gr kağıt, resmî yazışma zarfı.", packType: "KOLI", piecesPerPack: 1000, moqPacks: 1, attributes: { Ebat: "11x22 cm", Kağıt: "90 gr" }, colors: STD, tiers: [[1, 95], [5, 85]], photo: "x-envelopes" },

  // ── Kozmetik ──
  { seller: "isparta", category: "kozmetik", title: "Kepeğe Karşı Şampuan 500 ml (Koli 12)", description: "Biberiye ve çay ağacı özlü, günlük kullanım şampuan.", packType: "KOLI", piecesPerPack: 12, moqPacks: 1, attributes: { Hacim: "500 ml", Tip: "Kepeğe karşı" }, colors: STD, tiers: [[1, 5500], [5, 5000]] },
  { seller: "isparta", category: "kozmetik", title: "Gliserinli El ve Vücut Kremi 100 ml (Koli 36)", description: "Yoğun nemlendirici, hızlı emilen, tüp.", packType: "KOLI", piecesPerPack: 36, moqPacks: 1, attributes: { Hacim: "100 ml", İçerik: "Gliserin, E vitamini" }, colors: STD, tiers: [[1, 2600], [5, 2350]], photo: "x-hand-cream" },

  // ── Zeytin & Yağ ──
  { seller: "ege", category: "zeytin-yag", title: "Yeşil Zeytin Domat Kırma (Teneke 10 kg)", description: "Hafif tuzlu, kırma yeşil zeytin, kahvaltılık.", packType: "KOLI", piecesPerPack: 10, unit: "kg", packName: "teneke", moqPacks: 2, attributes: { Çeşit: "Domat", Tuz: "Hafif" }, colors: STD, tiers: [[2, 17500], [10, 16200]], photo: "x-green-olives" },
  { seller: "ege", category: "zeytin-yag", title: "Riviera Zeytinyağı 1 L Şişe (Koli 12)", description: "Rafine ve naturel karışımı, yemeklik ve salata kullanımı.", packType: "KOLI", piecesPerPack: 12, unit: "litre", packName: "koli", moqPacks: 4, attributes: { Hacim: "1 L", Tip: "Riviera" }, colors: STD, tiers: [[4, 27500], [20, 25500]], photo: "x-olive-oil" },
  { seller: "ege", category: "zeytin-yag", title: "Salamura Çizik Zeytin Dolu Varil (Varil 25 kg)", description: "İri çizik yeşil zeytin, salamura, toptancılara.", packType: "KOLI", piecesPerPack: 25, unit: "kg", packName: "varil", moqPacks: 1, attributes: { Çeşit: "Halhalı", Kalibre: "201-230" }, colors: STD, tiers: [[1, 14500], [4, 13500]], photo: "x-olive-barrel" },

  // ── Ambalaj ──
  { seller: "ambalaj", category: "ambalaj", title: "Hava Balonlu Naylon 100 cm x 100 m (Koli 4 rulo)", description: "Kargo koruma balonlu naylon, 30 gr/m².", packType: "KOLI", piecesPerPack: 4, packName: "koli", moqPacks: 2, attributes: { En: "100 cm", Boy: "100 m" }, colors: STD, tiers: [[2, 35000], [10, 32000]], photo: "x-bubble-wrap" },
  { seller: "ambalaj", category: "ambalaj", title: "Şeffaf Koli Bandı 48 mm x 100 yd (Koli 72)", description: "45 mikron, akrilik yapışkanlı, sessiz.", packType: "KOLI", piecesPerPack: 72, moqPacks: 1, attributes: { En: "48 mm", Boy: "100 yd" }, colors: [["Şeffaf", 40], ["Kahverengi", 30]], tiers: [[1, 3900], [5, 3500]], photo: "x-packing-tape" },
  { seller: "ambalaj", category: "ambalaj", title: "Mikrodalga Uyumlu Yemek Saklama Kabı 750 ml (Koli 150)", description: "Kapaklı, polipropilen, dondurucuya uygun.", packType: "KOLI", piecesPerPack: 150, moqPacks: 1, attributes: { Hacim: "750 ml", Malzeme: "PP" }, colors: STD, tiers: [[1, 1250], [5, 1100]], photo: "x-containers" },

  // ── Bakliyat ──
  { seller: "konya", category: "bakliyat", title: "Baldo Pirinç (Çuval 25 kg)", description: "Pilavlık Osmancık baldo pirinç, parlatılmış.", packType: "KOLI", piecesPerPack: 25, unit: "kg", packName: "çuval", moqPacks: 2, attributes: { Çeşit: "Baldo", Menşei: "Edirne" }, colors: STD, tiers: [[2, 6800], [10, 6300]], photo: "x-rice" },
  { seller: "konya", category: "bakliyat", title: "Dermason Kuru Fasulye (Çuval 25 kg)", description: "Taze mahsul, elenmiş dermason fasulye.", packType: "KOLI", piecesPerPack: 25, unit: "kg", packName: "çuval", moqPacks: 2, attributes: { Çeşit: "Dermason", Menşei: "Bolu" }, colors: STD, tiers: [[2, 7800], [10, 7200]], photo: "x-white-beans" },

  // ── Elektronik ──
  { seller: "perpa", category: "elektronik-aksesuar", title: "Silikon Telefon Kılıfı Universal (Koli 100)", description: "Şeffaf silikon, köşe korumalı, çok modele uygun.", packType: "KOLI", piecesPerPack: 100, moqPacks: 1, attributes: { Malzeme: "TPU silikon", Model: "Çok modelli" }, colors: [["Şeffaf", 70], ["Siyah", 50]], tiers: [[1, 850], [5, 750]], photo: "x-phone-case" },
  { seller: "perpa", category: "elektronik-aksesuar", title: "Araç İçi Telefon Tutucu (Koli 50)", description: "Vantuzlu, 360° dönebilen, ayarlanabilir kıskaç.", packType: "KOLI", piecesPerPack: 50, moqPacks: 1, attributes: { Bağlantı: "Vantuz", Açı: "360°" }, colors: STD, tiers: [[1, 2200], [5, 1950]], photo: "x-phone-holder" },

  // ── Kuruyemiş ──
  { seller: "antep", category: "kuruyemis", title: "Çiğ Kaju İç (Koli 10 kg)", description: "Kabuksuz çiğ kaju, kuruyemişçiler ve pastaneler için.", packType: "KOLI", piecesPerPack: 10, unit: "kg", packName: "koli", moqPacks: 1, attributes: { Tip: "Çiğ iç", Menşei: "Vietnam" }, colors: STD, tiers: [[1, 62000], [5, 58000]], photo: "x-cashews" },
  { seller: "antep", category: "kuruyemis", title: "Kuru Kayısı Malatya Jumbo (Koli 10 kg)", description: "Sulfursuz, jumbo boy Malatya kayısısı.", packType: "KOLI", piecesPerPack: 10, unit: "kg", packName: "koli", moqPacks: 1, attributes: { Boy: "Jumbo", Menşei: "Malatya" }, colors: STD, tiers: [[1, 26000], [5, 24000]], photo: "x-apricots" },

  // ── Oyuncak ──
  { seller: "tahtakale", category: "oyuncak", title: "Ahşap Yapboz 24 Parça Çocuk Seti (Koli 36)", description: "Kalın karton/ahşap, 24 parça eğitici yapboz. 3+ yaş.", packType: "KOLI", piecesPerPack: 36, moqPacks: 1, attributes: { Parça: "24", Yaş: "3+" }, colors: [["Karışık desen", 30]], tiers: [[1, 4200], [5, 3800]], photo: "x-puzzle" },

  // ── Sebze ──
  { seller: "hal", category: "sebze", title: "Kuru Soğan (Çuval 20 kg)", description: "Orta boy kuru soğan, kurutulmuş ve elenmiş.", packType: "KOLI", piecesPerPack: 20, unit: "kg", packName: "çuval", moqPacks: 5, attributes: { Boy: "Orta", Menşei: "Tokat" }, colors: [["Standart", 500]], tiers: [[5, 1200], [20, 1050]], photo: "x-onions" },

  // ── Züccaciye ──
  { seller: "zuccaciye", category: "zuccaciye", title: "Kapaklı Cam Saklama Kavanozu 1 L (Koli 24)", description: "Hermetik vidalı kapak, bakliyat ve kuruyemiş saklama.", packType: "KOLI", piecesPerPack: 24, moqPacks: 1, attributes: { Hacim: "1 L", Malzeme: "Cam" }, colors: STD, tiers: [[1, 3200], [5, 2900]], photo: "x-jars" },
];
