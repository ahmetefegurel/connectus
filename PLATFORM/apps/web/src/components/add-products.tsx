"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Icon } from "@/components/icons";

/** Satıcı panelinin ana işi: ürün ekleme. Sol menünün tepesinde her sayfada görünür. */
export function AddProductsCta() {
  const path = usePathname();
  const onAdd = path.startsWith("/satici/urun-ekle") || path.startsWith("/satici/katalog-aktar");
  return (
    <div className="copper add-cta">
      <span className="eyebrow">Mağazanı büyüt</span>
      <Link href="/satici/urun-ekle" className={`add-cta-main${onAdd ? " on" : ""}`}>
        <Icon name="camera" size={18} />
        <span>Ürün ekle</span>
      </Link>
      <Link href="/satici/katalog-aktar" className="add-cta-sub">
        <Icon name="upload" size={15} />
        <span>Katalog aktar</span>
      </Link>
    </div>
  );
}

/** Genel bakışın en üstünde: iki ekleme yolu, büyük ve net */
export function AddProductsHero({ total }: { total?: number }) {
  return (
    <section className="add-hero" aria-label="Ürün ekle">
      <div className="add-hero-head">
        <div>
          <div className="eyebrow">Firmam · Genel bakış</div>
          <h1>
            Vitrinine <span className="serif">ürün ekle</span>
          </h1>
          <p className="muted">
            {total ? `Mağazanda ${total} ürün var. ` : ""}Tek ürünü fotoğraftan, bütün kataloğu tek seferde ekle. AI başlığı, kategoriyi, HS kodunu ve fiyat basamaklarını doldurur, sen onaylarsın.
          </p>
        </div>
      </div>
      <div className="add-hero-grid">
        <Link href="/satici/urun-ekle" className="add-option copper">
          <span className="add-ico"><Icon name="camera" size={26} /></span>
          <span className="eyebrow">Tek ürün · AI</span>
          <strong>Fotoğraftan ürün ekle</strong>
          <span className="add-desc">Bir fotoğraf çek, ilan 30 saniyede hazır.</span>
          <span className="add-go">Başla <Icon name="arrow" size={16} /></span>
        </Link>
        <Link href="/satici/katalog-aktar" className="add-option">
          <span className="add-ico"><Icon name="upload" size={26} /></span>
          <span className="eyebrow">Toplu · AI</span>
          <strong>Kataloğunu aktar</strong>
          <span className="add-desc">Excel listesi, PDF katalog ya da web siten. Yüzlerce ürün tek seferde.</span>
          <span className="add-go">Aktar <Icon name="arrow" size={16} /></span>
        </Link>
      </div>
    </section>
  );
}
