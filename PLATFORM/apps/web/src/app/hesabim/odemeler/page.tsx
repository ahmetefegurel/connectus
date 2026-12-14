"use client";

import { formatTL } from "@tedarikhub/shared";
import Link from "next/link";
import { useState } from "react";
import { fmtDate, Kpi, PageHead, PAYMENT_METHOD_LABELS, useLoad } from "@/components/dashboard";
import { ErrorBox } from "@/components/ui";
import type { BuyerSummary, BuyerTx } from "../types";
import { PartnerTag } from "@/lib/partners";

const PAGE = 15;
const PAY_STATUS: Record<string, { label: string; tone: string }> = {
  PAID: { label: "Ödendi", tone: "badge-ok" },
  PENDING: { label: "Ödeme bekleniyor", tone: "badge-warn" },
  FAILED: { label: "Başarısız", tone: "badge-danger" },
  EXPIRED: { label: "Süresi doldu", tone: "" },
  REFUNDED: { label: "İade edildi", tone: "badge-info" },
};

export default function BuyerPayments() {
  const [page, setPage] = useState(1);
  const sum = useLoad<BuyerSummary>("/finance/buyer/summary");
  const tx = useLoad<{ items: BuyerTx[]; total: number }>(`/finance/buyer/transactions?page=${page}&pageSize=${PAGE}`);
  const s = sum.data;
  const pages = tx.data ? Math.max(1, Math.ceil(tx.data.total / PAGE)) : 1;

  return (
    <div className="stack-lg">
      <PageHead eyebrow="Firmam · Finans" title="Ödemeler &" accent="cüzdan" />
      <ErrorBox error={sum.error ?? tx.error} />

      <div className="kpi-grid">
        <Kpi label="Toplam ödenen" value={s ? formatTL(s.totalPaid) : "…"} hint={s ? `${s.paymentCount} başarılı ödeme` : undefined} />
        <Kpi label="Teslim onayı bekleyen" value={s ? formatTL(s.inEscrow) : "…"} hint="Lisanslı ödeme kuruluşunda bekliyor" accent />
        <Kpi label="İade" value={s ? formatTL(s.refunded) : "…"} />
        <Kpi
          label="Taksit kullanımı"
          value={s ? <span className="num">{s.installmentUsage}</span> : "…"}
          hint={s ? `Ödenen vade farkı: ${formatTL(s.installmentFeesPaid)}` : undefined}
        />
      </div>

      <div className="card stack">
        <div className="eyebrow">Ödeme nasıl işler?</div>
        <div className="steps-h">
          <div><span className="eyebrow">1 · Ödeme</span>Kart, ticari kart taksiti veya havale ile ödersiniz. Para platforma değil, lisanslı ödeme kuruluşundaki<PartnerTag kind="payment" /> hesaba gider.</div>
          <div><span className="eyebrow">2 · Kargo</span>Satıcı e-Fatura/e-Arşiv faturasını keser ve kargolar. Faturasız sipariş kargolanamaz.</div>
          <div><span className="eyebrow">3 · Kontrol</span>Teslimattan sonra satıcının seviyesine göre 48 saat ile 7 gün arası kontrol süreniz olur. Eksik, yanlış veya kusurlu üründe itiraz açarsınız.</div>
          <div><span className="eyebrow">4 · Aktarım</span>Onay verdiğinizde ya da süre dolduğunda ödeme satıcıya aktarılır. İtirazda yalnızca itiraz edilen tutar blokede kalır.</div>
        </div>
        <p className="subtle">
          Taksitli ödemelerde vade farkı ödeme ekranında ayrı satır olarak gösterilir ve ödeme kuruluşuna geçer; platform bu farktan pay almaz.
          Havale/EFT’de size özel sanal IBAN üretilir, ek ücret yoktur.
        </p>
      </div>

      <div className="card" style={{ padding: 0 }}>
        <div className="row-between" style={{ padding: "18px 22px 6px" }}>
          <h3 style={{ margin: 0 }}>İşlem hareketleri</h3>
          <span className="subtle num">{tx.data?.total ?? 0} kayıt</span>
        </div>
        {tx.data && tx.data.items.length === 0 && <div className="empty">Henüz ödeme hareketi yok.</div>}
        {tx.data && tx.data.items.length > 0 && (
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>Tarih</th>
                  <th>İşlem</th>
                  <th>Sipariş</th>
                  <th>Yöntem</th>
                  <th className="r">Mal bedeli</th>
                  <th className="r">Vade farkı</th>
                  <th className="r">Tutar</th>
                </tr>
              </thead>
              <tbody>
                {tx.data.items.map((t) => {
                  const st = PAY_STATUS[t.status] ?? { label: t.status, tone: "" };
                  return (
                    <tr key={t.type + t.id}>
                      <td className="muted num">{fmtDate(t.createdAt, true)}</td>
                      <td>
                        <div style={{ fontWeight: 600 }}>{t.type === "PAYMENT" ? "Ödeme" : "İade"}</div>
                        <span className={`badge ${st.tone}`}>{st.label}</span>
                        {t.reason && <div className="subtle">{t.reason}</div>}
                      </td>
                      <td className="subtle">
                        {t.type === "REFUND" && t.orderId ? (
                          <Link href={`/siparisler/${t.orderId}`} style={{ color: "var(--copper)" }}>{t.orderNos[0]}</Link>
                        ) : (
                          t.orderNos.join(", ") || "—"
                        )}
                      </td>
                      <td className="muted">
                        {t.method ? PAYMENT_METHOD_LABELS[t.method] : "Ödeme yöntemine iade"}
                        {t.installments > 1 && <div className="subtle num">{t.installments} taksit</div>}
                      </td>
                      <td className="r num">{formatTL(t.goodsGross)}</td>
                      <td className="r num">{t.installmentFee ? formatTL(t.installmentFee) : "—"}</td>
                      <td className="r num" style={{ fontWeight: 600, color: t.type === "REFUND" ? "var(--ok)" : undefined }}>
                        {t.type === "REFUND" ? "+" : ""}
                        {formatTL(t.amount)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        {pages > 1 && (
          <div className="row-between" style={{ padding: "12px 22px" }}>
            <button className="btn btn-sm" disabled={page <= 1} onClick={() => setPage(page - 1)}>← Önceki sayfa</button>
            <span className="subtle num">{page} / {pages}</span>
            <button className="btn btn-sm" disabled={page >= pages} onClick={() => setPage(page + 1)}>Sonraki sayfa →</button>
          </div>
        )}
      </div>
    </div>
  );
}
