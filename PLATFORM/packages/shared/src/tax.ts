/**
 * Satıcı vergi tahmini (bilgilendirme amaçlı; beyanname yerine geçmez, mali müşavir teyidi gerekir).
 * Tutarlar kuruş. Dilimler GVK 103. madde, ücret dışı gelirler (ticari kazanç), 2025 tarifesi.
 */
export const INCOME_TAX_YEAR = 2025;
export const INCOME_TAX_BRACKETS: { upTo: number | null; rateBps: number }[] = [
  { upTo: 158_000_00, rateBps: 1500 },
  { upTo: 330_000_00, rateBps: 2000 },
  { upTo: 800_000_00, rateBps: 2700 },
  { upTo: 4_300_000_00, rateBps: 3500 },
  { upTo: null, rateBps: 4000 },
];
/** Kurumlar vergisi oranı (Ltd./A.Ş.) */
export const CORPORATE_TAX_BPS = 2500;
/** Kâr payı dağıtımında stopaj (ortak gerçek kişiyse) */
export const DIVIDEND_WITHHOLDING_BPS = 1500;

export type TaxType = "SAHIS" | "LTD";

/** Yıllık ticari kazanç → gelir vergisi (artan oranlı) */
export function incomeTax(annualProfit: number): number {
  if (annualProfit <= 0) return 0;
  let tax = 0;
  let prev = 0;
  for (const b of INCOME_TAX_BRACKETS) {
    const top = b.upTo ?? Infinity;
    if (annualProfit > prev) tax += ((Math.min(annualProfit, top) - prev) * b.rateBps) / 10_000;
    prev = top;
  }
  return Math.round(tax);
}

export const corporateTax = (annualProfit: number) => (annualProfit > 0 ? Math.round((annualProfit * CORPORATE_TAX_BPS) / 10_000) : 0);

export const annualTax = (annualProfit: number, type: TaxType) => (type === "LTD" ? corporateTax(annualProfit) : incomeTax(annualProfit));

/** Kazancın girdiği en yüksek dilim oranı (bps) */
export function marginalRateBps(annualProfit: number): number {
  for (const b of INCOME_TAX_BRACKETS) if (b.upTo == null || annualProfit <= b.upTo) return b.rateBps;
  return INCOME_TAX_BRACKETS[INCOME_TAX_BRACKETS.length - 1]!.rateBps;
}

/** Şahıs gelir vergisinin kurumlar vergisini geçtiği yıllık kâr (kuruş; 1.000 TL hassasiyet) */
export function companyBreakEven(): number {
  let lo = 0;
  let hi = 20_000_000_00;
  while (hi - lo > 1_000_00) {
    const mid = Math.floor((lo + hi) / 2);
    if (incomeTax(mid) > corporateTax(mid)) hi = mid;
    else lo = mid;
  }
  return hi;
}
