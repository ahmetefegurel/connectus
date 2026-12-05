"use client";

import { formatTL } from "@tedarikhub/shared";
import Link from "next/link";
import { DashBoard, fmtDate, Kpi, PageHead, useLoad } from "@/components/dashboard";
import { ErrorBox, StatusBadge } from "@/components/ui";
import { useAuth } from "@/lib/store";
import type { BuyerSummary, OrderRow } from "./types";

export default function BuyerOverview() {
  const { me } = useAuth();
  const sum = useLoad<BuyerSummary>("/finance/buyer/summary");
  const orders = useLoad<OrderRow[]>("/orders");
  const s = sum.data;
  const recent = orders.data?.slice(0, 5) ?? [];

  return (
    <div className="stack-lg">
      <PageHead eyebrow="Firmam · Genel bakış" title="Hoş geldiniz," accent={me?.user.fullName.split(" ")[0]} />
      <ErrorBox error={sum.error ?? orders.error} />

      <DashBoard meta="Alımların, ödemelerin ve siparişlerin">
        <div className="kpi-grid">
          <Kpi icon="wallet" label="Toplam alım" value={s ? formatTL(s.totalSpent) : "…"} hint={s ? `${s.paymentCount} ödeme, iadeler düşülmüş` : undefined} />
          <Kpi icon="shield" label="Teslim onayı bekleyen" value={s ? formatTL(s.inEscrow) : "…"} hint="Onayınıza kadar satıcıya geçmez" accent />
          <Kpi icon="swap" label="İade edilen" value={s ? formatTL(s.refunded) : "…"} hint="Kartınıza / hesabınıza dönen" />
          <Kpi icon="truck" label="Aktif sipariş" value={s ? <span className="num">{s.activeOrders}</span> : "…"} hint="Ödendi, kargoda veya teslim edildi" />
        </div>
      </DashBoard>

      {s && s.awaitingAcceptance.length > 0 && (
        <div className="alert alert-info">
          <strong>{s.awaitingAcceptance.length} sipariş onayınızı bekliyor.</strong> Ürünleri kontrol edip “Teslim aldım, onaylıyorum” derseniz
          ödeme satıcıya aktarılır; sorun varsa süre dolmadan itiraz açın.{" "}
          {s.awaitingAcceptance.slice(0, 3).map((a) => (
            <Link key={a.orderId} href={`/siparisler/${a.orderId}`} style={{ fontWeight: 600, marginLeft: 8 }}>
              {a.orderNo} → {fmtDate(a.autoAcceptAt, true)}
            </Link>
          ))}
        </div>
      )}

      <div className="grid-2" style={{ alignItems: "start" }}>
        <div className="card stack">
          <div className="row-between">
            <h3 style={{ margin: 0 }}>Son siparişler</h3>
            <Link href="/hesabim/siparisler" className="btn btn-ghost btn-sm">Tümünü gör</Link>
          </div>
          {orders.data && recent.length === 0 && <p className="subtle">Henüz siparişiniz yok.</p>}
          <ul className="list-plain">
            {recent.map((o) => (
              <li key={o.id}>
                <div>
                  <Link href={`/siparisler/${o.id}`} style={{ fontWeight: 600, color: "var(--copper)" }}>{o.orderNo}</Link>
                  <div className="subtle">{o.counterpart?.legalName} · {fmtDate(o.createdAt)}</div>
                </div>
                <div style={{ textAlign: "right" }}>
                  <div className="num" style={{ fontWeight: 600 }}>{formatTL(o.gross)}</div>
                  <StatusBadge status={o.status} />
                </div>
              </li>
            ))}
          </ul>
        </div>

        <div className="stack">
          <div className="copper card" style={{ border: 0 }}>
            <div className="eyebrow">Tedarik Ajanı</div>
            <h2 style={{ margin: "6px 0 8px" }}>
              İhtiyacınızı yazın, <span className="serif">sepeti</span> ajan hazırlasın
            </h2>
            <p className="subtle">“Otel projesi için 120 döşemeli ahşap sandalye, en fazla 1.900 TL/adet” gibi yazın; uygun üreticileri ve kademe fiyatlarını karşılaştırır.</p>
            <Link href="/ajan" className="btn btn-primary" style={{ marginTop: 8 }}>Ajana talep yaz</Link>
          </div>
          <div className="card stack">
            <h3 style={{ margin: 0 }}>Kısayollar</h3>
            <div className="chips">
              <Link className="chip" href="/hesabim/degerlendirmeler">Değerlendirme yaz</Link>
              <Link className="chip" href="/hesabim/faturalar">Faturalarım</Link>
              <Link className="chip" href="/hesabim/adresler">Teslimat adresleri</Link>
              <Link className="chip" href="/mesajlar">Mesajlar</Link>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
