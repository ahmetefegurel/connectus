/** Mobilya hırdavatı sözlüğü: ürün ailesi tanıma (katalog başlığı ve alıcı isteği için). Platform bilgisidir, satıcı karakteri içermez. */
import { fold } from "../catalog/search-engine";

export const FAMILIES = ["teker", "ayak", "mentese", "ray", "amortisor", "kulp", "vida", "sunger", "kumas", "levha"] as const;
export type Family = (typeof FAMILIES)[number];

export const FAMILY_LABEL: Record<Family, string> = {
  teker: "Mobilya tekeri",
  ayak: "Mobilya ayağı",
  mentese: "Menteşe",
  ray: "Çekmece rayı",
  amortisor: "Amortisör",
  kulp: "Kulp",
  vida: "Vida & bağlantı",
  sunger: "Sünger",
  kumas: "Döşemelik kumaş",
  levha: "Sunta / MDF / bant",
};

/** fold() edilmiş metin üzerinde çalışır (ı→i, ş→s ...) */
const WORDS: Record<Family, RegExp> = {
  teker: /teker|caster/,
  ayak: /\bayag|\bayak/,
  mentese: /mentese/,
  ray: /\bray(i|lar)?\b|cekmece ray|kizak/,
  amortisor: /amortisor|piston/,
  kulp: /\bkul[pb]|tutamak/,
  vida: /vida|minifiks|kavela|trifon|civata|dubel|baglanti eleman/,
  sunger: /sunger|elyaf|dansite/,
  kumas: /kumas|kadife|keten|suni deri|dosemelik/,
  levha: /sunta|\bmdf|kenar band|levha|\blam\b/,
};

export function familyOf(text: string): Family | null {
  const t = fold(text);
  for (const f of FAMILIES) if (WORDS[f].test(t)) return f;
  return null;
}
