"use client";

import { formatTL, ORDER_STATUS_LABELS, type OrderStatus } from "@tedarikhub/shared";
import { useEffect, useState } from "react";
import { PAYMENT_METHOD_LABELS } from "@/components/dashboard";
import { fmtDay, OpsHeader } from "@/components/ops/shell";
import { ErrorBox, StatusBadge } from "@/components/ui";
import { api, errMsg } from "@/lib/api";

interface OrderRow {
  id: string;
  orderNo: string;
  status: OrderStatus;
  method: string;
  gross: number;
  buyer: string;
  seller: string;
  mainItem: string;
  moreItems: number;
  createdAt: string;
  autoAcceptAt: string | null;
  shipment: { carrierCode: string; trackingNumber: string } | null;
}

const FILTERS: (OrderStatus | "")[] = ["", "PAID_HELD", "SHIPPED", "DELIVERED", "DISPUTED", "COMPLETED", "CANCELLED", "PENDING_PAYMENT"];
const OPEN: OrderStatus[] = ["PAID_HELD", "SHIPPED", "DELIVERED", "DISPUTED"];

export default function Orders() {
  const [status, setStatus] = useState<OrderStatus | "">("");
  const [data, setData] = useState<{ counts: Record<string, number>; orders: OrderRow[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [q, setQ] = useState("");

  useEffect(() => {
    setError(null);
    api<{ counts: Record<string, number>; orders: OrderRow[] }>(`/admin/orders${status ? `?status=${status}` : ""}`)
      .then(setData)
      .catch((e) => setError(errMsg(e)));
  }, [status]);

  const total = data ? Object.values(data.counts).reduce((a, b) => a + b, 0) : 0;
  const held = data ? OPEN.reduce((a, s) => a + (data.counts[s] ?? 0), 0) : 0;
  const needle = q.trim().toLocaleLowerCase("tr");
  const shown = (data?.orders ?? []).filter(
    (o) => !needle || [o.orderNo, o.buyer, o.seller, o.mainItem].some((x) => x.toLocaleLowerCase("tr").includes(needle)),
  );

  return (
    <div className="stack-lg">
      <OpsHeader
        title="Siparişler"
        lead={data ? `Toplam ${total} sipariş, ${held} tanesinde para hâlâ havuz hesapta bekliyor.` : "Bütün siparişler ve durumları."}
      />
      <div className="row" style={{ flexWrap: "wrap", gap: 10 }}>
        <div className="chips">
          {FILTERS.map((f) => {
            const n = f ? (data?.counts[f] ?? 0) : total;
            if (f && data && !n) return null;
            return (
              <button key={f || "all"} className={`chip ${status === f ? "active" : ""}`} onClick={() => setStatus(f)}>
                {f ? ORDER_STATUS_LABELS[f] : "Tümü"} <span className="num">{data ? n : ""}</span>
              </button>
            );
          })}
        </div>
        <input className="ops-search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Sipariş no, firma ya da ürün" />
      </div>
      <ErrorBox error={error} />
      {!data && !error && <div className="card empty">Yükleniyor…</div>}
      {data && shown.length === 0 && <div className="card empty">Bu filtrede sipariş yok.</div>}
      {data && shown.length > 0 && (
        <div className="card ops-table" style={{ padding: 0 }}>
          <table>
            <thead>
              <tr>
                <th>Sipariş</th>
                <th>Alıcı → Satıcı</th>
                <th>Ürün</th>
                <th style={{ textAlign: "right" }}>Tutar</th>
                <th>Durum</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((o) => (
                <tr key={o.id}>
                  <td>
                    <strong className="num">{o.orderNo}</strong>
                    <div className="subtle">{fmtDay(o.createdAt)}</div>
                  </td>
                  <td>
                    {o.buyer}
                    <div className="subtle">{o.seller}</div>
                  </td>
                  <td>
                    {o.mainItem}
                    {o.moreItems > 0 && <span className="subtle"> +{o.moreItems} ürün</span>}
                    {o.shipment && (
                      <div className="subtle">
                        {o.shipment.carrierCode} <span className="mono">{o.shipment.trackingNumber}</span>
                      </div>
                    )}
                  </td>
                  <td style={{ textAlign: "right" }}>
                    <span className="num">{formatTL(o.gross)}</span>
                    <div className="subtle">{PAYMENT_METHOD_LABELS[o.method] ?? o.method}</div>
                  </td>
                  <td>
                    <StatusBadge status={o.status} />
                    {o.status === "DELIVERED" && o.autoAcceptAt && <div className="subtle">Otomatik onay {fmtDay(o.autoAcceptAt)}</div>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
