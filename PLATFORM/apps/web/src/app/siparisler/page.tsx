"use client";

import { formatTL, type OrderStatus } from "@tedarikhub/shared";
import Link from "next/link";
import { useEffect, useState } from "react";
import { ErrorBox, RequireBuyer, StatusBadge } from "@/components/ui";
import { api, errMsg } from "@/lib/api";

interface Row {
  id: string;
  orderNo: string;
  status: OrderStatus;
  gross: number;
  createdAt: string;
  counterpart?: { legalName: string; city: string };
}

function Orders() {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    api<Row[]>("/orders").then(setRows).catch((e) => setError(errMsg(e)));
  }, []);

  return (
    <div className="stack">
      <h1>Siparişlerim</h1>
      <ErrorBox error={error} />
      {rows && rows.length === 0 && <div className="card empty">Henüz siparişiniz yok.</div>}
      {rows && rows.length > 0 && (
        <div className="card" style={{ padding: 0 }}>
          <table>
            <thead>
              <tr>
                <th>Sipariş</th>
                <th>Satıcı</th>
                <th>Tarih</th>
                <th>Durum</th>
                <th className="r">Tutar</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((o) => (
                <tr key={o.id}>
                  <td>
                    <Link href={`/siparisler/${o.id}`} style={{ color: "var(--copper)", fontWeight: 600 }}>
                      {o.orderNo}
                    </Link>
                  </td>
                  <td>{o.counterpart?.legalName}</td>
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

export default function OrdersPage() {
  return (
    <RequireBuyer>
      <Orders />
    </RequireBuyer>
  );
}
