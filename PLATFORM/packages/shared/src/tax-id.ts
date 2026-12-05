/**
 * Karar 7: Yalnızca vergi levhalı tacirler.
 * - Tüzel kişiler: 10 haneli VKN
 * - Şahıs şirketleri: 11 haneli TCKN (vergi levhası ile birlikte)
 * Bu fonksiyonlar yalnızca biçim ve kontrol hanesini doğrular. Mükellefiyetin gerçekten
 * var olduğu, onboarding sırasında GİB / vergi levhası doğrulama adaptörüyle kontrol edilir.
 */

export function isValidVkn(vkn: string): boolean {
  if (!/^\d{10}$/.test(vkn)) return false;
  const d = vkn.split("").map(Number);
  let sum = 0;
  for (let i = 0; i < 9; i++) {
    const tmp = (d[i]! + (9 - i)) % 10;
    let v = (tmp * 2 ** (9 - i)) % 9;
    if (tmp !== 0 && v === 0) v = 9;
    sum += v;
  }
  return (10 - (sum % 10)) % 10 === d[9];
}

export function isValidTckn(tckn: string): boolean {
  if (!/^[1-9]\d{10}$/.test(tckn)) return false;
  const d = tckn.split("").map(Number);
  const odd = d[0]! + d[2]! + d[4]! + d[6]! + d[8]!;
  const even = d[1]! + d[3]! + d[5]! + d[7]!;
  const d10 = (((odd * 7 - even) % 10) + 10) % 10;
  if (d10 !== d[9]) return false;
  const d11 = d.slice(0, 10).reduce((a, b) => a + b, 0) % 10;
  return d11 === d[10];
}

export type TaxIdType = "VKN" | "TCKN";

export function detectTaxId(taxId: string): TaxIdType | null {
  if (isValidVkn(taxId)) return "VKN";
  if (isValidTckn(taxId)) return "TCKN";
  return null;
}
