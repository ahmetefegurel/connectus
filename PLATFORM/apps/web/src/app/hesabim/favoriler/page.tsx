"use client";

import { formatTL } from "@tedarikhub/shared";
import Link from "next/link";
import { useEffect, useState } from "react";
import { PageHead } from "@/components/dashboard";
import { packLabel, SellerBadges, Thumb } from "@/components/ui";
import { api, ApiError } from "@/lib/api";
import { readFavs, writeFavs } from "@/lib/favorites";

interface Product {
  id: string;
  title: string;
  images: string[];
  packType: string;
  piecesPerPack: number;
  assortment: Record<string, number> | null;
  unit?: string | null;
  packName?: string | null;
  moqPacks: number;
  tiers: { minPacks: number; unitPrice: number }[];
  seller: { legalName: string; city: string; manufacturerBadge: boolean; sellerKind: string | null };
}

type Entry = { id: string; product: Product | null; gone: boolean };

export default function BuyerFavorites() {
  const [items, setItems] = useState<Entry[] | null>(null);

  useEffect(() => {
    const ids = readFavs();
    Promise.all(
      ids.map(async (id): Promise<Entry> => {
        try {
          return { id, product: await api<Product>(`/products/${id}`), gone: false };
        } catch (e) {
          return { id, product: null, gone: e instanceof ApiError && e.status === 404 };
        }
      }),
    ).then(setItems);
  }, []);

  const remove = (id: string) => {
    writeFavs(readFavs().filter((x) => x !== id));
    setItems((cur) => cur?.filter((x) => x.id !== id) ?? null);
  };

  return (
    <div className="stack">
      <PageHead eyebrow="Hesabım · Alışveriş" title="Favori" accent="ürünler" />
      <p className="subtle">Favoriler bu tarayıcıda saklanır; başka cihazda görünmez.</p>
      {!items && <div className="empty">Yükleniyor…</div>}
      {items && items.length === 0 && (
        <div className="card empty stack">
          <p>Favori listeniz boş. Katalogda beğendiğiniz ürünleri burada toplayıp tekrar siparişi hızlandırabilirsiniz.</p>
          <div><Link className="btn btn-primary" href="/">Kataloğa git</Link></div>
        </div>
      )}
      {items && items.length > 0 && (
        <div className="product-grid">
          {items.map(({ id, product: p, gone }) =>
            p ? (
              <div key={id} className="product-card">
                <Link href={`/urun/${p.id}`}>
                  <Thumb title={p.title} image={p.images[0]} />
                </Link>
                <Link href={`/urun/${p.id}`} className="title">{p.title}</Link>
                <SellerBadges seller={p.seller} />
                <div className="meta">
                  <span className="subtle">{packLabel(p)} · MOQ {p.moqPacks}</span>
                  {p.tiers.length > 0 && (
                    <span className="num" style={{ fontWeight: 700 }}>{formatTL(Math.min(...p.tiers.map((t) => t.unitPrice)))}’den</span>
                  )}
                </div>
                <button className="btn btn-sm btn-ghost" onClick={() => remove(id)}>Favorilerden çıkar</button>
              </div>
            ) : (
              <div key={id} className="card stack">
                <p className="subtle">{gone ? "Bu ürün artık satışta değil." : "Ürün bilgisi yüklenemedi."}</p>
                <button className="btn btn-sm" onClick={() => remove(id)}>Listeden kaldır</button>
              </div>
            ),
          )}
        </div>
      )}
    </div>
  );
}
