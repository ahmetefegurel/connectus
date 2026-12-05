// İstemci tarafında da kullanılan RFQ biçimlendirme yardımcıları (sunucu bağımlılığı yok).
import type { Rfq } from "@/lib/ai/schemas";

export const CERT_TEXT: Record<string, string> = {
  OEKO_TEX: "OEKO-TEX", GOTS: "GOTS", ISO_9001: "ISO 9001", BCI: "BCI", GRS: "GRS", SEDEX: "SEDEX", DIGER: "Diğer",
};
const PERIOD: Record<string, string> = { aylik: "/ay", yillik: "/yıl", tek_seferlik: "" };

export function rfqChips(r: Rfq): [string, string][] {
  const out: [string, string | null][] = [
    ["Ürün", [cap(r.urun), r.urunDetay].filter(Boolean).join(" · ")],
    ["Miktar", r.miktar != null ? `${r.miktar.toLocaleString("tr-TR")} ${r.birim}${PERIOD[r.periyot] ?? ""}` : null],
    ["Sertifika", r.sertifikalar.length ? r.sertifikalar.map((c) => CERT_TEXT[c] ?? c).join(", ") : null],
    ["Teslim", r.teslimSehri],
    ["Termin", r.terminGun != null ? `${r.terminGun} gün` : null],
    ["Hedef fiyat", r.hedefBirimFiyatTl != null ? `${r.hedefBirimFiyatTl.toLocaleString("tr-TR")} TL` : null],
  ];
  return out.filter((x): x is [string, string] => Boolean(x[1]));
}

export function tl(n: number): string {
  return `${n.toLocaleString("tr-TR", { maximumFractionDigits: 2 })} TL`;
}

export function shortDate(iso: string): string {
  return new Date(iso).toLocaleString("tr-TR", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
}

export function cap(s: string): string {
  return s ? s.charAt(0).toLocaleUpperCase("tr-TR") + s.slice(1) : s;
}
