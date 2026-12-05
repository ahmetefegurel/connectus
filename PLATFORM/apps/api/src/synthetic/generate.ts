/**
 * Sentetik esnaf sohbetleri üreticisi.
 *
 * Her sohbet bir SİMÜLASYONDUR, sonuç önceden seçilmez: alıcı mesaj atar, satıcı gizli karakterine göre
 * (yanıt hızı, esneklik, yaratıcılık, ölçü titizliği, kapasite, platform dışı eğilimi) davranır, alıcı
 * kendi önceliklerine göre karar verir; teslim ve iade de olasılıkla belirlenir. Böylece sonuç dağılımı
 * (anlaşma olmayan > tamamlanan > iade) davranıştan kendiliğinden çıkar.
 *
 * Metin, şablon bankası + kişi tarzı dönüşümleriyle yazılır (deterministik, tohumlu). Kelime çeşitliliği bu yüzden
 * sınırlıdır (bkz. quality.json → distinct-1/2); sonraki adım, aynı iskeleti modelle yeniden yazdırmak (source: "llm").
 */
import { FAMILY_CATEGORY, MH_SELLERS, type Family, type MhSeller } from "./sellers";

/* ───────────── Tohumlu rastgelelik ───────────── */

export function rng(seed: number) {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    next,
    chance: (p: number) => next() < p,
    pick: <T>(arr: readonly T[]): T => arr[Math.floor(next() * arr.length)]!,
    int: (lo: number, hi: number) => lo + Math.floor(next() * (hi - lo + 1)),
    /** Log-normal gecikme: medyan etrafında sağa çarpık */
    lognormal: (median: number, sigma = 0.8) => {
      const u = Math.max(1e-9, next());
      const v = next();
      const z = Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
      return median * Math.exp(sigma * z);
    },
    weighted: <T>(items: readonly (readonly [T, number])[]): T => {
      const total = items.reduce((s, [, w]) => s + w, 0);
      let r = next() * total;
      for (const [x, w] of items) if ((r -= w) <= 0) return x;
      return items[items.length - 1]![0];
    },
  };
}
export type Rng = ReturnType<typeof rng>;

/* ───────────── Veri biçimi ───────────── */

export type Outcome = "COMPLETED" | "RETURNED" | "NO_DEAL";
export type Reason =
  | "sorunsuz"
  | "tekrar_siparis"
  | "pazarlikla_dondu"
  | "alternatifle_kurtarildi"
  | "cevapsiz"
  | "fiyat"
  | "kapasite"
  | "termin"
  | "alici_vazgecti"
  | "platform_disi"
  | "olcu_uyumsuz"
  | "kalite"
  | "hasar_eksik"
  | "renk_farki";

export interface SynthMessage {
  from: "buyer" | "seller";
  /** Sohbet başından itibaren dakika */
  at: number;
  text: string;
}

export interface SynthConversation {
  id: string;
  sellerKey: string;
  productTitle: string;
  family: Family;
  category: string;
  buyer: { type: string; city: string; style: string; priority: string };
  quantity: number;
  unitPrice: number;
  /** Simülasyon başlangıcı: bugünden kaç gün önce */
  daysAgo: number;
  messages: SynthMessage[];
  outcome: Outcome;
  reason: Reason;
  /** İşin bağlandığı ya da koptuğu mesajın sırası */
  turningPoint: number;
  /** Platformun kendi kayıtlarından bildiği olgular (sipariş, teslim, iade) */
  facts: { ordered: boolean; promisedDays: number | null; deliveredDays: number | null; returned: boolean };
  source: "sablon" | "llm";
}

/* ───────────── Kişiler ───────────── */

const BUYER_TYPES = [
  ["koltuk imalatçısı", ["teker", "ayak", "sunger", "kumas", "amortisor", "vida"]],
  ["mutfak dolabı atölyesi", ["mentese", "ray", "kulp", "levha", "vida", "amortisor"]],
  ["mobilya mağazası", ["teker", "ayak", "kulp", "mentese"]],
  ["ofis mobilyası üreticisi", ["teker", "amortisor", "ray", "vida", "levha"]],
  ["hırdavat bayisi", ["teker", "mentese", "kulp", "vida", "ray"]],
  ["e-ticaret satıcısı", ["kulp", "ayak", "teker", "amortisor"]],
  ["otel ve proje firması", ["levha", "kumas", "sunger", "mentese", "ray"]],
  ["yatak ve baza üreticisi", ["sunger", "amortisor", "kumas", "ayak", "vida"]],
] as const;
const CITIES = ["İstanbul", "Ankara", "İzmir", "Bursa", "Kayseri", "Konya", "Antalya", "Adana", "Gaziantep", "Samsun", "Eskişehir", "Trabzon", "Diyarbakır", "Denizli", "Manisa", "Sakarya", "Kocaeli", "Erzurum", "Malatya", "Mersin"];
const STYLES = ["samimi", "resmi", "kisa", "ascii", "sesli"] as const;
type Style = (typeof STYLES)[number];
const PRIORITIES = ["fiyat", "sorunsuz", "acil", "dengeli", "buyuk"] as const;
type Priority = (typeof PRIORITIES)[number];

/* ───────────── Aileye özel teknik dil ───────────── */

const SPEC: Record<Family, { ask: string[]; answer: string[]; returnWhy: [Reason, string][]; nounOf: string }> = {
  teker: {
    nounOf: "teker",
    ask: ["çapı kaç bunun", "teker başı kaç kilo taşıyor", "frenli mi frensiz mi", "tablalı mı pimli mi", "parkeyi çizer mi", "poliüretan mı naylon mu"],
    answer: ["{cap} mm, teker başı {yuk} kilo taşır, yük testi raporu var", "{cap}'lik, frenli frensiz ikisi de var, tabla 4 delik", "poliüretan, parkeye iz yapmaz, {yuk} kilo garanti"],
    returnWhy: [["olcu_uyumsuz", "{cap} dedik {cap2} gelmiş abi, takamıyoruz"], ["kalite", "frenler tutmuyor, koltuk kayıyor müşteri geri getirdi"], ["hasar_eksik", "kolilerin {n} tanesi eksik çıktı"]],
  },
  ayak: {
    nounOf: "ayak",
    ask: ["boyu kaç", "civatası M8 mi", "boyası çiziliyor mu", "ayarlı mı"],
    answer: ["{boy} cm, M8 civatalı, elektrostatik boya", "M8 dişli, +2 cm ayarlı"],
    returnWhy: [["kalite", "boyalar çizik geldi, kanepeye takamadık"], ["olcu_uyumsuz", "M8 dedik M10 gelmiş"], ["hasar_eksik", "{n} koli eksik"]],
  },
  mentese: {
    nounOf: "menteşe",
    ask: ["35'lik kap mı", "frenli mi", "düz mü yarım bindirme mi", "kaç derece açılıyor"],
    answer: ["35 kap, hidrolik frenli, düz ve yarım bindirme ikisi de var", "110 derece açılır, yavaş kapanır, kıskacı oynamaz"],
    returnWhy: [["kalite", "frenleri bir ayda bitti, kapaklar çarpıyor"], ["olcu_uyumsuz", "yarım bindirme istedik düz gelmiş"], ["hasar_eksik", "kutulardan eksik çıktı"]],
  },
  ray: {
    nounOf: "ray",
    ask: ["kaç santim", "tam açılım mı", "kaç kilo taşır", "frenli mi"],
    answer: ["{boy} cm, tam açılım, {yuk} kilo, frenli", "bilyalı teleskopik, {boy}'lik, tam çekiliyor"],
    returnWhy: [["kalite", "raylar sıkışıyor, çekmece takılıyor"], ["olcu_uyumsuz", "45 dedik 40 gelmiş"], ["hasar_eksik", "takımların sağ solu eksik"]],
  },
  amortisor: {
    nounOf: "amortisör",
    ask: ["kaç newton", "boyu kaç milim", "bazaya uyar mı"],
    answer: ["{n2} newton, {boy}0 mm, baza tipi bağlantı", "kapak için 100 N, baza için 800 N çift"],
    returnWhy: [["kalite", "kuvveti düşük, kapak açık durmuyor"], ["olcu_uyumsuz", "800 dedik 600 gelmiş"], ["hasar_eksik", "bir kısmı gaz kaçırıyor"]],
  },
  kulp: {
    nounOf: "kulp",
    ask: ["delik arası kaç", "mat siyah mı parlak mı", "kaplaması soyulur mu", "vidası içinde mi"],
    answer: ["delik arası 128, mat siyah, vidası kutuda", "zamak döküm, kaplama tuz testinden geçti"],
    returnWhy: [["kalite", "kaplama soyuluyor, müşteri iade etti"], ["renk_farki", "mat dedik parlak gelmiş"], ["olcu_uyumsuz", "128 istedik 96 gelmiş"]],
  },
  vida: {
    nounOf: "vida",
    ask: ["4x16 mı", "sarı mı beyaz mı", "kutu kaç adet", "ucu yıldız mı"],
    answer: ["4x16 sarı, kutu 1000'li, yıldız uç", "minifiks 15'lik, pimiyle beraber"],
    returnWhy: [["hasar_eksik", "kutular 1000 değil 800 çıkıyor"], ["kalite", "başları kırılıyor"], ["olcu_uyumsuz", "16 dedik 20 gelmiş"]],
  },
  sunger: {
    nounOf: "sünger",
    ask: ["dansite kaç", "ölçüye kesiyor musunuz", "oturumda çöker mi", "yanmaz sertifikası var mı"],
    answer: ["{n2} dansite, istediğin ölçüde keseriz", "35 dansite oturum için, çökme yapmaz, test raporu var"],
    returnWhy: [["kalite", "söylenen dansite değil, iki haftada çöktü"], ["olcu_uyumsuz", "8 cm dedik 5 cm gelmiş"], ["hasar_eksik", "paketler ezik geldi"]],
  },
  kumas: {
    nounOf: "kumaş",
    ask: ["martindale kaç", "eni kaç", "renk kartelası atar mısın", "leke tutmaz mı", "aynı lottan mı gelir"],
    answer: ["140 en, martindale 50 bin, leke tutmaz", "kartelayı atıyorum, aynı lottan veririz"],
    returnWhy: [["renk_farki", "karteladaki renk değil, iki top farklı ton"], ["kalite", "tüylenme yaptı, müşteri şikayet etti"], ["hasar_eksik", "topun içinde ek var"]],
  },
  levha: {
    nounOf: "levha",
    ask: ["kalınlık 18 mi", "ebat kaç", "ölçüye kesim yapıyor musunuz", "bantlıyor musunuz"],
    answer: ["18 mm, 210x280, kesim ve bantlama yaparız", "melamin beyaz 18'lik, kesim listesi atarsan keseriz"],
    returnWhy: [["hasar_eksik", "plakaların köşeleri kırık geldi"], ["olcu_uyumsuz", "kesim ölçüleri yanlış"], ["kalite", "yüzeyde çizik var"]],
  },
};

/** Teknik cevap ürünün GERÇEK özelliklerinden kurulur; böylece sohbetteki bilgi katalogla tutarlı kalır */
function specAnswer(attrs: Record<string, string>, colors: readonly string[], r: Rng): string {
  const entries = Object.entries(attrs);
  const chosen = entries.sort(() => r.next() - 0.5).slice(0, r.int(2, 3));
  const body = chosen.map(([k, val]) => (r.chance(0.5) ? `${k.toLocaleLowerCase("tr")} ${val}` : val)).join(", ");
  const tail = r.pick(["", "", ", test raporu da var", ", numune de gönderebilirim", colors.length > 1 ? `, renk olarak ${colors.join(", ")} var` : "", ", istersen ölçülü çizim atayım"]);
  return `${r.pick(["", "abi ", "şöyle: ", "bakın "])}${body}${tail}`;
}

/* ───────────── Şablon bankası ───────────── */

const B = {
  hi: {
    samimi: ["abi selamün aleyküm", "selam abi kolay gelsin", "hayırlı işler usta", "kardeşim merhaba", "abi merhaba"],
    resmi: ["Merhabalar, iyi çalışmalar.", "İyi günler,", "Merhaba, kolay gelsin.", "Selamlar,"],
    kisa: ["slm", "mrb", "selam", "kolay gelsin"],
    ascii: ["selam abi kolay gelsin", "merhaba abi", "hayirli isler"],
    sesli: ["abi merhaba şimdi şöyle", "selam usta ya işte şöyle bir durum var", "merhaba abi bi dakikanı alayım"],
  },
  need: [
    "{qty} adet {product} lazım",
    "{product} arıyorum, {qty} tane",
    "elimizde bir iş var {qty} adet {product} gerekiyor",
    "{qty} {unitWord} {noun} alacağız",
    "bize {qty} adet {product} lazım olacak",
    "{product} fiyat alabilir miyim, adet {qty}",
    "{qty} adetlik bir sipariş için {noun} bakıyorum",
  ],
  needExtra: {
    fiyat: ["fiyat önemli bizim için", "en iyi fiyatını yazarsan sevinirim", "başka yerden de teklif aldım haberin olsun", "bütçe sıkı"],
    sorunsuz: ["sorunsuz olsun başım ağrımasın", "kalite önemli, geri dönüş istemem", "A kalite olsun yeter", "müşteriye gidecek, temiz iş lazım"],
    acil: ["acil lazım", "bu hafta yetişmesi lazım", "işi teslim edeceğiz, gecikme olmasın", "en geç {days} güne lazım"],
    dengeli: ["", "uygun olursa devamlı alırız", "sürekli çalışabiliriz"],
    buyuk: ["proje işi, devamı gelecek", "toplu alım yapacağız", "yıllık anlaşma da düşünürüz"],
  },
  sellerHi: ["aleyküm selam abi buyur", "merhaba hoş geldiniz", "buyur kardeşim", "selamlar, nasıl yardımcı olalım", "merhabalar", "buyrun abi"],
  quote: [
    "{qty} adet için birim {price} TL + KDV",
    "adeti {price} TL artı KDV veririz",
    "{qty} adete {price} TL yaparız, KDV hariç",
    "birim fiyat {price}, KDV ayrı, kargo bizden",
    "liste {list} ama sana {price} yaparım",
  ],
  stockOk: ["stokta var", "depoda hazır", "{days} günde çıkar", "üretimden {days} günde teslim"],
  specAskSeller: ["hangi ölçü lazım, bir teyit edelim", "kullanacağın yeri söylersen doğru modeli verelim", "numune göndereyim önce bakın isterseniz", "ölçüyü yazılı atar mısın yanlış olmasın"],
  counter: ["son kaç olur", "biraz kır abi", "{target} olur mu", "peşin versem ne yaparsın", "{qty} alıyorum bir iskonto yap", "başka yer {target} veriyor", "pahalı geldi biraz"],
  accept: ["tamam senin için {price} olsun", "peki {price} yapalım, anlaştık", "olur abi {price} TL'ye veriyorum", "peşine {price} yaparım", "tamam devamlılık olsun diye {price}"],
  partial: ["en son {price} yapabilirim", "{price} TL'nin altına inemem kusura bakma", "{price} veririm daha aşağısı zarar"],
  refuse: ["fiyat net abi, pazarlık yok", "bu fiyat zaten dip", "kusura bakma indirim yapamıyoruz", "maliyet arttı, fiyat sabit"],
  capacityNo: ["o kadar yok abi", "{qty} adet yetiştiremeyiz", "elimizde {cap} kadar var, fazlası yok", "kapasite dolu bu ay"],
  alternative: [
    "{cap} adet hemen çıkarırım, kalanını {days} gün sonra ikinci partide gönderirim",
    "bu modelden yok ama muadili var, aynı ölçü, fotoğrafını atıyorum",
    "ortak çalıştığımız atölyeden tamamlarım, kalite aynı",
    "iki partiye bölelim, ilk parti yarın yola çıkar",
    "aynı çapta poliüretan yerine kauçuk var, fiyatı da daha uygun",
  ],
  offPlatform: ["whatsapp'tan yazsana 0532 *** ** ** numaram", "dışarıdan konuşalım daha uygun yaparım", "faturasız olursa %10 düşerim", "elden ödersen komisyon yemeyiz", "watsaptan ulaş abi oradan hallederiz"],
  offPlatformReplyNo: ["yok abi sistemden olsun, güvence var", "platformdan ödeyeceğim kusura bakma"],
  offPlatformReplyYes: ["tamam yazıyorum", "olur numarayı kaydettim"],
  termin: ["ne zaman çıkar", "termin ne olur", "kaç günde gelir", "kargoya ne zaman verirsin"],
  terminAns: ["{days} gün", "{days} güne kapında", "en geç {days} gün", "{days} günde sevk ederiz"],
  buyerYes: ["tamam anlaştık siparişi sistemden geçiyorum", "olur abi sipariş veriyorum", "tamamdır, sepete ekledim ödemeyi yaptım", "anlaştık, havaleyle ödüyorum platformdan", "tamam sipariş oluşturdum kontrol edersin"],
  buyerNo: ["tamam abi düşüneyim dönerim", "başka yerden aldık sağol", "şimdilik vazgeçtik", "müşteri projeyi erteledi, dönerim", "patronla konuşup yazarım"],
  buyerNoPrice: ["pahalı kaldı kusura bakma", "bütçeyi aşıyor abi", "başka yerden daha uygun aldık"],
  buyerFollow: ["abi dönüş yapabilir misin", "?", "merhaba yazmıştım", "fiyat alabilecek miyim", "hala bekliyorum"],
  delivered: ["mallar geldi sağlam, eline sağlık", "teslim aldık sorun yok", "geldi abi temiz iş", "kolileri saydık tamam, teşekkürler"],
  late: ["{days} gün dedin {late} gün oldu abi", "hala gelmedi, müşteriye söz vermiştik", "kargo nerede abi gecikti"],
  lateReply: ["kusura bakma yoğunluk oldu yarın çıkıyor", "nakliyeciden kaynaklı, hallediyoruz", "geciktik haklısın"],
  repeat: ["aynısından {qty} daha lazım", "geçen seferki gibi bir parti daha yollar mısın", "memnun kaldık, tekrar sipariş veriyorum"],
  returnOpen: ["platformdan iade açtım", "itiraz açıyorum, videosu var", "açılış videosunu yükledim"],
  returnReply: ["haklısın değiştiriyoruz", "fotoğraf at bakalım", "bizden kaynaklı değil ama bakalım", "kargo hasarı olabilir, tutanak var mı"],
  thanks: ["eyvallah", "tşk", "sağ ol", "teşekkürler", "👍"],
} as const;

/* ───────────── Tarz dönüşümleri ───────────── */

const ASCII: Record<string, string> = { ç: "c", ğ: "g", ı: "i", ö: "o", ş: "s", ü: "u", Ç: "C", Ğ: "G", İ: "I", Ö: "O", Ş: "S", Ü: "U" };
function styleText(text: string, style: Style, r: Rng): string {
  let t = text.trim();
  if (!t) return t;
  switch (style) {
    case "resmi":
      t = t.charAt(0).toLocaleUpperCase("tr") + t.slice(1);
      if (!/[.?!]$/.test(t)) t += r.chance(0.5) ? "." : "";
      return t.replace(/\babi\b/g, "").replace(/\s+,/g, ",").replace(/^,\s*/, "").replace(/\s{2,}/g, " ").trim();
    case "kisa":
      return t
        .replace(/tamam/g, "tmm")
        .replace(/teşekkürler/g, "tşk")
        .replace(/merhaba/g, "mrb")
        .replace(/selam/g, "slm")
        .replace(/(?<!\d)[.,]|[.,](?!\d)/g, "")
        .toLocaleLowerCase("tr");
    case "ascii":
      return t.replace(/[çğıöşüÇĞİÖŞÜ]/g, (c) => ASCII[c] ?? c).toLowerCase().replace(/(?<!\d)[.,]|[.,](?!\d)/g, r.chance(0.6) ? "" : ",");
    case "sesli":
      return (r.chance(0.4) ? "ya " : "") + t.replace(/(?<!\d)[.,]|[.,](?!\d)/g, "") + (r.chance(0.3) ? " işte" : "");
    default:
      return r.chance(0.7) ? t.toLocaleLowerCase("tr") : t;
  }
}

const fill = (tpl: string, v: Record<string, string | number>) => tpl.replace(/\{(\w+)\}/g, (_, k) => String(v[k] ?? ""));
const tl = (kurus: number) => (kurus / 100).toLocaleString("tr-TR", { minimumFractionDigits: kurus % 100 ? 2 : 0, maximumFractionDigits: 2 });
const qtyText = (q: number, r: Rng) =>
  q >= 1000 && q % 1000 === 0 && r.chance(0.45) ? `${q / 1000} bin` : q >= 1000 && r.chance(0.5) ? q.toLocaleString("tr-TR") : String(q);

function quantityFor(family: Family, r: Rng): number {
  const spikes: Record<Family, number[]> = {
    teker: [200, 400, 500, 1000, 2000, 4000, 5000, 10000, 20000],
    ayak: [100, 200, 400, 800, 1000, 2000, 4000],
    mentese: [500, 1000, 2000, 5000, 10000, 20000],
    ray: [50, 100, 200, 500, 1000, 3000, 6000],
    amortisor: [100, 200, 500, 1000, 2000, 5000],
    kulp: [200, 500, 1000, 2000, 5000, 10000],
    vida: [20000, 50000, 100000, 200000],
    sunger: [20, 50, 100, 200, 500, 1000],
    kumas: [100, 300, 500, 1000, 2000, 5000],
    levha: [50, 100, 200, 500, 1000],
  };
  return r.pick(spikes[family]);
}

/* ───────────── Simülasyon ───────────── */

export function simulate(r: Rng, s: MhSeller, idx: number): SynthConversation {
  const t = s.traits;
  const [family, title, , base, attrs, colors] = r.pick(s.products);
  const fam = family as Family;
  const [buyerType] = r.pick(BUYER_TYPES.filter(([, fams]) => (fams as readonly string[]).includes(fam)).length ? BUYER_TYPES.filter(([, fams]) => (fams as readonly string[]).includes(fam)) : BUYER_TYPES);
  const style = r.pick(STYLES);
  const sStyle: Style = r.pick(["samimi", "samimi", "resmi", "kisa"] as const);
  const priority: Priority = r.weighted([["fiyat", 3], ["sorunsuz", 2.5], ["acil", 1.5], ["dengeli", 2], ["buyuk", 1]] as const);
  const qty = priority === "buyuk" ? Math.max(quantityFor(fam, r), quantityFor(fam, r)) : quantityFor(fam, r);
  const listPrice = Math.round(base * t.priceLevel);
  const marketGap0 = t.priceLevel - 1;
  const spec = SPEC[fam];
  const v = {
    qty: qtyText(qty, r),
    product: title.toLocaleLowerCase("tr").replace(/\s*\(.*?\)/g, ""),
    noun: spec.nounOf,
    unitWord: r.pick(["adet", "tane", "takım"]),
    cap: r.pick([40, 50, 75, 100]),
    cap2: 0,
    yuk: r.pick([30, 40, 60, 80]),
    boy: r.pick([10, 12, 15, 35, 45]),
    n: r.int(2, 9),
    n2: r.pick([28, 35, 100, 800]),
    days: r.pick([3, 5, 7, 10, 14]),
    target: "",
    price: tl(listPrice),
    list: tl(Math.round(listPrice * 1.08)),
  };

  v.cap2 = r.pick([35, 40, 60, 75].filter((x) => x !== v.cap));
  const msgs: SynthMessage[] = [];
  let clock = 0;
  const buyer = (text: string, gap = r.lognormal(4, 1)) => {
    clock += gap;
    if (text.trim()) msgs.push({ from: "buyer", at: Math.round(clock), text: styleText(fill(text, v), style, r) });
  };
  const sellerSay = (text: string, gap: number) => {
    clock += gap;
    if (text.trim()) msgs.push({ from: "seller", at: Math.round(clock), text: styleText(fill(text, v), sStyle, r) });
  };
  const sellerGap = () => Math.max(1, r.lognormal(t.respMin, 0.9));

  let outcome: Outcome = "NO_DEAL";
  let reason: Reason = "alici_vazgecti";
  let turning = 0;
  const facts: SynthConversation["facts"] = { ordered: false, promisedDays: null, deliveredDays: null, returned: false };
  let unit = listPrice;
  let negotiated = false;
  let rescued = false;
  let specConfirmed = false;

  // 1) Alıcının ilk mesajı
  const extra = r.pick(B.needExtra[priority]);
  buyer(`${r.pick(B.hi[style])} ${r.pick(B.need)}${extra ? `, ${extra}` : ""}`, 0);
  const careful = priority === "sorunsuz" || r.chance(0.35);
  const asked = careful && r.chance(0.6);
  if (asked) buyer(r.pick(spec.ask));

  // 2) Satıcı hiç dönmeyebilir
  if (r.chance(t.ghost)) {
    buyer(r.pick(B.buyerFollow), r.lognormal(600, 0.6));
    if (r.chance(0.5)) buyer(r.pick(B.buyerFollow), r.lognormal(1500, 0.5));
    return done("NO_DEAL", "cevapsiz", msgs.length - 1);
  }
  // Yavaş satıcıya alıcı beklemeden başkasına gidebilir
  const firstGap = sellerGap();
  if (firstGap > 240 && r.chance(priority === "acil" ? 0.6 : 0.3)) {
    sellerSay(`${r.pick(B.sellerHi)}, ${r.pick(B.quote)}`, firstGap);
    buyer("kusura bakma abi geç döndün, başka yerden aldık");
    return done("NO_DEAL", "alici_vazgecti", msgs.length - 1);
  }
  sellerSay(`${r.pick(B.sellerHi)}, ${r.pick(B.quote)}`, firstGap);

  // Fiyat yoklaması: alıcı birkaç yerden teklif toplar, çoğuna bir daha dönmez
  if (r.chance(0.17 + Math.max(0, marketGap0) * 1.2)) {
    if (r.chance(0.4)) buyer(r.pick(["tamam not aldım", "ok dönerim", "teşekkürler bakıp dönüyorum"]));
    return done("NO_DEAL", "alici_vazgecti", msgs.length - 1);
  }

  // 3) Kapasite
  if (qty > t.capacity) {
    v.cap = qtyText(Math.round(t.capacity / 1000) * 1000 || t.capacity, r) as unknown as number;
    if (r.chance(t.creativity)) {
      sellerSay(r.pick(B.alternative), sellerGap() / 3);
      rescued = true;
      turning = msgs.length - 1;
      if (!r.chance(0.72)) {
        buyer(r.pick(["iki partide olmaz bize tek seferde lazım", "muadil istemiyoruz kusura bakma"]));
        return done("NO_DEAL", "kapasite", msgs.length - 1);
      }
      buyer(r.pick(["olur, öyle yapalım", "tamam ikinci parti de gecikmesin", "muadilin fotoğrafını at bakayım", "mantıklı"]));
    } else {
      sellerSay(r.pick(B.capacityNo), sellerGap() / 3);
      buyer(r.pick(["anladım sağol", "tamam başka yere bakalım", "peki"]));
      return done("NO_DEAL", "kapasite", msgs.length - 1);
    }
  } else if (r.chance(0.2)) {
    // Varyant/renk/ölçü o an yok: çözüm üreten satıcı muadil ya da parçalı sevk önerir, diğeri "yok" der
    const color = (colors as readonly string[])[0] ?? "o renk";
    buyer(r.pick([`${color.toLocaleLowerCase("tr")} olarak lazım`, "bir boy büyüğü var mı", "hepsi aynı lottan olsun", "ayın 15'ine kadar hepsi lazım"]));
    if (r.chance(t.creativity)) {
      sellerSay(
        r.pick([
          "o şu an bitmiş ama aynı ölçüde muadili var, fotoğrafını atıyorum",
          "yarısı stokta, kalanını üretimden iki partide gönderirim",
          "ortak çalıştığımız atölyeden tamamlarım, kalite aynı",
          "üretimi araya sokarım, ilk parti yarın yola çıkar",
          "o renk yerine bir ton koyusu var, numunesini kargolayayım",
        ]),
        sellerGap() / 3,
      );
      rescued = true;
      turning = msgs.length - 1;
      if (!r.chance(0.8)) {
        buyer(r.pick(["muadil olmaz bize kusura bakma", "parça parça istemiyoruz"]));
        return done("NO_DEAL", "kapasite", msgs.length - 1);
      }
      buyer(r.pick(["olur öyle yapalım", "tamam numuneyi bekliyorum", "mantıklı, devam"]));
    } else {
      sellerSay(r.pick(["o yok abi", "bitti, gelince haber veririm", "stokta kalmadı", "o ölçü yok elimizde"]), sellerGap() / 3);
      buyer(r.pick(["peki", "tamam başka yere bakalım", "anladım"]));
      return done("NO_DEAL", "kapasite", msgs.length - 1);
    }
  } else if (r.chance(0.5)) sellerSay(r.pick(B.stockOk), 1);

  // 4) Ölçü / teknik teyit
  if (r.chance(t.specCare)) {
    if (!careful || r.chance(0.5)) sellerSay(r.pick(B.specAskSeller), r.lognormal(3, 1));
    buyer(r.pick(spec.ask));
    sellerSay(specAnswer(attrs as Record<string, string>, colors as readonly string[], r), sellerGap() / 4);
    specConfirmed = true;
  } else if (asked) {
    sellerSay(r.pick(["standart ölçü abi herkes bunu alıyor", "sorun olmaz", "aynısı, merak etme"]), sellerGap() / 4);
  }

  // 5) Platform dışına çekme
  if (r.chance(t.offPlatform)) {
    sellerSay(r.pick(B.offPlatform), r.lognormal(5, 1));
    turning = msgs.length - 1;
    if (r.chance(0.45)) {
      buyer(r.pick(B.offPlatformReplyYes));
      return done("NO_DEAL", "platform_disi", turning);
    }
    buyer(r.pick(B.offPlatformReplyNo));
  }

  // 6) Pazarlık
  const priceSensitive = priority === "fiyat" || r.chance(0.3);
  const marketGap = t.priceLevel - 1; // + pahalı, - ucuz
  if (priceSensitive || qty >= 5000 || r.chance(0.35)) {
    const target = Math.round(unit * r.pick([0.85, 0.88, 0.9, 0.93]));
    v.target = tl(target);
    buyer(r.pick(B.counter));
    const ix = msgs.length - 1;
    if (r.chance(t.flex)) {
      unit = Math.round(unit * r.pick([0.93, 0.95, 0.96]));
      v.price = tl(unit);
      sellerSay(r.pick(B.accept), sellerGap() / 3);
      negotiated = true;
      turning = msgs.length - 1;
    } else if (r.chance(0.5)) {
      unit = Math.round(unit * 0.98);
      v.price = tl(unit);
      sellerSay(r.pick(B.partial), sellerGap() / 3);
    } else {
      sellerSay(r.pick(B.refuse), sellerGap() / 3);
      if (priceSensitive && r.chance(0.55 + Math.max(0, marketGap) * 2)) {
        buyer(r.pick(["pahalı kaldı kusura bakma", "o zaman olmaz abi", "başka yerden alacağız"]));
        return done("NO_DEAL", "fiyat", ix + 1);
      }
    }
  }

  // 7) Termin
  const promised = r.pick([3, 5, 7, 10, 14]) + (qty > t.capacity / 2 ? 5 : 0);
  if (priority === "acil" || r.chance(0.5)) {
    buyer(r.pick(B.termin));
    v.days = promised;
    sellerSay(r.pick(B.terminAns), sellerGap() / 3);
    if (priority === "acil" && promised > 10 && !r.chance(t.creativity)) {
      buyer(r.pick(["bu termin bize uymaz", "çok geç abi yetişmez", "o tarihe yetişmez kusura bakma"]));
      return done("NO_DEAL", "termin", msgs.length - 1);
    }
  }

  // 8) Alıcı kararı: fiyat seviyesi, güven, hız
  const pClose = 0.56 - Math.max(0, marketGap) * 1.6 + (negotiated ? 0.1 : 0) + (specConfirmed ? 0.05 : 0) - (firstGap > 180 ? 0.12 : 0);
  if (!r.chance(Math.min(0.92, Math.max(0.2, pClose)))) {
    buyer(r.pick(priceSensitive ? B.buyerNoPrice : B.buyerNo));
    return done("NO_DEAL", priceSensitive ? "fiyat" : "alici_vazgecti", msgs.length - 1);
  }
  buyer(r.pick(B.buyerYes));
  if (!turning) turning = msgs.length - 1;
  facts.ordered = true;
  facts.promisedDays = promised;
  sellerSay(r.pick(["hayırlı olsun, hazırlıyoruz", "tamam abi kargoya verince takip no yazarım", "siparişi gördüm teşekkürler"]), sellerGap() / 3);

  // 9) Teslim
  const late = !r.chance(t.onTime);
  const deliveredDays = late ? promised + r.int(3, 12) : Math.max(1, promised - r.int(0, 2));
  facts.deliveredDays = deliveredDays;
  if (late) {
    v.days = promised;
    (v as Record<string, unknown>).late = deliveredDays;
    buyer(r.pick(B.late), promised * 1440 + r.int(60, 600));
    sellerSay(r.pick(B.lateReply), sellerGap());
  }

  // 10) İade: temel oran × (ölçü teyit edilmediyse daha yüksek) × (alıcı titizse biraz düşük)
  const pReturn = t.returnRate * (specConfirmed ? 0.45 : 1.8) * (careful ? 0.85 : 1);
  clock = Math.max(clock, deliveredDays * 1440);
  if (r.chance(pReturn)) {
    const [why, text] = r.pick(spec.returnWhy);
    buyer(text, r.int(60, 1440));
    turning = msgs.length - 1;
    buyer(r.pick(B.returnOpen));
    sellerSay(r.pick(B.returnReply), sellerGap());
    facts.returned = true;
    return done("RETURNED", why, turning);
  }
  buyer(r.pick(B.delivered), r.int(30, 600));
  if (r.chance(0.5)) sellerSay(r.pick(B.thanks), sellerGap() / 2);
  if (r.chance(late ? 0.05 : 0.22)) {
    buyer(r.pick(B.repeat), r.int(5, 30) * 1440);
    return done("COMPLETED", "tekrar_siparis", turning);
  }
  return done("COMPLETED", rescued ? "alternatifle_kurtarildi" : negotiated ? "pazarlikla_dondu" : "sorunsuz", turning);

  function done(o: Outcome, why: Reason, tp: number): SynthConversation {
    outcome = o;
    reason = why;
    return {
      id: `${s.key}-${String(idx).padStart(4, "0")}`,
      sellerKey: s.key,
      productTitle: title,
      family: fam,
      category: FAMILY_CATEGORY[fam],
      buyer: { type: buyerType, city: r.pick(CITIES), style, priority },
      quantity: qty,
      unitPrice: unit,
      daysAgo: r.int(3, 360),
      messages: msgs,
      outcome,
      reason,
      turningPoint: Math.max(0, Math.min(tp, msgs.length - 1)),
      facts,
      source: "sablon",
    };
  }
}

/** Tüm veri seti: satıcı başına hacim ağırlığıyla sohbet sayısı */
export function generateDataset(opts: { total?: number; seed?: number } = {}): SynthConversation[] {
  const total = opts.total ?? 1600;
  const r = rng(opts.seed ?? 20261205);
  const volSum = MH_SELLERS.reduce((s, x) => s + x.traits.volume, 0);
  const out: SynthConversation[] = [];
  for (const s of MH_SELLERS) {
    const n = Math.max(4, Math.round((total * s.traits.volume) / volSum));
    for (let i = 0; i < n; i++) out.push(simulate(r, s, i));
  }
  return out;
}
