"use client";

import { formatTL } from "@tedarikhub/shared";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { fmtDate, Kpi, Stars } from "@/components/dashboard";
import "../../dashboard.css";
import { fmtRating, RATING_LABELS, ReviewCard, type Review } from "@/components/reviews";
import { ErrorBox, packLabel, SellerBadges, Thumb } from "@/components/ui";
import { TrustBadge, TrustCard, type TrustView } from "@/components/connectus";
import { BadgeStrip, computeBadges } from "@/components/badges";
import { api, errMsg } from "@/lib/api";
import { useAuth } from "@/lib/store";

interface StoreProfile {
  id: string;
  legalName: string;
  city: string;
  district: string | null;
  sellerKind: string | null;
  manufacturerBadge: boolean;
  membershipTier?: string;
  verificationMethod: string | null;
  verifiedAt: string | null;
  profile: { about?: string; foundedYear?: number; employees?: string; capacity?: string; certificates?: string[]; mainProducts?: string[] };
  stats: {
    reviewCount: number;
    ratingAvg: number | null;
    ratingQuality: number | null;
    ratingService: number | null;
    ratingDelivery: number | null;
    completedOrderCount: number;
    productCount: number;
    memberSince: string;
    responseRate: number | null;
    onTimeRate: number | null;
    avgResponseMinutes: number | null;
  };
}

interface Item {
  id: string;
  title: string;
  images: string[];
  unit: string;
  packType: string;
  packName: string | null;
  piecesPerPack: number;
  assortment: Record<string, number> | null;
  moqPacks: number;
  vatIncluded: boolean;
  minUnitPrice: number;
  category: { name: string; sector: string };
}

const responseLabel = (m: number | null) => (m == null ? "—" : m < 60 ? `${m} dk` : `${Math.round(m / 60)} sa`);

export default function StorePage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const { me } = useAuth();
  const [s, setS] = useState<StoreProfile | null>(null);
  const [items, setItems] = useState<Item[]>([]);
  const [reviews, setReviews] = useState<Review[]>([]);
  const [tab, setTab] = useState<"urunler" | "degerlendirmeler" | "firma">("urunler");
  const [error, setError] = useState<string | null>(null);
  const [trust, setTrust] = useState<TrustView | null>(null);

  useEffect(() => {
    api<TrustView>(`/orgs/${id}/trust`).then(setTrust).catch(() => setTrust(null));
    Promise.all([
      api<StoreProfile>(`/sellers/${id}/profile`),
      api<{ items: Item[] }>(`/products?sellerId=${id}&pageSize=60`),
      api<Review[]>(`/sellers/${id}/reviews`),
    ])
      .then(([p, l, r]) => {
        setS(p);
        setItems(l.items);
        setReviews(r);
      })
      .catch((e) => setError(errMsg(e)));
  }, [id]);

  if (error) return <ErrorBox error={error} />;
  if (!s) return <div className="empty">Yükleniyor…</div>;
  const st = s.stats;
  const years = new Date().getFullYear() - (s.profile.foundedYear ?? new Date(st.memberSince).getFullYear());

  const startChat = async () => {
    if (!me) return router.push("/giris");
    try {
      const conv = await api("/conversations", { body: { sellerOrgId: s.id } });
      router.push(`/mesajlar/${conv.id}`);
    } catch (e) {
      setError(errMsg(e));
    }
  };

  return (
    <div className="stack">
      <div className="copper store-hero">
        <div className="stack" style={{ gap: 8 }}>
          <span className="eyebrow" style={{ color: "rgba(255,255,255,.75)" }}>
            {s.manufacturerBadge ? "Üretici mağazası" : s.sellerKind === "MANUFACTURER" ? "Üretici" : "Toptancı"} · {s.district ? `${s.district}, ` : ""}
            {s.city}
          </span>
          <h1 style={{ margin: 0, color: "#fff" }}>{s.legalName}</h1>
          <div className="row" style={{ gap: 10, flexWrap: "wrap" }}>
            <SellerBadges seller={s} />
            {s.profile.foundedYear && <span className="badge">{years} yıllık firma</span>}
            {trust && <TrustBadge score={trust.score} docs={trust.verifiedDocs} />}
            {st.ratingAvg != null && (
              <span className="badge badge-brand">
                ★ {fmtRating(st.ratingAvg)} · {st.reviewCount} değerlendirme
              </span>
            )}
          </div>
        </div>
        <button className="btn" onClick={startChat}>
          Satıcıyla görüş
        </button>
      </div>

      <BadgeStrip badges={computeBadges(s, trust)} />

      <div className="kpi-grid">
        <Kpi accent label="Mağaza puanı" value={st.ratingAvg != null ? fmtRating(st.ratingAvg) : "Yeni"} hint={st.ratingAvg != null ? <Stars value={st.ratingAvg} /> : "Henüz değerlendirme yok"} />
        <Kpi label="Yanıt oranı" value={st.responseRate != null ? `%${st.responseRate}` : "—"} hint={`ort. ${responseLabel(st.avgResponseMinutes)} içinde`} />
        <Kpi label="Zamanında sevk" value={st.onTimeRate != null ? `%${st.onTimeRate}` : "—"} hint="söz verilen sürede kargoya" />
        <Kpi label="Tamamlanan sipariş" value={st.completedOrderCount} hint={`${st.productCount} aktif ürün`} />
      </div>

      <div className="chips">
        {(
          [
            ["urunler", `Ürünler (${items.length})`],
            ["degerlendirmeler", `Değerlendirmeler (${reviews.length})`],
            ["firma", "Firma profili"],
          ] as const
        ).map(([k, label]) => (
          <button key={k} className={`chip ${tab === k ? "active" : ""}`} onClick={() => setTab(k)}>
            {label}
          </button>
        ))}
      </div>

      {tab === "urunler" && (
        <div className="product-grid">
          {items.length === 0 && <div className="empty">Bu mağazada aktif ürün yok.</div>}
          {items.map((p) => (
            <Link key={p.id} href={`/urun/${p.id}`} className="product-card">
              <Thumb title={p.title} image={p.images[0]} kicker={p.category.sector} />
              <div className="title">{p.title}</div>
              <div className="meta">
                <span>
                  <span className="price num" style={{ fontSize: 19 }}>{formatTL(p.minUnitPrice)}</span>
                  <span className="subtle"> /{p.unit} {p.vatIncluded ? "KDV dahil" : "+KDV"}</span>
                </span>
              </div>
              <div className="subtle mono" style={{ fontSize: 11.5 }}>
                {packLabel(p)} · min {p.moqPacks}
              </div>
            </Link>
          ))}
        </div>
      )}

      {tab === "degerlendirmeler" && (
        <div className="layout-detail" style={{ alignItems: "start" }}>
          <div className="stack">
            {reviews.length === 0 && <div className="empty">Henüz değerlendirme yok.</div>}
            {reviews.map((r) => (
              <ReviewCard key={r.id} r={r} who={r.buyer ? `${r.buyer.legalName} · ${r.buyer.city}` : "Alıcı"} />
            ))}
          </div>
          <div className="card stack">
            <h3 style={{ margin: 0 }}>Puan dağılımı</h3>
            {(Object.keys(RATING_LABELS) as (keyof typeof RATING_LABELS)[]).map((k) => {
              const v = st[k];
              return (
                <div key={k}>
                  <div className="row-between subtle">
                    <span>{RATING_LABELS[k]}</span>
                    <strong className="num" style={{ color: "var(--ink)" }}>{v != null ? fmtRating(v) : "—"}</strong>
                  </div>
                  <div className="bar-track" style={{ marginTop: 6 }}>
                    <div className="bar-fill" style={{ width: `${((v ?? 0) / 5) * 100}%` }} />
                  </div>
                </div>
              );
            })}
            <p className="subtle" style={{ margin: 0 }}>
              Yalnızca platformda ödemesi tamamlanmış siparişler değerlendirilebilir.
            </p>
          </div>
        </div>
      )}

      {tab === "firma" && (
        <div className="grid-2">
          <div className="card stack">
            <h3 style={{ margin: 0 }}>Hakkımızda</h3>
            <p className="muted" style={{ margin: 0 }}>{s.profile.about ?? "Firma henüz tanıtım yazısı eklemedi."}</p>
            {!!s.profile.mainProducts?.length && (
              <div className="row" style={{ gap: 6, flexWrap: "wrap" }}>
                {s.profile.mainProducts.map((m) => (
                  <span key={m} className="badge">{m}</span>
                ))}
              </div>
            )}
          </div>
          <div className="card">
            <h3>Firma bilgileri</h3>
            <table>
              <tbody>
                {s.profile.foundedYear && (
                  <tr><td className="muted">Kuruluş</td><td>{s.profile.foundedYear}</td></tr>
                )}
                {s.profile.employees && (
                  <tr><td className="muted">Çalışan sayısı</td><td>{s.profile.employees}</td></tr>
                )}
                {s.profile.capacity && (
                  <tr><td className="muted">Kapasite</td><td>{s.profile.capacity}</td></tr>
                )}
                <tr>
                  <td className="muted">Doğrulama</td>
                  <td>
                    {s.verificationMethod === "FIELD_VISIT" ? "Saha ziyaretiyle doğrulandı" : "Belge ve görüntülü görüşmeyle doğrulandı"}
                    {s.verifiedAt && <span className="subtle"> · {fmtDate(s.verifiedAt)}</span>}
                  </td>
                </tr>
                <tr><td className="muted">Platform üyeliği</td><td>{fmtDate(st.memberSince)}</td></tr>
                {!!s.profile.certificates?.length && (
                  <tr><td className="muted">Belgeler</td><td>{s.profile.certificates.join(", ")}</td></tr>
                )}
              </tbody>
            </table>
          </div>
          {trust && (
            <TrustCard trust={trust} title="Güven skoru (AI belge kontrolü)">
              <p className="subtle" style={{ margin: 0 }}>
                Kimlik doğrulama, yüklenen belgelerin AI ile okunup profille tutarlılık kontrolü, belge geçerliliği ve profil doluluğundan hesaplanır.
              </p>
            </TrustCard>
          )}
        </div>
      )}
    </div>
  );
}
