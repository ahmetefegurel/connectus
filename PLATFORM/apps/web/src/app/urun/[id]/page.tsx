"use client";

import { formatTL, packNoun, priceLine, tierFor } from "@tedarikhub/shared";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { Stars } from "@/components/dashboard";
import { fmtRating, ReviewCard, type Review } from "@/components/reviews";
import { Icon } from "@/components/icons";
import { Tape } from "@/components/tape";
import { ErrorBox, packLabel, SellerBadges, Thumb } from "@/components/ui";
import { api, errMsg } from "@/lib/api";
import { isFav, toggleFav } from "@/lib/favorites";
import { useAuth, useCart } from "@/lib/store";

interface Product {
  id: string;
  title: string;
  description: string | null;
  packType: "SERI" | "KOLI";
  piecesPerPack: number;
  unit: string;
  packName: string | null;
  assortment: Record<string, number> | null;
  moqPacks: number;
  vatRate: number;
  vatIncluded: boolean;
  attributes: Record<string, string>;
  images: string[];
  sampleAvailable: boolean;
  samplePrice: number | null;
  dropshipAvailable: boolean;
  leadTimeDays: number;
  category: { name: string; slug: string; sector: string } | null;
  variants: { id: string; color: string; stockPacks: number }[];
  tiers: { minPacks: number; unitPrice: number }[];
  seller: {
    id: string;
    legalName: string;
    city: string;
    district: string | null;
    sellerKind: string | null;
    manufacturerBadge: boolean;
    membershipTier?: string;
    verificationMethod: string | null;
    completedOrderCount: number;
    memberSince: string;
  };
}

export default function ProductPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const { me } = useAuth();
  const cart = useCart();
  const [p, setP] = useState<Product | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [qty, setQty] = useState<Record<string, number>>({});
  const [added, setAdded] = useState(false);
  const [fav, setFav] = useState(false);
  useEffect(() => setFav(isFav(id)), [id]);
  const [rev, setRev] = useState<{ items: Review[]; seller: { reviewCount: number; ratingAvg: number | null } | null } | null>(null);

  useEffect(() => {
    api<Product>(`/products/${id}`)
      .then((d) => {
        setP(d);
        // sepetteki miktarları önceden doldur
        const pre: Record<string, number> = {};
        for (const v of d.variants) {
          const inCart = cart.lines.find((l) => l.variantId === v.id);
          if (inCart) pre[v.id] = inCart.packs;
        }
        setQty(pre);
      })
      .catch((e) => setError(errMsg(e)));
    api(`/products/${id}/reviews`).then(setRev).catch(() => setRev(null));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  const unit = p ? packNoun(p) : "paket";
  const u = p?.unit ?? "adet";
  const optLabel = !p?.category || p.category.sector === "Mobilya" ? "renk" : "seçenek";

  const calc = useMemo(() => {
    if (!p) return null;
    const lines = p.variants
      .filter((v) => (qty[v.id] ?? 0) > 0)
      .map((v) => {
        const packs = qty[v.id]!;
        try {
          return { v, packs, price: priceLine({ ...p, tiers: p.tiers }, packs), error: null as string | null };
        } catch (e) {
          return { v, packs, price: null, error: errMsg(e) };
        }
      });
    const gross = lines.reduce((s, l) => s + (l.price?.gross ?? 0), 0);
    const pieces = lines.reduce((s, l) => s + (l.price?.pieces ?? 0), 0);
    return { lines, gross, pieces, valid: lines.length > 0 && lines.every((l) => !l.error && l.packs <= l.v.stockPacks) };
  }, [p, qty]);

  if (error) return <ErrorBox error={error} />;
  if (!p || !calc) return <div className="empty">Yükleniyor…</div>;

  // Seçili miktarın kademesi ve bir sonraki kademeye kalan paket (gerçek kademe tablosundan)
  const maxPacks = Math.max(0, ...Object.values(qty));
  const sortedTiers = [...p.tiers].sort((a, b) => a.minPacks - b.minPacks);
  const activeTier = maxPacks >= p.moqPacks ? tierFor(p.tiers, maxPacks) : null;
  const nt = activeTier ? sortedTiers.find((t) => t.minPacks > maxPacks && t.unitPrice < activeTier.unitPrice) : undefined;
  const nextTier = nt ? { packsMore: nt.minPacks - maxPacks, unitPrice: nt.unitPrice } : null;

  const single = p.variants.length === 1 && p.variants[0]!.stockPacks >= p.moqPacks ? p.variants[0]! : null;

  const addToCart = () => {
    for (const v of p.variants) {
      const packs = qty[v.id] ?? 0;
      cart.setPacks(
        {
          variantId: v.id,
          packs,
          productId: p.id,
          title: p.title,
          color: v.color,
          sellerId: p.seller.id,
          sellerName: p.seller.legalName,
          packLabel: packLabel(p),
          moqPacks: p.moqPacks,
        },
        packs,
      );
    }
    setAdded(true);
  };

  const startChat = async () => {
    if (!me) return router.push("/giris");
    try {
      const conv = await api("/conversations", { body: { sellerOrgId: p.seller.id, productId: p.id } });
      router.push(`/mesajlar/${conv.id}`);
    } catch (e) {
      setError(errMsg(e));
    }
  };

  return (
    <div className="layout-detail pd has-buy-bar">
      <div className="stack">
        <Thumb title={p.title} image={p.images[0]} large />
        <div className="card">
          <h3>Ürün bilgileri</h3>
          {p.description && <p className="muted">{p.description}</p>}
          <table>
            <tbody>
              {p.category && (
                <tr>
                  <td className="muted">Kategori</td>
                  <td>
                    {p.category.sector} · {p.category.name}
                  </td>
                </tr>
              )}
              <tr>
                <td className="muted">Satış birimi</td>
                <td>{packLabel(p)}</td>
              </tr>
              {Object.entries(p.attributes).map(([k, v]) => (
                <tr key={k}>
                  <td className="muted">{k}</td>
                  <td>{v}</td>
                </tr>
              ))}
              <tr>
                <td className="muted">KDV</td>
                <td>
                  %{p.vatRate / 100} {p.vatIncluded ? "(fiyatlara dahil)" : "(fiyatlara eklenir)"}
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>

      <div className="stack">
        <div className="pd-head">
          <div className="row-between" style={{ alignItems: "flex-start", gap: 12 }}>
            <h1 style={{ margin: 0 }}>{p.title}</h1>
            <button className={`btn btn-sm ${fav ? "btn-primary" : "btn-ghost"}`} onClick={() => setFav(toggleFav(p.id))} aria-pressed={fav}>
              {fav ? "♥ Favorilerde" : "♡ Favorilere ekle"}
            </button>
          </div>
          <div className="row" style={{ gap: 10, flexWrap: "wrap", marginTop: 6 }}>
            <SellerBadges seller={p.seller} />
            {rev?.seller?.ratingAvg != null && (
              <a href="#degerlendirmeler" className="subtle row" style={{ gap: 6 }}>
                <Stars value={rev.seller.ratingAvg} /> <strong className="num" style={{ color: "var(--ink)" }}>{fmtRating(rev.seller.ratingAvg)}</strong>
                ({rev.seller.reviewCount} mağaza değerlendirmesi)
              </a>
            )}
          </div>
          <div className="trust-badges" style={{ marginTop: 10 }}>
            <span className="badge badge-info">{p.leadTimeDays} iş gününde kargoda</span>
            {p.sampleAvailable && (
              <span className="badge badge-brand">Numune: {p.samplePrice ? formatTL(p.samplePrice) : "ücretsiz"}</span>
            )}
            {p.dropshipAvailable && <span className="badge">Tek {u} / dropshipping uygun</span>}
            <span className="badge badge-ok">Teslim onaylı ödeme</span>
          </div>
        </div>

        <div className="pd-tape">
          <div className="pd-price">
            <strong className="num">{formatTL((activeTier ?? sortedTiers[0]!).unitPrice)}</strong>
            <span>
              {u} fiyatı {p.vatIncluded ? "KDV dahil" : "+ KDV"}
              <small className="num">
                {activeTier ? `${maxPacks} ${unit} seçili` : `${sortedTiers[0]!.minPacks} ${unit} alırsan`}
                {!activeTier && sortedTiers.length > 1 ? `, ${sortedTiers[sortedTiers.length - 1]!.minPacks} ${unit} alırsan ${formatTL(sortedTiers[sortedTiers.length - 1]!.unitPrice)}` : ""}
              </small>
            </span>
          </div>
          {/* Tek seçenekli üründe metre miktarı da seçer; çok seçenekte yalnızca gösterir */}
          <Tape tiers={p.tiers} value={maxPacks} pack={unit} label={`${unit} sayısı`} onChange={single ? (n) => setQty({ [single.id]: Math.min(single.stockPacks, n) }) : undefined} />
          {single && <p className="pd-hint">Metrenin ucunu çekerek miktarı seçebilirsin.</p>}
          <table className="sr-only">
            <caption>Toptan fiyat kademeleri</caption>
            <thead>
              <tr>
                <th>Miktar ({unit} / {optLabel})</th>
                <th className="r">{u.charAt(0).toUpperCase() + u.slice(1)} fiyatı</th>
              </tr>
            </thead>
            <tbody>
              {p.tiers.map((t, i) => {
                const next = p.tiers[i + 1];
                const maxPacks = Math.max(0, ...Object.values(qty));
                const active = maxPacks > 0 && tierFor(p.tiers, maxPacks).minPacks === t.minPacks;
                return (
                  <tr key={t.minPacks} className={active ? "tier-active" : ""}>
                    <td>
                      {t.minPacks}
                      {next ? `–${next.minPacks - 1}` : "+"} {unit}
                    </td>
                    <td className="r num">{formatTL(t.unitPrice)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        <div className="card pd-buy">
          <h3>{optLabel === "renk" ? "Renk" : "Seçenek"} ve miktar seçin</h3>
          <p className="subtle">
            Her {optLabel} için en az {p.moqPacks} {unit}. 1 {unit} = {p.piecesPerPack} {u}.
          </p>
          <table>
            <tbody>
              {p.variants.map((v) => {
                const n = qty[v.id] ?? 0;
                const line = calc.lines.find((l) => l.v.id === v.id);
                const set = (val: number) => setQty({ ...qty, [v.id]: Math.max(0, Math.min(v.stockPacks, val)) });
                return (
                  <tr key={v.id}>
                    <td>
                      <strong>{v.color}</strong>
                      <div className="subtle">{v.stockPacks > 0 ? `Stok: ${v.stockPacks} ${unit}` : "Stokta yok"}</div>
                    </td>
                    <td className="r">
                      <div className="stepper">
                        <button onClick={() => set(n === p.moqPacks ? 0 : n - 1)} disabled={n === 0}>
                          −
                        </button>
                        <input
                          inputMode="numeric"
                          value={n}
                          onChange={(e) => set(Number(e.target.value.replace(/\D/g, "")) || 0)}
                        />
                        <button onClick={() => set(n === 0 ? p.moqPacks : n + 1)} disabled={v.stockPacks === 0}>
                          +
                        </button>
                      </div>
                      {line?.error && <div className="subtle" style={{ color: "var(--danger)" }}>{line.error}</div>}
                    </td>
                    <td className="r num" style={{ width: 120 }}>
                      {line?.price ? formatTL(line.price.gross) : "—"}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <hr className="divider" />
          <div className="stack" style={{ gap: 12 }} id="satin-al">
            <div className="buy-total">
              <div>
                <div className="subtle">{calc.pieces > 0 ? `${calc.pieces} ${u} · KDV dahil toplam` : `En az ${p.moqPacks} ${unit} seçin`}</div>
                <div className="price num">{formatTL(calc.gross)}</div>
              </div>
              {activeTier && <span className="subtle num">{formatTL(activeTier.unitPrice)} / {u}{p.vatIncluded ? "" : " + KDV"}</span>}
            </div>
            {nextTier && (
              <div className="tier-nudge num">
                {nextTier.packsMore} {unit} daha eklerseniz {u} fiyatı {formatTL(nextTier.unitPrice)}{p.vatIncluded ? "" : " + KDV"} olur
              </div>
            )}
            <button className="btn btn-accent btn-lg btn-block" disabled={!calc.valid} onClick={addToCart}>
              Sepete ekle
            </button>
            {added && (
              <div className="alert alert-ok">
                Sepete eklendi. <Link href="/sepet"><strong>Sepete git</strong></Link>
              </div>
            )}
            <div className="buy-secondary">
              <Link
                className="btn btn-outline"
                href={`/hesabim/teklifler?baslik=${encodeURIComponent(p.title)}${p.category ? `&kategori=${p.category.slug}` : ""}`}
              >
                Teklif iste
              </Link>
              <button className="btn btn-outline" onClick={startChat}>
                <Icon name="chat" size={16} /> Satıcıya sor
              </button>
            </div>
            <ul className="trust-lines">
              <li>
                <Icon name="shield" size={15} /> Ödeme korumalı: ürünü teslim alıp onaylayana kadar satıcıya aktarılmaz
              </li>
              <li>
                <Icon name="check" size={15} /> Satıcı e-Fatura keser · ayıplı üründe videolu itiraz
              </li>
            </ul>
          </div>
        </div>

        <div className="card">
          <div className="row-between">
            <div>
              <Link href={`/magaza/${p.seller.id}`} className="store-link">{p.seller.legalName}</Link>
              <div className="subtle">
                {p.seller.district ? `${p.seller.district}, ` : ""}
                {p.seller.city} · {p.seller.completedOrderCount} tamamlanan sipariş
              </div>
              <div className="subtle">
                {p.seller.verificationMethod === "FIELD_VISIT"
                  ? "Saha ekibimiz dükkanı yerinde doğruladı"
                  : "Belge ve görüntülü görüşme ile doğrulandı"}
              </div>
            </div>
            <div className="row" style={{ gap: 8 }}>
              <Link className="btn" href={`/magaza/${p.seller.id}`}>Mağazayı gör</Link>
            </div>
          </div>
        </div>

        <div className="stack" id="degerlendirmeler">
          <div className="row-between">
            <h3 style={{ margin: 0 }}>Bu ürünün değerlendirmeleri</h3>
            <Link className="subtle" href={`/magaza/${p.seller.id}`}>Tüm mağaza yorumları</Link>
          </div>
          {rev && rev.items.length === 0 && <div className="subtle">Bu ürün için henüz değerlendirme yok. Değerlendirmeler yalnızca tamamlanmış siparişlerden gelir.</div>}
          {rev?.items.slice(0, 3).map((r) => (
            <ReviewCard key={r.id} r={r} who={r.buyer ? `${r.buyer.legalName} · ${r.buyer.city}` : "Alıcı"} />
          ))}
        </div>

        <div className="alert alert-info">
          <strong>Teslim onaylı ödeme:</strong> Ödemeniz lisanslı ödeme kuruluşunda bekletilir ve ürünleri teslim alıp onaylayana kadar
          satıcıya aktarılmaz. Eksik, yanlış veya ayıplı üründe açılış videosuyla itiraz edebilirsiniz.
        </div>
      </div>
      {/* Mobil: altta sabit satın alma çubuğu */}
      <div className="buy-bar">
        <div>
          <div className="subtle">{activeTier ? `${calc.pieces} ${u} · KDV dahil` : `${formatTL(sortedTiers[sortedTiers.length - 1]!.unitPrice)}'den başlayan ${u} fiyatı`}</div>
          <div className="price num">{activeTier ? formatTL(calc.gross) : `En az ${p.moqPacks} ${unit}`}</div>
        </div>
        <button
          className="btn btn-accent btn-lg"
          onClick={() => (calc.valid ? addToCart() : document.getElementById("satin-al")?.scrollIntoView({ behavior: "smooth", block: "center" }))}
        >
          {added && calc.valid ? "Eklendi ✓" : calc.valid ? "Sepete ekle" : "Miktar seç"}
        </button>
      </div>
    </div>
  );
}
