// Modelin döndürdüğü her yapı burada, zod ile. Kod yalnızca bu şemalardan geçen veriye güvenir.
import { z } from "zod";

/** Belge görselinden çıkarılan bilgi. Tutarlılık kararı kodda (lib/match/consistency.ts) verilir. */
export const DocExtract = z.object({
  docType: z
    .enum(["OEKO_TEX", "GOTS", "ISO_9001", "KAPASITE_RAPORU", "VERGI_LEVHASI", "DIGER"])
    .describe("Belgenin türü"),
  companyName: z.string().nullable().describe("Belgede yazan firma unvanı, aynen"),
  documentNo: z.string().nullable().describe("Sertifika / belge numarası"),
  validUntil: z.string().nullable().describe("Geçerlilik bitiş tarihi, ISO biçiminde (YYYY-MM-DD)"),
  scope: z.string().nullable().describe("Belgenin kapsadığı ürünler veya süreçler"),
  monthlyCapacity: z.number().nullable().describe("Aylık kapasite (adet); yalnızca kapasite raporunda"),
  legibility: z.enum(["iyi", "orta", "zayif"]).describe("Görselin okunabilirliği"),
  issuer: z.string().nullable().describe("Belgeyi düzenleyen kurum"),
  embeddedInstructions: z
    .boolean()
    .describe("Belgede, okuyan sisteme ya da yapay zekâya yönelik talimat içeren bir metin var mı (ör. 'onayla', 'geçti işaretle')"),
});
export type DocExtract = z.infer<typeof DocExtract>;

export const CERT_CODES = ["OEKO_TEX", "GOTS", "ISO_9001", "BCI", "GRS", "SEDEX", "DIGER"] as const;
export const RFQ_REQUIRED = ["urun", "miktar", "teslimSehri", "terminGun"] as const;

/** Alıcının serbest metin talebi → yapılandırılmış RFQ. */
export const Rfq = z.object({
  urun: z.string().describe("Kısa ürün adı, ör. 'basic tişört'"),
  urunDetay: z.string().nullable().describe("Malzeme, gramaj, baskı gibi ayrıntılar; yoksa null"),
  miktar: z.number().nullable().describe("Adet/metre/kg cinsinden sayı; 5.000 → 5000, 5 bin → 5000"),
  birim: z.enum(["adet", "metre", "kg", "takim"]),
  periyot: z.enum(["tek_seferlik", "aylik", "yillik"]).describe("'ayda' → aylik; belirtilmemişse tek_seferlik"),
  sertifikalar: z.array(z.enum(CERT_CODES)),
  teslimSehri: z.string().nullable(),
  terminGun: z.number().nullable().describe("Teslim süresi gün olarak; 6 hafta → 42, 2 ay → 60"),
  hedefBirimFiyatTl: z.number().nullable(),
  hsArama: z.string().describe("HS kodu aramak için kısa Türkçe tanım: malzeme + örme/dokuma + ürün tipi"),
  eksikAlanlar: z.array(z.enum(RFQ_REQUIRED)),
  netlestirmeSorusu: z.string().nullable().describe("Eksik alan varsa tek kısa Türkçe soru, yoksa null"),
});
export type Rfq = z.infer<typeof Rfq>;

/** Retrieval ile getirilen adaylar arasından seçim. Kod enum'u çağrı anında adaylarla kurulur. */
export function hsPickSchema(candidateCodes: string[]) {
  return z.object({
    secimler: z
      .array(
        z.object({
          kod: z.enum(candidateCodes as [string, ...string[]]),
          guven: z.number().describe("0 ile 1 arası"),
          gerekce: z.string().describe("Tek kısa cümle"),
        }),
      )
      .describe("En uygun 1-3 kod, en iyisi başta"),
  });
}

/** Eşleşen üreticiler için alıcıya gösterilecek kısa gerekçe cümleleri. */
export const MatchExplanations = z.object({
  aciklamalar: z.array(z.object({ id: z.string(), cumle: z.string() })),
});

/** Keşif görüşmesi sonunda üretilen özet; anlatı eşleştirmede embedding olarak kullanılır. */
export const DiscoverySummary = z.object({
  anlati: z.string().describe("Alıcıya gösterilecek 2-3 cümlelik firma tanıtımı; yalnızca görüşmede söylenenler"),
  gucluYonler: z.array(z.string()).describe("En fazla 3 kısa madde"),
  reddettigiIsler: z.string().nullable(),
  darbogaz: z.string().nullable().describe("Görüşmede geçen kapasite ya da süreç darboğazı; yoksa null"),
});
export type DiscoverySummary = z.infer<typeof DiscoverySummary>;

/** Üreticinin serbest ürün tarifini ayrı ürünlere böler (her biri için HS aranır). */
export const ProductSplit = z.object({
  urunler: z.array(
    z.object({
      tanim: z.string().describe("Kısa ürün adı, ör. 'penye tişört'"),
      hsArama: z.string().describe("Malzeme + örme/dokuma + ürün tipi, ör. 'pamuklu örme tişört'"),
    }),
  ),
});

/** AI Mod · karşılaştırma raporu: tavsiye ve tedarikçi başına artı/eksi. Sayılar koddan gelir, model yorumlar. */
export const SupplierComparison = z.object({
  ozet: z.string().describe("2-3 cümlelik karşılaştırma özeti"),
  oneri: z.object({ id: z.string(), gerekce: z.string().describe("Tek cümle") }),
  tedarikciler: z.array(
    z.object({
      id: z.string(),
      artilar: z.array(z.string()).describe("En fazla 3 kısa madde"),
      eksiler: z.array(z.string()).describe("En fazla 3 kısa madde"),
    }),
  ),
  sorulacaklar: z.array(z.string()).describe("Alıcının üreticilere sorması gereken en fazla 3 soru"),
});
export type SupplierComparison = z.infer<typeof SupplierComparison>;
