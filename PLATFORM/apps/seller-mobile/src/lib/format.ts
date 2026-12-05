import { orderedAssortment } from "./constants";
import type { PackType } from "./types";

/** Tüm tutarlar kuruş (integer). packages/shared/src/money.ts formatTL ile aynı. */
export function formatTL(kurus: number): string {
  try {
    return new Intl.NumberFormat("tr-TR", { style: "currency", currency: "TRY" }).format(kurus / 100);
  } catch {
    // Intl desteği olmayan ortamlar için yedek
    return `${(kurus / 100).toFixed(2).replace(".", ",")} ₺`;
  }
}

/** Ticari (half-up) yuvarlama — packages/shared/src/money.ts ile aynı. */
function roundHalfUp(value: number): number {
  return Math.sign(value) * Math.round(Math.abs(value) + Number.EPSILON);
}

/**
 * Kullanıcının yazdığı TL tutarını kuruşa çevirir. "149,90", "149.90", "1.250,50" kabul edilir.
 * Geçersizse null döner.
 */
export function parseTLToKurus(input: string): number | null {
  let s = input.trim().replace(/\s|₺|TL/gi, "");
  if (!s) return null;
  if (s.includes(",")) {
    // Türkçe biçim: nokta binlik ayırıcı, virgül ondalık
    s = s.replace(/\./g, "").replace(",", ".");
  }
  if (!/^\d+(\.\d{1,2})?$/.test(s)) return null;
  return roundHalfUp(Number(s) * 100);
}

/** Pozitif tam sayı okur; geçersizse null. */
export function parsePositiveInt(input: string): number | null {
  const s = input.trim();
  if (!/^\d+$/.test(s)) return null;
  const n = Number(s);
  return n > 0 ? n : null;
}

/** 0 dahil tam sayı okur; geçersizse null. */
export function parseNonNegativeInt(input: string): number | null {
  const s = input.trim();
  if (!/^\d+$/.test(s)) return null;
  return Number(s);
}

/** "Seri: S1 M2 L2 XL1 (6 adet)" veya "Koli: 24 adet". Bedenler standart sırada (orderedAssortment). */
export function packLabel(p: {
  packType: PackType;
  piecesPerPack: number;
  assortment?: Record<string, number> | null;
}): string {
  if (p.packType === "SERI" && p.assortment && Object.keys(p.assortment).length > 0) {
    const parts = orderedAssortment(p.assortment).map(([size, n]) => `${size}${n}`);
    return `Seri: ${parts.join(" ")} (${p.piecesPerPack} adet)`;
  }
  return `Koli: ${p.piecesPerPack} adet`;
}

export function formatDate(iso: string | null | undefined): string {
  if (!iso) return "-";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "-";
  try {
    return d.toLocaleString("tr-TR", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
  } catch {
    return d.toISOString().slice(0, 16).replace("T", " ");
  }
}

export function formatVat(bps: number): string {
  return `%${bps / 100}`;
}
