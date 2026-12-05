"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { CatalogImport, type CatalogSource } from "@/components/catalog-import";
import { PageHead } from "@/components/dashboard";
import { Icon, type IconName } from "@/components/icons";
import { ProductStudio } from "@/components/product-studio";

/** Ürün ekleme yolları. Adres: /satici/urun-ekle?yol=<id> */
export type AddWay = "foto" | "katalog" | "excel" | "site";
const WAYS: { id: AddWay; icon: IconName; tag: string; title: string; desc: string }[] = [
  { id: "foto", icon: "camera", tag: "Tek ürün · AI", title: "Fotoğraftan ürün", desc: "Bir fotoğraf çek, AI ilanı 30 saniyede doldurur." },
  { id: "katalog", icon: "upload", tag: "Toplu · AI", title: "PDF / fotoğraf katalog", desc: "Basılı katalog, fiyat listesi, WhatsApp görseli." },
  { id: "excel", icon: "table", tag: "Toplu", title: "Excel / CSV", desc: "Muhasebe ya da stok programından dışa aktarım." },
  { id: "site", icon: "globe", tag: "Toplu · AI", title: "Web sitem", desc: "E-ticaret sitendeki tüm ürünler, fiyat ve görselle." },
];
const TO_SOURCE: Record<Exclude<AddWay, "foto">, CatalogSource> = { katalog: "file", excel: "sheet", site: "url" };
const FROM_SOURCE: Record<CatalogSource, AddWay> = { file: "katalog", sheet: "excel", url: "site" };

export const addHref = (way: AddWay) => `/satici/urun-ekle?yol=${way}`;

/** Sol menünün tepesinde her sayfada: iki ekleme yolu, eşit ağırlıkta */
export function AddProductsCta() {
  const path = usePathname();
  const onAdd = path.startsWith("/satici/urun-ekle");
  return (
    <div className={`copper add-cta${onAdd ? " on" : ""}`}>
      <span className="eyebrow">Ürün ekle</span>
      <Link href={addHref("foto")} className="add-cta-btn">
        <Icon name="camera" size={17} />
        <span>Fotoğraftan ürün</span>
      </Link>
      <Link href={addHref("katalog")} className="add-cta-btn">
        <Icon name="upload" size={17} />
        <span>Katalog aktar</span>
      </Link>
    </div>
  );
}

/** Ürün ekle sayfası: dört yol yan yana; seçilen kartın içeriği hemen altında açılır, tekrar basınca kapanır. */
export function AddProducts() {
  const router = useRouter();
  const params = useSearchParams();
  const raw = params.get("yol");
  const way = WAYS.some((w) => w.id === raw) ? (raw as AddWay) : null;
  const go = (w: AddWay | null) => router.replace(w ? addHref(w) : "/satici/urun-ekle", { scroll: false });

  return (
    <div className="stack-lg">
      <PageHead eyebrow="Firmam · Ürün ekle" title="Mağazana" accent="ürün ekle" />
      <p className="muted" style={{ margin: "-8px 0 0", maxWidth: 720 }}>
        Bir yol seç. Tek ürünü fotoğraftan, bütün kataloğu tek seferde ekleyebilirsin; AI başlığı, kategoriyi ve HS kodunu doldurur, sen onaylarsın.
      </p>

      <div className="way-grid" role="tablist" aria-label="Ürün ekleme yolu">
        {WAYS.map((w) => {
          const on = way === w.id;
          return (
            <button
              key={w.id}
              type="button"
              role="tab"
              aria-selected={on}
              aria-controls="way-panel"
              className={`way${on ? " on" : ""}`}
              onClick={() => go(on ? null : w.id)}
            >
              <span className="way-ico"><Icon name={w.icon} size={22} /></span>
              <span className="eyebrow">{w.tag}</span>
              <strong>{w.title}</strong>
              <span className="way-desc">{w.desc}</span>
              <span className="way-go">
                {on ? "Kapat" : "Aç"} <Icon name="chevron" size={15} />
              </span>
            </button>
          );
        })}
      </div>

      <div id="way-panel" role="tabpanel">
        {way === "foto" && <ProductStudio />}
        {way && way !== "foto" && <CatalogImport source={TO_SOURCE[way]} onSourceChange={(s) => go(FROM_SOURCE[s])} />}
        {!way && (
          <div className="way-empty">
            <Icon name="arrow" size={16} /> Yukarıdan bir yol seç; ayrıntıları burada açılır.
          </div>
        )}
      </div>
    </div>
  );
}
