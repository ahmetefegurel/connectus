"use client";

import { formatTL, type OrderStatus } from "@tedarikhub/shared";
import Link from "next/link";
import { fmtDate, PageHead, useLoad } from "@/components/dashboard";
import { ErrorBox, StatusBadge } from "@/components/ui";

interface Invoice {
  orderId: string;
  orderNo: string;
  status: OrderStatus;
  ettn: string;
  url: string | null;
  net: number;
  vat: number;
  gross: number;
  createdAt: string;
  counterpart: { id: string; legalName: string } | null;
  provider: string | null;
}

export default function BuyerInvoices() {
  const { data, error } = useLoad<Invoice[]>("/finance/invoices");
  return (
    <div className="stack">
      <PageHead eyebrow="Hesabım · Finans" title="Faturalar" accent="e-Belge" />
      <p className="muted" style={{ maxWidth: "70ch" }}>
        Platformda faturasız satış yoktur: satıcı her sipariş için e-Fatura veya e-Arşiv fatura keser ve ETTN numarasını kargodan önce sisteme
        girer. ETTN ile faturayı GİB portalından da doğrulayabilirsiniz.
      </p>
      <ErrorBox error={error} />
      {!data && !error && <div className="empty">Yükleniyor…</div>}
      {data && data.length === 0 && <div className="card empty">Henüz faturalanmış siparişiniz yok.</div>}
      {data && data.length > 0 && (
        <div className="card" style={{ padding: 0 }}>
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>Sipariş</th>
                  <th>Satıcı</th>
                  <th>ETTN</th>
                  <th>Durum</th>
                  <th className="r">Matrah</th>
                  <th className="r">KDV</th>
                  <th className="r">Toplam</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {data.map((i) => (
                  <tr key={i.orderId}>
                    <td>
                      <Link href={`/siparisler/${i.orderId}`} style={{ color: "var(--copper)", fontWeight: 600 }}>{i.orderNo}</Link>
                      <div className="subtle num">{fmtDate(i.createdAt)}</div>
                    </td>
                    <td>
                      {i.counterpart?.legalName}
                      {i.provider && <div className="subtle">{i.provider}</div>}
                    </td>
                    <td className="mono subtle" style={{ fontSize: 11.5 }}>{i.ettn}</td>
                    <td><StatusBadge status={i.status} /></td>
                    <td className="r num">{formatTL(i.net)}</td>
                    <td className="r num">{formatTL(i.vat)}</td>
                    <td className="r num" style={{ fontWeight: 600 }}>{formatTL(i.gross)}</td>
                    <td className="r">
                      {i.url ? (
                        <a className="btn btn-sm" href={i.url} target="_blank" rel="noreferrer">Faturayı aç</a>
                      ) : (
                        <button className="btn btn-sm btn-ghost" onClick={() => navigator.clipboard?.writeText(i.ettn)}>ETTN’yi kopyala</button>
                      )}
                    </td>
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
