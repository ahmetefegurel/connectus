"use client";

import { formatTL, type OrderStatus } from "@tedarikhub/shared";
import Link from "next/link";
import { useEffect, useState } from "react";
import { ErrorBox, RequireRole, StatusBadge } from "@/components/ui";
import { api, errMsg } from "@/lib/api";

interface Row {
  id: string;
  orderNo: string;
  status: OrderStatus;
  gross: number;
  createdAt: string;
  counterpart?: { legalName: string; city: string };
}

function SellerOrders() {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    api<Row[]>("/seller/orders").then(setRows).catch((e) => setError(errMsg(e)));
  }, []);

  const waiting = rows?.filter((o) => o.status === "PAID_HELD").length ?? 0;

  return (
    <div className="stack">
      <div>
        <div className="eyebrow">Firmam · Satışlar</div>
        <h1>
          Siparişler <span className="serif">gelen</span>
        </h1>
        {waiting > 0 && <p className="muted">{waiting} sipariş fatura ve kargo bekliyor.</p>}
      </div>
      <ErrorBox error={error} />
      {!rows && !error && <div className="empty">Yükleniyor…</div>}
      {rows && rows.length === 0 && <div className="card empty">Henüz sipariş yok.</div>}
      {rows && rows.length > 0 && (
        <div className="card" style={{ padding: 0 }}>
          <table>
            <thead>
              <tr>
                <th>Sipariş</th>
                <th>Alıcı</th>
                <th>Tarih</th>
                <th>Durum</th>
                <th className="r">Tutar</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((o) => (
                <tr key={o.id}>
                  <td>
                    <Link href={`/satici/siparisler/${o.id}`} style={{ color: "var(--copper)", fontWeight: 600 }}>
                      {o.orderNo}
                    </Link>
                  </td>
                  <td>
                    {o.counterpart?.legalName}
                    {o.counterpart?.city && <div className="subtle">{o.counterpart.city}</div>}
                  </td>
                  <td className="muted">{new Date(o.createdAt).toLocaleDateString("tr-TR")}</td>
                  <td>
                    <StatusBadge status={o.status} />
                  </td>
                  <td className="r num">{formatTL(o.gross)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

export default function SellerOrdersPage() {
  return (
    <RequireRole roles={["SELLER"]}>
      <SellerOrders />
    </RequireRole>
  );
}
