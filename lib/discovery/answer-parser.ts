// Kural tabanlı cevap ayrıştırıcı: keşif ajanı (model) düşerse üreticinin cevabından alanları çıkarır.
// Sorulan alan biliniyorsa tek sayılık cevaplar ("40 bin") o alana yazılır.
import type { CertCode, ManufacturerFields } from "@/lib/match/types";
import type { ProfileField } from "./fields";

const num = (raw: string, mult?: string) => {
  let n = Number(raw.replace(/\./g, "").replace(",", "."));
  if (mult && /^(bin|k)$/i.test(mult)) n *= 1000;
  return Math.round(n);
};
const N = String.raw`(\d[\d.,]*)\s*(bin|k)?`;

export function parseAnswer(text: string, asked: ProfileField[] = []): Partial<ManufacturerFields> {
  const t = text.toLocaleLowerCase("tr-TR");
  const out: Partial<ManufacturerFields> = {};

  let m = t.match(new RegExp(String.raw`(?:ayda|aylık|ayda yaklaşık)\D{0,20}?${N}`)) ?? t.match(new RegExp(String.raw`${N}\s*(?:adet)?\s*(?:\/\s*ay|ayda|aylık)`));
  if (m) out.aylik_kapasite = num(m[1], m[2]);

  m = t.match(new RegExp(String.raw`(?:en az|minimum|min\.?|moq)\D{0,12}?${N}`));
  if (m) out.moq = num(m[1], m[2]);

  m = t.match(/(\d+)\s*(gün|hafta)/);
  if (m) out.termin_gun = /hafta/.test(m[2]) ? Number(m[1]) * 7 : Number(m[1]);

  m = t.match(/(\d+)\s*(kişi|çalışan|personel|işçi)/);
  if (m) out.calisan_sayisi = Number(m[1]);

  const machines = [...t.matchAll(/(\d+)\s*(overlok|reçme|düz makine|örme makinesi|baskı makinesi|makine)/g)].map((x) => `${x[1]} ${x[2]}`);
  if (machines.length) out.makine_parki = machines.join(", ");

  const certs: CertCode[] = [];
  if (/oeko/.test(t)) certs.push("OEKO_TEX");
  if (/gots/.test(t)) certs.push("GOTS");
  if (/iso\s*9001/.test(t)) certs.push("ISO_9001");
  if (/\bbci\b/.test(t)) certs.push("BCI");
  if (/\bgrs\b/.test(t)) certs.push("GRS");
  if (certs.length) out.sertifikalar = certs;
  else if (asked.includes("sertifikalar") && /\b(yok|hiç)\b/.test(t)) out.sertifikalar = [];

  const countries = ["Almanya", "Hollanda", "İngiltere", "Fransa", "İspanya", "İtalya", "ABD", "Rusya", "Irak", "Polonya", "Belçika"];
  const found = countries.filter((c) => t.includes(c.toLocaleLowerCase("tr-TR")));
  if (found.length) out.ihracat_ulkeleri = found;
  else if (asked.includes("ihracat_ulkeleri") && /ihracat\D{0,15}(yok|yapmıyoruz)/.test(t)) out.ihracat_ulkeleri = [];

  // Tek bir sayı ve tek bir sorulan sayısal alan varsa: "40 bin" → o alan
  const numericAsked = asked.filter((f) => ["aylik_kapasite", "moq", "termin_gun", "calisan_sayisi"].includes(f));
  const nums = [...t.matchAll(new RegExp(N, "g"))];
  if (numericAsked.length === 1 && nums.length === 1 && out[numericAsked[0] as keyof ManufacturerFields] == null) {
    (out as Record<string, number>)[numericAsked[0]] = num(nums[0][1], nums[0][2]);
  }
  return out;
}
