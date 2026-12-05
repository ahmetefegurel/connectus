// Kural tabanlı RFQ ayrıştırıcı: model erişilemezse yedek. Demo cümlesi ve yaygın kalıpları çözer.
// Model çıktısıyla aynı şemayı (Rfq) üretir; ekran hangi yolun kullanıldığını gösterir.
import type { Rfq } from "@/lib/ai/schemas";

const CITIES = [
  "İstanbul", "Bursa", "İzmir", "Ankara", "Antalya", "Kocaeli", "Tekirdağ", "Denizli", "Gaziantep",
  "Kayseri", "Konya", "Adana", "Uşak", "Kahramanmaraş", "Mersin", "Eskişehir", "Sakarya", "Manisa",
];

const PRODUCTS: { re: RegExp; urun: string; hs: string }[] = [
  { re: /polo/i, urun: "polo yaka tişört", hs: "pamuklu örme polo yaka erkek gömlek" },
  { re: /sweat|hırka|kazak/i, urun: "sweatshirt", hs: "pamuklu örme sweatshirt kazak" },
  { re: /eşofman/i, urun: "eşofman takımı", hs: "pamuklu örme eşofman takımı" },
  { re: /t-?shirt|tişört|tisort|atlet|fanila/i, urun: "tişört", hs: "pamuklu örme tişört" },
  { re: /kot|denim|jean/i, urun: "kot pantolon", hs: "pamuklu dokuma kot pantolon" },
  { re: /gömlek/i, urun: "gömlek", hs: "pamuklu dokuma gömlek" },
  { re: /pantolon|şort/i, urun: "pantolon", hs: "pamuklu dokuma pantolon" },
  { re: /elbise/i, urun: "elbise", hs: "kadın elbise" },
  { re: /bebek|body|zıbın/i, urun: "bebek giyim", hs: "pamuklu örme bebek giyim" },
  { re: /çorap/i, urun: "çorap", hs: "pamuklu örme çorap" },
  { re: /havlu|bornoz/i, urun: "havlu", hs: "pamuklu havlu" },
  { re: /nevresim|çarşaf/i, urun: "nevresim takımı", hs: "pamuklu nevresim çarşaf" },
  { re: /perde/i, urun: "perde", hs: "perde" },
  { re: /iş elbise|iş kıyafet|önlük|tulum/i, urun: "iş giysisi", hs: "dokuma iş elbisesi" },
];

function parseNumber(raw: string, suffix?: string): number {
  let n = Number(raw.replace(/\./g, "").replace(",", "."));
  if (suffix && /^(bin|k)$/i.test(suffix)) n *= 1000;
  return Math.round(n);
}

export function heuristicRfq(text: string): Rfq {
  const t = text.trim();

  const prod = PRODUCTS.find((p) => p.re.test(t));
  const qty = t.match(/(\d[\d.,]*)\s*(bin|k)?\s*(adet|parça|metre|kg|takım)?/i);
  const miktar = qty ? parseNumber(qty[1], qty[2]) : null;
  const unitWord = qty?.[3]?.toLowerCase();
  const birim: Rfq["birim"] = unitWord === "metre" ? "metre" : unitWord === "kg" ? "kg" : unitWord === "takım" ? "takim" : "adet";

  const periyot: Rfq["periyot"] = /\bayda\b|aylık/i.test(t) ? "aylik" : /yılda|yıllık/i.test(t) ? "yillik" : "tek_seferlik";

  const sertifikalar: Rfq["sertifikalar"] = [];
  if (/oeko/i.test(t)) sertifikalar.push("OEKO_TEX");
  if (/gots|organik/i.test(t)) sertifikalar.push("GOTS");
  if (/iso\s*9001/i.test(t)) sertifikalar.push("ISO_9001");
  if (/\bbci\b/i.test(t)) sertifikalar.push("BCI");
  if (/\bgrs\b/i.test(t)) sertifikalar.push("GRS");

  const lower = t.toLocaleLowerCase("tr-TR");
  const teslimSehri = CITIES.find((c) => lower.includes(c.toLocaleLowerCase("tr-TR"))) ?? null;

  let terminGun: number | null = null;
  const lead = t.match(/(\d+)\s*(hafta|gün|ay)\b/i);
  if (lead) {
    const n = Number(lead[1]);
    terminGun = /hafta/i.test(lead[2]) ? n * 7 : /ay/i.test(lead[2]) ? n * 30 : n;
  }

  const price = t.match(/(\d[\d.,]*)\s*(tl|₺)\s*(\/|'?den|birim)?/i);
  const hedefBirimFiyatTl = price ? parseNumber(price[1]) : null;

  const material = /%?\s*100\s*pamuk|pamuklu|pamuk/i.test(t) ? "%100 pamuk" : /polyester/i.test(t) ? "polyester" : null;
  const urunDetay = [material, /baskı/i.test(t) ? "baskılı" : null].filter(Boolean).join(", ") || null;

  const eksikAlanlar: Rfq["eksikAlanlar"] = [];
  if (!prod) eksikAlanlar.push("urun");
  if (miktar == null) eksikAlanlar.push("miktar");
  if (!teslimSehri) eksikAlanlar.push("teslimSehri");
  if (terminGun == null) eksikAlanlar.push("terminGun");

  const SORU: Record<string, string> = { urun: "hangi ürün", miktar: "kaç adet", teslimSehri: "hangi şehre teslim", terminGun: "ne kadar sürede" };

  return {
    urun: prod?.urun ?? t.slice(0, 40),
    urunDetay,
    miktar,
    birim,
    periyot,
    sertifikalar,
    teslimSehri,
    terminGun,
    hedefBirimFiyatTl,
    hsArama: prod ? (material === "polyester" ? prod.hs.replace("pamuklu", "polyester") : prod.hs) : t.slice(0, 60),
    eksikAlanlar,
    netlestirmeSorusu: eksikAlanlar.length
      ? `Talebi tamamlamak için: ${eksikAlanlar.map((k) => SORU[k]).join(", ")}?`
      : null,
  };
}
