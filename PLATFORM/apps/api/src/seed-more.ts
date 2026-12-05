/**
 * Ek demo kataloğu kaydı: seed-extra.ts ve seed-more-*.ts dosyalarındaki kategori, satıcı, ürün ve fotoğrafları toplar.
 * seed-data.ts yalnızca bu dosyayı okur.
 */
import { EXTRA_ITEMS, type ExtraItem } from "./seed-extra";
import extraPhotos from "./seed-photos-extra.json";
import { MORE_D_CATEGORIES, MORE_D_ITEMS, MORE_D_SELLERS } from "./seed-more-d";
import photosD from "./seed-photos-more-d.json";
import { MORE_E_CATEGORIES, MORE_E_ITEMS, MORE_E_SELLERS } from "./seed-more-e";
import photosE from "./seed-photos-more-e.json";
import { MORE_B_CATEGORIES, MORE_B_ITEMS, MORE_B_SELLERS } from "./seed-more-b";
import photosB from "./seed-photos-more-b.json";
import { MORE_G_CATEGORIES, MORE_G_ITEMS, MORE_G_SELLERS } from "./seed-more-g";
import photosG from "./seed-photos-more-g.json";
import { MORE_F_CATEGORIES, MORE_F_ITEMS, MORE_F_SELLERS } from "./seed-more-f";
import photosF from "./seed-photos-more-f.json";
import { MORE_C_CATEGORIES, MORE_C_ITEMS, MORE_C_SELLERS } from "./seed-more-c";
import photosC from "./seed-photos-more-c.json";
import { MORE_A_CATEGORIES, MORE_A_ITEMS, MORE_A_SELLERS } from "./seed-more-a";
import photosA from "./seed-photos-more-a.json";
import photosH from "./seed-photos-more-h.json";
import { MH_CATEGORIES, MH_ITEMS, MH_SELLERS } from "./synthetic/sellers";

export type MoreSeller = {
  key: string; email: string; name: string; legalName: string; city: string; district: string;
  kind: "MANUFACTURER" | "WHOLESALER"; badge?: boolean; office: string; orders: number; resp: number; onTime: number; mins: number;
  tier?: "GUMUS" | "ALTIN";
  profile: { about: string; foundedYear?: number; employees?: string; capacity?: string; certificates?: string[]; mainProducts?: string[] };
};
export type SeedPhoto = { url: string; artist: string; license: string; page: string };

const GROUPS: { categories: [string, string, string, number][]; sellers: MoreSeller[]; items: ExtraItem[]; photos: Record<string, SeedPhoto> }[] = [
  { categories: [], sellers: [], items: EXTRA_ITEMS, photos: extraPhotos as Record<string, SeedPhoto> },
  { categories: MORE_D_CATEGORIES, sellers: MORE_D_SELLERS, items: MORE_D_ITEMS, photos: photosD as Record<string, SeedPhoto> },
  { categories: MORE_E_CATEGORIES, sellers: MORE_E_SELLERS, items: MORE_E_ITEMS, photos: photosE as Record<string, SeedPhoto> },
  { categories: MORE_B_CATEGORIES, sellers: MORE_B_SELLERS, items: MORE_B_ITEMS, photos: photosB as Record<string, SeedPhoto> },
  { categories: MORE_G_CATEGORIES, sellers: MORE_G_SELLERS, items: MORE_G_ITEMS, photos: photosG as Record<string, SeedPhoto> },
  { categories: MORE_F_CATEGORIES, sellers: MORE_F_SELLERS, items: MORE_F_ITEMS, photos: photosF as Record<string, SeedPhoto> },
  { categories: MORE_C_CATEGORIES, sellers: MORE_C_SELLERS, items: MORE_C_ITEMS, photos: photosC as Record<string, SeedPhoto> },
  { categories: MORE_A_CATEGORIES, sellers: MORE_A_SELLERS, items: MORE_A_ITEMS, photos: photosA as Record<string, SeedPhoto> },
  // Mobilya hırdavatı dikeyi (sentetik sohbet verisiyle eşleştirme demosu)
  { categories: MH_CATEGORIES, sellers: MH_SELLERS.map(({ traits: _t, products: _p, ...s }) => s), items: MH_ITEMS, photos: photosH as Record<string, SeedPhoto> },
];

export const MORE = {
  categories: GROUPS.flatMap((g) => g.categories),
  sellers: GROUPS.flatMap((g) => g.sellers),
  items: GROUPS.flatMap((g) => g.items),
  photos: Object.assign({}, ...GROUPS.map((g) => g.photos)) as Record<string, SeedPhoto>,
};
