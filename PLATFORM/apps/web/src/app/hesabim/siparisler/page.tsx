"use client";

import { formatTL, type OrderStatus } from "@tedarikhub/shared";
import Link from "next/link";
import { useState } from "react";
import { fmtDate, PageHead, useLoad } from "@/components/dashboard";
import { ErrorBox, StatusBadge } from "@/components/ui";
import type { OrderRow } from "../types";

const TABS: { key: OrderStatus | "ALL"; label: string }[] = [
  { key: "ALL", label: "Tümü" },
  { key: "PENDING_PAYMENT", label: "Ödeme bekliyor" },
  { key: "PAID_HELD", label: "Onay bekleyen" },
  { key: "SHIPPED", label: "Kargoda" },
  { key: "DELIVERED", label: "Teslim alındı" },
  { key: "COMPLETED", label: "Tamamlandı" },
  { key: "DISPUTED", label: "İhtilaf" },
  { key: "CANCELLED", label: "İptal" },
];

export default function BuyerOrders() {
  const { data, error } = useLoad<OrderRow[]>("/orders");
  const [tab, setTab] = useState<OrderStatus | "ALL">("ALL");
  const count = (k: OrderStatus | "ALL") => (k === "ALL" ? (data?.length ?? 0) : (data?.filter((o) => o.status === k).length ?? 0));
  const rows = data?.filter((o) => tab === "ALL" || o.status === tab) ?? [];

  return (
    <div className="stack">
      <PageHead eyebrow="Firmam · Alışveriş" title="Siparişlerim" accent="tümü" />
      <div className="chips" role="tablist">
        {TABS.map((t) => (
          <button key={t.key} role="tab" aria-selected={tab === t.key} className={`chip ${tab === t.key ? "active" : ""}`} onClick={() => setTab(t.key)}>
            {t.label} <span className="num">({count(t.key)})</span>
          </button>
        ))}
      </div>
      <ErrorBox error={error} />
      {!data && !error && <div className="empty">Yükleniyor…</div>}
      {data && rows.length === 0 && <div className="card empty">Bu sekmede sipariş yok.</div>}
      {rows.length > 0 && (
        <div className="card" style={{ padding: 0 }}>
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>Sipariş</th>
                  <th>Satıcı</th>
                  <th>Tarih</th>
                  <th>Durum</th>
                  <th>Otomatik onay</th>
                  <th className="r">Tutar</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((o) => (
                  <tr key={o.id}>
                    <td>
                      <Link href={`/siparisler/${o.id}`} style={{ color: "var(--copper)", fontWeight: 600 }}>{o.orderNo}</Link>
                    </td>
                    <td>{o.counterpart?.legalName}</td>
                    <td className="muted num">{fmtDate(o.createdAt)}</td>
                    <td><StatusBadge status={o.status} /></td>
                    <td className="muted num">{o.status === "DELIVERED" ? fmtDate(o.autoAcceptAt, true) : "—"}</td>
                    <td className="r num">{formatTL(o.gross)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
