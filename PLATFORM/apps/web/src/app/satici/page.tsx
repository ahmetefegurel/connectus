"use client";

import { formatTL } from "@tedarikhub/shared";
import Link from "next/link";
import { DashBoard, fmtDate, hoursLabel, Kpi, orgInitials, useLoad, VerificationBadge } from "@/components/dashboard";
import { AddProductsBig } from "@/components/add-products";
import { Icon } from "@/components/icons";
import { fmtRating } from "@/components/reviews";
import { ErrorBox, StatusBadge } from "@/components/ui";
import { useAuth } from "@/lib/store";
import type { BriefOrder, SellerProfile, SellerStats, SellerSummary } from "./types";

function pct(v: number | null) {
  return v == null ? "—" : `%${v.toLocaleString("tr-TR", { maximumFractionDigits: 1 })}`;
}
function minutes(m: number | null) {
  if (m == null) return "—";
  return m < 60 ? `${m} dk` : `${Math.round((m / 60) * 10) / 10} sa`.replace(".", ",");
}

/** Performans ve rozetler: alıcıların mağaza sayfasında gördüğü karne */
function Scorecard({ data, error, holdHours }: { data: SellerProfile | null; error: string | null; holdHours?: number }) {
  if (error) return <div className="card subtle">Satıcı karnesi firma doğrulaması tamamlanınca görünür.</div>;
  if (!data) return null;
  const st = data.stats;
  return (
    <div className="card stack">
      <div className="row-between" style={{ flexWrap: "wrap" }}>
        <h3 style={{ margin: 0 }}>Performans ve rozetler</h3>
        <div className="row" style={{ gap: 6, flexWrap: "wrap" }}>
          <span className="badge badge-ok">Doğrulanmış</span>
          {data.manufacturerBadge && <span className="badge badge-brand">Üretici · Fabrika</span>}
          {st.completedOrderCount >= 25 && <span className="badge badge-info">48 saat hızlı aktarım</span>}
        </div>
      </div>
      <div className="kpi-grid">
        <Kpi icon="check" label="Puan" value={st.ratingAvg != null ? fmtRating(st.ratingAvg) : "—"} hint={`${st.reviewCount} değerlendirme`} />
        <Kpi icon="chat" label="Yanıt oranı" value={pct(st.responseRate)} hint={`Ortalama yanıt ${minutes(st.avgResponseMinutes)}`} />
        <Kpi icon="truck" label="Zamanında sevk" value={pct(st.onTimeRate)} />
        <Kpi icon="package" label="Tamamlanan sipariş" value={<span className="num">{st.completedOrderCount}</span>} hint={holdHours ? `Teslim sonrası onay süresi: ${hoursLabel(holdHours)}` : undefined} />
      </div>
      <p className="subtle">Bu karne mağaza sayfanızda alıcılara gösterilir. Hızlı yanıt ve zamanında sevk aramada üst sıralara çıkarır.</p>
    </div>
  );
}

/** KPI kutularında kuruşsuz tutar: ₺691.416 (kutuya sığar, sağ-sol boşluk dengeli kalır) */
const tl0 = (kurus: number) => new Intl.NumberFormat("tr-TR", { style: "currency", currency: "TRY", maximumFractionDigits: 0 }).format(kurus / 100);

/** Genel bakışın tepesi: firma kimliği büyük, mağaza sayfası tek tıkta, bugün bekleyen işler */
function StoreHero({ s, profile }: { s: SellerStats | null; profile: SellerProfile | null }) {
  const { me } = useAuth();
  if (!me) return null;
  const st = profile?.stats;
  const todo = s
    ? [
        { n: s.actions.invoiceNeeded, label: "fatura bekliyor" },
        { n: s.actions.shipNeeded, label: "kargolanacak" },
        { n: s.actions.disputes, label: "ihtilaflı" },
      ].filter((t) => t.n > 0)
    : [];
  return (
    <section className="org-hero" aria-label="Mağazam">
      <div className="org-hero-main">
        <span className="org-mono lg" aria-hidden>{orgInitials(me.org.legalName)}</span>
        <div className="org-hero-id">
          <div className="eyebrow">Firmam · Genel bakış</div>
          <h1>{me.org.legalName}</h1>
          <div className="row" style={{ gap: 6, flexWrap: "wrap" }}>
            <VerificationBadge status={me.org.verificationStatus} />
            {profile?.manufacturerBadge && <span className="badge badge-brand">Üretici · Fabrika</span>}
            {me.org.city && <span className="badge">{me.org.city}</span>}
          </div>
          <div className="org-facts">
            {s && <span><strong className="num">{s.products.total}</strong> ürün · <span className="num">{s.products.active}</span> aktif</span>}
            {st?.ratingAvg != null && <span>★ <strong className="num">{fmtRating(st.ratingAvg)}</strong> · {st.reviewCount} değerlendirme</span>}
            {st && <span><strong className="num">{st.completedOrderCount}</strong> tamamlanan sipariş</span>}
          </div>
        </div>
        <div className="org-hero-actions">
          <Link href={`/magaza/${me.org.id}`} className="btn btn-primary">
            <Icon name="store" size={17} /> Mağaza sayfamı aç <Icon name="arrow" size={15} />
          </Link>
          <Link href="/satici/ayarlar" className="btn">
            <Icon name="sliders" size={16} /> Mağaza ayarları
          </Link>
        </div>
      </div>
      {s && (
        <div className="org-today">
          <span className="eyebrow">Bugün</span>
          {todo.length === 0 ? (
            <span className="subtle">Bekleyen işin yok. Yeni siparişler burada görünür.</span>
          ) : (
            todo.map((t) => (
              <Link key={t.label} href="/satici/siparisler" className="today-chip">
                <span className="dash-count">{t.n}</span> {t.label} <Icon name="chevron" size={13} />
              </Link>
            ))
          )}
        </div>
      )}
    </section>
  );
}

function trendPct(cur: number, prev: number) {
  return prev ? Math.round(((cur - prev) / prev) * 100) : null;
}

function ActionGroup({ title, hint, rows, cta }: { title: string; hint: string; rows: BriefOrder[]; cta: string }) {
  if (rows.length === 0) return null;
  return (
    <div className="stack" style={{ gap: 8 }}>
      <div className="row-between">
        <strong>{title} <span className="dash-count">{rows.length}</span></strong>
        <span className="subtle">{hint}</span>
      </div>
      <ul className="list-plain">
        {rows.map((o) => (
          <li key={o.orderId}>
            <div>
              <span style={{ fontWeight: 600 }}>{o.orderNo}</span>
              <div className="subtle num">{fmtDate(o.createdAt)} · {formatTL(o.gross)}</div>
            </div>
            <div className="row">
              <StatusBadge status={o.status} />
              <Link className="btn btn-sm" href={`/satici/siparisler/${o.orderId}`}>{cta}</Link>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

export default function SellerOverview() {
  const { me } = useAuth();
  const stats = useLoad<SellerStats>("/dashboard/seller/stats");
  const fin = useLoad<SellerSummary>("/finance/seller/summary");
  const profile = useLoad<SellerProfile>(me ? `/sellers/${me.org.id}/profile` : null);
  const s = stats.data;
  const f = fin.data;
  const totalActions = s ? s.actions.invoiceNeeded + s.actions.shipNeeded + s.actions.disputes : 0;

  return (
    <div className="stack-lg">
      <StoreHero s={s} profile={profile.data} />
      <AddProductsBig total={s?.products.total} />
      <ErrorBox error={stats.error ?? fin.error} />

      <DashBoard meta="Son 30 gün · satış, para ve vitrin">
        <div className="kpi-grid">
          <Kpi icon="wallet" label="Ciro" value={s ? tl0(s.last30Days.gross) : "…"} trend={s ? trendPct(s.last30Days.gross, s.previous30Days.gross) : null} hint={s ? (s.previous30Days.gross ? "önceki 30 güne göre" : "Önceki dönemde satış yok") : undefined} />
          <Kpi icon="box" label="Sipariş" value={s ? <span className="num">{s.last30Days.orders}</span> : "…"} hint={s ? `Ortalama sepet ${formatTL(s.last30Days.avgOrderValue)}` : undefined} />
          <Kpi icon="shield" label="Teslim onayı bekleyen" value={f ? tl0(f.pendingInEscrow) : "…"} hint={f ? `${f.pendingOrderCount} sipariş, onayla aktarılır` : undefined} accent />
          <Kpi icon="store" label="Aktif ürün" value={s ? <span className="num">{s.products.active}</span> : "…"} hint={s ? `${s.products.total} üründen` : undefined} />
        </div>
      </DashBoard>

      {s && s.products.stalePrices > 0 && (
        <div className="alert alert-warn row-between" style={{ flexWrap: "wrap" }}>
          <span>{s.products.stalePrices} ürünün fiyat ve stoğu 30 günden uzun süredir teyit edilmedi; bu ürünler aramada geriye düşer.</span>
          <Link className="btn btn-sm" href="/satici/urunler">Ürünlere git</Link>
        </div>
      )}

      {me && <Scorecard data={profile.data} error={profile.error} holdHours={f?.holdPolicy.holdHours} />}

      <div className="grid-2" style={{ alignItems: "start" }}>
        <div className="card stack">
          <h3 style={{ margin: 0 }}>Yapılacaklar</h3>
          {s && totalActions === 0 && <p className="subtle">Bekleyen işlem yok. Yeni siparişler burada görünür.</p>}
          {s && (
            <>
              <ActionGroup title="Fatura bekleyen" hint="Fatura olmadan kargo ve hakediş yapılamaz" rows={s.actions.orders.invoiceNeeded} cta="Fatura gir" />
              <ActionGroup title="Kargolanacak" hint="Ödemesi alındı" rows={s.actions.orders.shipNeeded} cta="Kargoya ver" />
              <ActionGroup title="İhtilaflı" hint="Platform inceliyor" rows={s.actions.orders.disputes} cta="Detayı gör" />
            </>
          )}
        </div>

        <div className="stack">
          <div className="card stack">
            <div className="row-between">
              <h3 style={{ margin: 0 }}>Düşük stok</h3>
              <span className="subtle">3 paket ve altı</span>
            </div>
            {s && s.lowStock.length === 0 && <p className="subtle">Stoğu azalan varyant yok.</p>}
            <ul className="list-plain">
              {s?.lowStock.slice(0, 6).map((v) => (
                <li key={v.variantId}>
                  <div>
                    <div style={{ fontWeight: 600 }}>{v.title}</div>
                    <div className="subtle">{v.color}</div>
                  </div>
                  <span className={`badge ${v.stockPacks === 0 ? "badge-danger" : "badge-warn"} num`}>
                    {v.stockPacks === 0 ? "Tükendi" : `${v.stockPacks} paket`}
                  </span>
                </li>
              ))}
            </ul>
            {s && s.lowStock.length > 0 && <Link className="btn btn-sm" href="/satici/urunler">Stokları güncelle</Link>}
          </div>
          {f && (
            <div className="card stack">
              <div className="row-between">
                <h3 style={{ margin: 0 }}>Sıradaki aktarımlar</h3>
                <Link className="btn btn-ghost btn-sm" href="/satici/finans">Bakiye</Link>
              </div>
              {f.nextReleaseEstimates.length === 0 && <p className="subtle">Teslim edilip onay bekleyen sipariş yok.</p>}
              <ul className="list-plain">
                {f.nextReleaseEstimates.slice(0, 4).map((e) => (
                  <li key={e.orderId}>
                    <div>
                      <span style={{ fontWeight: 600 }}>{e.orderNo}</span>
                      <div className="subtle">En geç {fmtDate(e.eta, true)}</div>
                    </div>
                    <span className="num" style={{ fontWeight: 600 }}>≈ {formatTL(e.estimatedPayout)}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
