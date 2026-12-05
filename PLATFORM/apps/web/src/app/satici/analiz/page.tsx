"use client";

import { formatTL } from "@tedarikhub/shared";
import { useState } from "react";
import { Kpi, PageHead, useLoad } from "@/components/dashboard";
import { ErrorBox } from "@/components/ui";
import type { SellerStats } from "../types";

function change(cur: number, prev: number) {
  if (!prev) return cur ? "Önceki dönemde veri yok" : "—";
  const p = Math.round(((cur - prev) / prev) * 100);
  return `Önceki 30 güne göre ${p >= 0 ? "+" : ""}%${p}`;
}

export default function SellerAnalytics() {
  const { data: s, error } = useLoad<SellerStats>("/dashboard/seller/stats");
  const [metric, setMetric] = useState<"gross" | "orders">("gross");
  const daily = s?.last30Days.daily ?? [];
  const max = Math.max(1, ...daily.map((d) => d[metric]));
  const topMax = Math.max(1, ...(s?.topProducts.map((p) => p.gross) ?? []));
  const short = (d: string) => new Date(d + "T12:00:00Z").toLocaleDateString("tr-TR", { day: "numeric", month: "short" });

  return (
    <div className="stack-lg">
      <PageHead eyebrow="Firmam · Mağaza" title="Satış" accent="analizi" />
      <ErrorBox error={error} />
      <div className="kpi-grid">
        <Kpi icon="wallet" label="Ciro (30 gün)" value={s ? formatTL(s.last30Days.gross) : "…"} hint={s ? change(s.last30Days.gross, s.previous30Days.gross) : undefined} />
        <Kpi icon="box" label="Sipariş (30 gün)" value={s ? <span className="num">{s.last30Days.orders}</span> : "…"} hint={s ? change(s.last30Days.orders, s.previous30Days.orders) : undefined} />
        <Kpi icon="cart" label="Ortalama sepet" value={s ? formatTL(s.last30Days.avgOrderValue) : "…"} />
        <Kpi icon="check" label="Tamamlanan" value={s ? <span className="num">{s.last30Days.completed}</span> : "…"} hint="Son 30 günde verilen siparişlerden" />
      </div>

      <div className="card stack">
        <div className="row-between" style={{ flexWrap: "wrap" }}>
          <h3 style={{ margin: 0 }}>Günlük {metric === "gross" ? "ciro" : "sipariş"}</h3>
          <div className="chips">
            <button className={`chip ${metric === "gross" ? "active" : ""}`} onClick={() => setMetric("gross")}>Ciro</button>
            <button className={`chip ${metric === "orders" ? "active" : ""}`} onClick={() => setMetric("orders")}>Sipariş</button>
          </div>
        </div>
        <div className="columns" role="img" aria-label="Son 30 günün günlük satış grafiği">
          {daily.map((d) => (
            <div
              key={d.date}
              className={`col ${d[metric] === 0 ? "zero" : ""}`}
              style={{ height: `${(d[metric] / max) * 100}%` }}
              title={`${short(d.date)}: ${d.orders} sipariş, ${formatTL(d.gross)}`}
            />
          ))}
        </div>
        {daily.length > 0 && (
          <div className="columns-axis num">
            <span>{short(daily[0]!.date)}</span>
            <span>{short(daily[Math.floor(daily.length / 2)]!.date)}</span>
            <span>{short(daily[daily.length - 1]!.date)}</span>
          </div>
        )}
      </div>

      <div className="grid-2" style={{ alignItems: "start" }}>
        <div className="card stack">
          <h3 style={{ margin: 0 }}>En çok kazandıran ürünler</h3>
          <p className="subtle">Son 30 gün, KDV dahil satış tutarı</p>
          {s && s.topProducts.length === 0 && <p className="muted">Son 30 günde satış yok.</p>}
          <div className="bars">
            {s?.topProducts.map((p) => (
              <div key={p.productId} className="bar-row">
                <span title={p.title} style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{p.title}</span>
                <div className="bar-track"><div className="bar-fill" style={{ width: `${(p.gross / topMax) * 100}%` }} /></div>
                <span className="num" style={{ fontWeight: 600 }}>{formatTL(p.gross)}</span>
              </div>
            ))}
          </div>
        </div>
        <div className="card stack">
          <h3 style={{ margin: 0 }}>Ürün başına detay</h3>
          {s && s.topProducts.length > 0 && (
            <table>
              <thead>
                <tr>
                  <th>Ürün</th>
                  <th className="r">Sipariş</th>
                  <th className="r">Paket</th>
                </tr>
              </thead>
              <tbody>
                {s.topProducts.map((p) => (
                  <tr key={p.productId}>
                    <td>{p.title}</td>
                    <td className="r num">{p.orders}</td>
                    <td className="r num">{p.packs}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {s && (
            <div className="breakdown">
              <span className="muted">Yayındaki ürün</span><span className="num">{s.products.active}</span>
              <span className="muted">Taslak / pasif</span><span className="num">{s.products.draft} / {s.products.passive}</span>
              <span className="muted">Fiyat teyidi gereken</span><span className="num">{s.products.stalePrices}</span>
              <span className="muted">Düşük stoklu varyant</span><span className="num">{s.lowStock.length}</span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
