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
});
export type DocExtract = z.infer<typeof DocExtract>;
