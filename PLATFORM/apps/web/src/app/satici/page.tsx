"use client";

import { formatTL } from "@tedarikhub/shared";
import Link from "next/link";
import { AddProductsHero } from "@/components/add-products";
import { DashBoard, fmtDate, hoursLabel, Kpi, useLoad } from "@/components/dashboard";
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
function Scorecard({ orgId, holdHours }: { orgId: string; holdHours?: number }) {
  const { data, error } = useLoad<SellerProfile>(`/sellers/${orgId}/profile`);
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
  const s = stats.data;
  const f = fin.data;
  const totalActions = s ? s.actions.invoiceNeeded + s.actions.shipNeeded + s.actions.disputes : 0;

  return (
    <div className="stack-lg">
      <AddProductsHero total={s?.products.total} />
      <ErrorBox error={stats.error ?? fin.error} />

      <DashBoard meta="Son 30 gün · satış, para ve vitrin">
        <div className="kpi-grid">
          <Kpi icon="wallet" label="Ciro" value={s ? formatTL(s.last30Days.gross) : "…"} trend={s ? trendPct(s.last30Days.gross, s.previous30Days.gross) : null} hint={s ? (s.previous30Days.gross ? "önceki 30 güne göre" : "Önceki dönemde satış yok") : undefined} />
          <Kpi icon="box" label="Sipariş" value={s ? <span className="num">{s.last30Days.orders}</span> : "…"} hint={s ? `Ortalama sepet ${formatTL(s.last30Days.avgOrderValue)}` : undefined} />
          <Kpi icon="shield" label="Güvencede bekleyen" value={f ? formatTL(f.pendingInEscrow) : "…"} hint={f ? `${f.pendingOrderCount} sipariş, onayla aktarılır` : undefined} accent />
          <Kpi icon="store" label="Aktif ürün" value={s ? <span className="num">{s.products.active}</span> : "…"} hint={s ? `${s.products.total} üründen` : undefined} />
        </div>
      </DashBoard>

      {s && s.products.stalePrices > 0 && (
        <div className="alert alert-warn row-between" style={{ flexWrap: "wrap" }}>
          <span>{s.products.stalePrices} ürünün fiyat ve stoğu 30 günden uzun süredir teyit edilmedi; bu ürünler aramada geriye düşer.</span>
          <Link className="btn btn-sm" href="/satici/urunler">Ürünlere git</Link>
        </div>
      )}

      {me && <Scorecard orgId={me.org.id} holdHours={f?.holdPolicy.holdHours} />}

      <div className="grid-2" style={{ alignItems: "start" }}>
        <div className="card stack">
          <h3 style={{ margin: 0 }}>Yapılacaklar</h3>
          {s && totalActions === 0 && <p className="subtle">Bekleyen işlem yok. Yeni siparişler burada görünür.</p>}
          {s && (
            <>
              <ActionGroup title="Fatura bekleyen" hint="Fatura olmadan kargo ve hakediş yapılamaz" rows={s.actions.orders.invoiceNeeded} cta="Fatura gir" />
              <ActionGroup title="Kargolanacak" hint="Ödemesi güvencede" rows={s.actions.orders.shipNeeded} cta="Kargoya ver" />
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
