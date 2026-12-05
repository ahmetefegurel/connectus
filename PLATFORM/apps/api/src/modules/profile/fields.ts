// Profil asistanının doldurduğu üretim kabiliyeti alanları ve sıradaki soruyu seçen saf fonksiyonlar.
// Model düşerse aynı liste sabit soru sırası olarak kullanılır.
import type { Capability, CertCode } from "../../db/schema";
import { CERT_LABEL } from "../match/types";

export const PROFILE_FIELDS = [
  "aylik_kapasite", "moq", "termin_gun", "calisan_sayisi", "makine_parki",
  "sertifikalar", "ihracat_ulkeleri", "teslim_sehirleri", "reddedilen_isler",
] as const;
export type ProfileField = (typeof PROFILE_FIELDS)[number];

export const REQUIRED: ProfileField[] = ["aylik_kapasite", "moq", "termin_gun", "calisan_sayisi", "makine_parki", "sertifikalar"];

export const FIELD_LABEL: Record<ProfileField, string> = {
  aylik_kapasite: "Aylık kapasite",
  moq: "Minimum sipariş",
  termin_gun: "Termin",
  calisan_sayisi: "Çalışan sayısı",
  makine_parki: "Makine parkı",
  sertifikalar: "Belgeler",
  ihracat_ulkeleri: "İhracat ülkeleri",
  teslim_sehirleri: "Teslim bölgesi",
  reddedilen_isler: "Almadığı işler",
};

const QUESTIONS: { fields: ProfileField[]; text: string }[] = [
  { fields: ["aylik_kapasite", "moq"], text: "Ayda kaç adet üretebiliyorsunuz, en az kaç adetlik sipariş alıyorsunuz?" },
  { fields: ["termin_gun"], text: "Bir siparişi genelde kaç günde teslim ediyorsunuz?" },
  { fields: ["calisan_sayisi", "makine_parki"], text: "Kaç kişi çalışıyorsunuz, makine parkınızda neler var? (CNC, kenar bantlama, döşeme hattı…)" },
  { fields: ["sertifikalar"], text: "Hangi belgeleriniz var? (E1, FSC, TSE, CE, ISO 9001…) Yoksa 'yok' demeniz yeterli." },
  { fields: ["ihracat_ulkeleri", "reddedilen_isler"], text: "İhracat yaptığınız ülkeler var mı, almadığınız işler neler?" },
];

export function isFilled(c: Capability, k: ProfileField) {
  const v = c[k];
  if (v == null) return false;
  if (typeof v === "string") return v.trim().length > 0;
  return true; // boş dizi bilinçli cevaptır ("belgem yok")
}
export const missingRequired = (c: Capability) => REQUIRED.filter((k) => !isFilled(c, k));
export const nextQuestion = (c: Capability) => QUESTIONS.find((q) => q.fields.some((f) => !isFilled(c, f))) ?? null;

export function formatFieldValue(k: ProfileField, v: unknown): string {
  if (v == null) return "—";
  if (Array.isArray(v)) {
    if (!v.length) return "yok";
    return v.map((x) => (k === "sertifikalar" ? (CERT_LABEL[x as CertCode] ?? x) : k === "teslim_sehirleri" && x === "tum_turkiye" ? "Tüm Türkiye" : x)).join(", ");
  }
  if (typeof v === "number") {
    const n = v.toLocaleString("tr-TR");
    return k === "aylik_kapasite" ? `${n} adet/ay` : k === "moq" ? `${n} adet` : k === "termin_gun" ? `${n} gün` : k === "calisan_sayisi" ? `${n} kişi` : n;
  }
  return String(v);
}

/** Ham değerden doğrulanmış değer; geçersizse null. */
export function normalizeFieldValue(field: ProfileField, raw: unknown): unknown {
  const toNum = (v: unknown) => {
    if (typeof v === "number") return Math.round(v);
    const n = Number(String(v).replace(/\./g, "").replace(",", ".").replace(/[^\d.]/g, ""));
    return Number.isFinite(n) && n > 0 ? Math.round(n) : null;
  };
  const toList = (v: unknown) => (Array.isArray(v) ? v.map(String) : String(v ?? "").split(/[,;]| ve /).map((s) => s.trim()).filter(Boolean));
  switch (field) {
    case "aylik_kapasite":
    case "moq":
    case "termin_gun":
    case "calisan_sayisi":
      return toNum(raw);
    case "sertifikalar": {
      const list = toList(raw).map((s) => s.toLocaleLowerCase("tr-TR"));
      if (list.some((s) => /^(yok|hiç|none)$/.test(s))) return [];
      const map: [RegExp, CertCode][] = [[/iso.?9001/, "ISO_9001"], [/iso.?14001/, "ISO_14001"], [/fsc/, "FSC"], [/\be1\b|formaldehit/, "E1"], [/\bce\b/, "CE"], [/tse/, "TSE"]];
      return [...new Set(list.map((s) => map.find(([re]) => re.test(s))?.[1] ?? null).filter(Boolean))];
    }
    case "ihracat_ulkeleri":
    case "teslim_sehirleri":
      return toList(raw);
    default: {
      const s = String(raw ?? "").trim();
      return s ? s.slice(0, 300) : null;
    }
  }
}

const num = (raw: string, mult?: string) => {
  let n = Number(raw.replace(/\./g, "").replace(",", "."));
  if (mult && /^(bin|k)$/i.test(mult)) n *= 1000;
  return Math.round(n);
};
const N = String.raw`(\d[\d.,]*)\s*(bin|k)?`;

/** Kural tabanlı cevap ayrıştırıcı (model yokken). Sorulan alan biliniyorsa tek sayılık cevap o alana yazılır. */
export function parseAnswer(text: string, asked: ProfileField[] = []): Partial<Capability> {
  const t = text.toLocaleLowerCase("tr-TR");
  const out: Partial<Capability> = {};
  let m =
    t.match(new RegExp(String.raw`(?:ayda|aylık|ayda yaklaşık)\D{0,25}?${N}`)) ??
    t.match(new RegExp(String.raw`${N}\s*(?:adet|sandalye|parça|takım)?\s*(?:\/\s*ay|ayda|aylık)`));
  if (m) out.aylik_kapasite = num(m[1]!, m[2]);
  m = t.match(new RegExp(String.raw`(?:en az|minimum|min\.?|moq)\D{0,12}?${N}`));
  if (m) out.moq = num(m[1]!, m[2]);
  m = t.match(/(\d+)\s*(gün|hafta)/);
  if (m) out.termin_gun = /hafta/.test(m[2]!) ? Number(m[1]) * 7 : Number(m[1]);
  m = t.match(/(\d+)\s*(kişi|çalışan|personel|usta|işçi)/);
  if (m) out.calisan_sayisi = Number(m[1]);
  const machines = [...t.matchAll(/(\d+)\s*(cnc[\w ]{0,10}|kenar bant\w*|döşeme hattı|şerit testere|ebatlama|zımpara\w*|pres|boya kabini|torna|makine)/g)].map((x) => `${x[1]} ${x[2]!.trim()}`);
  if (machines.length) out.makine_parki = machines.join(", ").replace(/\bcnc\b/g, "CNC");
  const certs = normalizeFieldValue("sertifikalar", t.match(/iso\s*9001|iso\s*14001|fsc|\be1\b|formaldehit|\bce\b|tse/g) ?? []) as CertCode[];
  if (certs.length) out.sertifikalar = certs;
  else if (asked.includes("sertifikalar") && /\b(yok|hiç)\b/.test(t)) out.sertifikalar = [];
  const countries = ["Almanya", "Hollanda", "İngiltere", "Fransa", "Irak", "Azerbaycan", "Gürcistan", "Libya", "Katar", "BAE", "Romanya", "Bulgaristan", "ABD"];
  const found = countries.filter((c) => t.includes(c.toLocaleLowerCase("tr-TR")));
  if (found.length) out.ihracat_ulkeleri = found;
  else if (asked.includes("ihracat_ulkeleri") && /ihracat\D{0,15}(yok|yapmıyoruz)/.test(t)) out.ihracat_ulkeleri = [];
  const refuse = t.match(/(?:almıyoruz|yapmıyoruz|almadığımız)[:\s]*(.{3,80})|(.{3,60})\s+(?:almıyoruz|yapmıyoruz)/);
  if (asked.includes("reddedilen_isler") && refuse) out.reddedilen_isler = (refuse[1] ?? refuse[2] ?? "").trim();
  const numericAsked = asked.filter((f) => ["aylik_kapasite", "moq", "termin_gun", "calisan_sayisi"].includes(f));
  const nums = [...t.matchAll(new RegExp(N, "g"))];
  if (numericAsked.length === 1 && nums.length === 1 && out[numericAsked[0] as keyof Capability] == null) {
    (out as Record<string, number>)[numericAsked[0]!] = num(nums[0]![1]!, nums[0]![2]);
  }
  return out;
}
