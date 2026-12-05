// Sert filtreler. Her ret okunur bir nedenle döner; alıcı ekranındaki "Elenenler" listesi buradan gelir.
import { CERT_LABEL, type Manufacturer, type MatchRequest } from "./types";

export type FilterResult = { pass: boolean; reasons: string[] };

const nf = new Intl.NumberFormat("tr-TR");
export const fmt = (n: number) => nf.format(n);

/** Talebin aylık karşılığı: tek seferlik siparişte termin süresine yayılır. */
export function monthlyDemand(req: MatchRequest): number | null {
  if (req.quantity == null) return null;
  if (req.period === "aylik") return req.quantity;
  if (req.period === "yillik") return Math.ceil(req.quantity / 12);
  const months = Math.max(1, (req.leadTimeDays ?? 30) / 30);
  return Math.ceil(req.quantity / months);
}

export function normCity(s: string): string {
  return s
    .toLocaleLowerCase("tr-TR")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/ı/g, "i")
    .trim();
}

const declared = (m: Manufacturer, k: keyof Manufacturer["fields"]) => !m.declared || m.declared.includes(k);

export function checkFilters(req: MatchRequest, m: Manufacturer): FilterResult {
  const reasons: string[] = [];
  const f = m.fields;

  // 1) Ürün grubu: HS ilk 4 hane; HS yoksa kategori
  const wanted4 = new Set(req.hs6.map((c) => c.slice(0, 4)));
  const own = m.products.map((p) => p.hs6).filter((c): c is string => Boolean(c));
  if (wanted4.size > 0) {
    if (!own.some((c) => wanted4.has(c.slice(0, 4)))) {
      const ownTxt = own.length ? [...new Set(own.map((c) => c.slice(0, 4)))].join(", ") : "tanımsız";
      reasons.push(`Ürün grubu uymuyor (üretici: ${ownTxt}, talep: ${[...wanted4].join(", ")})`);
    }
  } else if (req.categoryId && !m.products.some((p) => p.categoryId === req.categoryId)) {
    reasons.push("Bu kategoride ürünü yok");
  }

  // 2) Kapasite (yalnızca beyan edilmişse eler; beyan yoksa skor düşer)
  const demand = monthlyDemand(req);
  if (demand != null && f.aylik_kapasite != null && f.aylik_kapasite < demand) {
    reasons.push(`Kapasite ${fmt(f.aylik_kapasite)}/ay < ${fmt(demand)}`);
  }

  // 3) Minimum sipariş
  if (req.quantity != null && f.moq != null && f.moq > req.quantity) {
    reasons.push(`Minimum sipariş ${fmt(f.moq)} > ${fmt(req.quantity)}`);
  }

  // 4) Zorunlu sertifikalar
  const have = new Set(f.sertifikalar ?? []);
  for (const c of req.certifications) {
    if (c !== "DIGER" && !have.has(c)) reasons.push(`${CERT_LABEL[c]} yok`);
  }

  // 5) Termin
  if (req.leadTimeDays != null && f.termin_gun != null && declared(m, "termin_gun") && f.termin_gun > req.leadTimeDays) {
    reasons.push(`Termin ${f.termin_gun} gün > ${req.leadTimeDays} gün`);
  }

  // 6) Teslim bölgesi
  if (req.deliveryCity) {
    const cities = f.teslim_sehirleri ?? ["tum_turkiye"];
    const ok = cities.includes("tum_turkiye") || cities.some((c) => normCity(c) === normCity(req.deliveryCity!));
    if (!ok) reasons.push(`${req.deliveryCity} için teslimat yok (yalnızca ${cities.join(", ")})`);
  }

  return { pass: reasons.length === 0, reasons };
}
