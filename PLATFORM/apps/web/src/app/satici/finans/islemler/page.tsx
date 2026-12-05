"use client";

import { formatTL } from "@tedarikhub/shared";
import Link from "next/link";
import { useState } from "react";
import { fmtDate, PageHead, PAYMENT_METHOD_LABELS, useLoad } from "@/components/dashboard";
import { ErrorBox } from "@/components/ui";
import type { SellerTx } from "../../types";

const PAGE = 20;
const KIND: Record<string, string> = { FINAL_RELEASE: "Hakediş aktarımı", PARTIAL_RELEASE: "Kısmi aktarım (itirazsız kısım)", REFUND: "Alıcıya iade" };

export default function SellerTransactions() {
  const [page, setPage] = useState(1);
  const { data, error } = useLoad<{ items: SellerTx[]; total: number }>(`/finance/seller/transactions?page=${page}&pageSize=${PAGE}`);
  const pages = data ? Math.max(1, Math.ceil(data.total / PAGE)) : 1;
  const s = data?.items.filter((t) => t.type === "SETTLEMENT") ?? [];
  const tot = (k: "goodsGross" | "platformFee" | "platformFeeVat" | "paymentFee" | "stopaj" | "payout") => s.reduce((a, t) => a + t[k], 0);

  return (
    <div className="stack">
      <PageHead eyebrow="Firmam · Finans" title="İşlem" accent="geçmişi" />
      <p className="muted" style={{ maxWidth: "72ch" }}>
        Her satır, ödeme kuruluşunun hesabınıza yaptığı bir aktarımı veya itiraz sonucunda alıcıya yapılan iadeyi gösterir. Net aktarım = brüt
        − güvenli ödeme bedeli − KDV − işlem bedeli − stopaj.
      </p>
      <ErrorBox error={error} />
      {!data && !error && <div className="empty">Yükleniyor…</div>}
      {data && data.total === 0 && <div className="card empty">Henüz aktarım yok. İlk hakediş, alıcı siparişi onayladığında burada görünür.</div>}
      {data && data.items.length > 0 && (
        <div className="card" style={{ padding: 0 }}>
          <div className="table-scroll">
            <table style={{ minWidth: 960 }}>
              <thead>
                <tr>
                  <th>Tarih</th>
                  <th>İşlem</th>
                  <th>Sipariş</th>
                  <th className="r">Brüt</th>
                  <th className="r">Güvenli ödeme bedeli</th>
                  <th className="r">KDV</th>
                  <th className="r">İşlem bedeli</th>
                  <th className="r">Stopaj</th>
                  <th className="r">Net aktarım</th>
                </tr>
              </thead>
              <tbody>
                {data.items.map((t) => (
                  <tr key={t.type + t.id}>
                    <td className="muted num">{fmtDate(t.createdAt, true)}</td>
                    <td>
                      <span className={`badge ${t.type === "REFUND" ? "badge-danger" : t.kind === "PARTIAL_RELEASE" ? "badge-warn" : "badge-ok"}`}>{KIND[t.kind] ?? t.kind}</span>
                      {t.reason && <div className="subtle">{t.reason}</div>}
                      {t.ref && <div className="subtle mono" style={{ fontSize: 10.5 }}>{t.ref}</div>}
                    </td>
                    <td>
                      <Link href={`/satici/siparisler/${t.orderId}`} style={{ color: "var(--copper)", fontWeight: 600 }}>{t.orderNo}</Link>
                      <div className="subtle">{PAYMENT_METHOD_LABELS[t.method] ?? t.method}</div>
                    </td>
                    <td className="r num">{formatTL(t.goodsGross)}</td>
                    {t.type === "REFUND" ? (
                      <td className="r subtle" colSpan={5}>Bekleyen tutar alıcıya iade edildi, size aktarılmadı</td>
                    ) : (
                      <>
                        <td className="r num">−{formatTL(t.platformFee)}</td>
                        <td className="r num">−{formatTL(t.platformFeeVat)}</td>
                        <td className="r num">{t.paymentFee ? `−${formatTL(t.paymentFee)}` : "—"}</td>
                        <td className="r num">−{formatTL(t.stopaj)}</td>
                        <td className="r num" style={{ fontWeight: 700 }}>{formatTL(t.payout)}</td>
                      </>
                    )}
                  </tr>
                ))}
                {s.length > 1 && (
                  <tr>
                    <td colSpan={3}><span className="eyebrow">Bu sayfadaki aktarımlar</span></td>
                    <td className="r num">{formatTL(tot("goodsGross"))}</td>
                    <td className="r num">−{formatTL(tot("platformFee"))}</td>
                    <td className="r num">−{formatTL(tot("platformFeeVat"))}</td>
                    <td className="r num">−{formatTL(tot("paymentFee"))}</td>
                    <td className="r num">−{formatTL(tot("stopaj"))}</td>
                    <td className="r num" style={{ fontWeight: 700 }}>{formatTL(tot("payout"))}</td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          {pages > 1 && (
            <div className="row-between" style={{ padding: "12px 22px" }}>
              <button className="btn btn-sm" disabled={page <= 1} onClick={() => setPage(page - 1)}>← Önceki sayfa</button>
              <span className="subtle num">{page} / {pages}</span>
              <button className="btn btn-sm" disabled={page >= pages} onClick={() => setPage(page + 1)}>Sonraki sayfa →</button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
