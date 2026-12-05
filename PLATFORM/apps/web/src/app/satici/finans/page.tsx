"use client";

import { formatTL } from "@tedarikhub/shared";
import Link from "next/link";
import { fmtBps, fmtDate, hoursLabel, Kpi, PageHead, useLoad } from "@/components/dashboard";
import { ErrorBox } from "@/components/ui";
import type { SellerSummary } from "../types";

export default function SellerBalance() {
  const { data: s, error } = useLoad<SellerSummary>("/finance/seller/summary");
  const fees = s ? s.feesBreakdown.platformFee + s.feesBreakdown.platformFeeVat + s.feesBreakdown.paymentFee + s.feesBreakdown.stopaj : 0;
  const pendingEstimate = s?.nextReleaseEstimates.reduce((a, e) => a + e.estimatedPayout, 0) ?? 0;

  return (
    <div className="stack-lg">
      <PageHead eyebrow="Firmam · Finans" title="Bakiye ve" accent="hakediş">
        <Link className="btn" href="/satici/finans/islemler">İşlem geçmişini aç</Link>
      </PageHead>
      <ErrorBox error={error} />
      {s && !s.payoutAccountVerified && (
        <div className="alert alert-warn row-between" style={{ flexWrap: "wrap" }}>
          <span>Ödeme alt hesabınız henüz aktif değil; hakedişler hesabınız doğrulanınca aktarılır.</span>
          <Link className="btn btn-sm" href="/satici/finans/hesap">Ödeme hesabını kontrol et</Link>
        </div>
      )}

      <div className="kpi-grid">
        <Kpi icon="shield" label="Teslim onayı bekleyen" value={s ? formatTL(s.pendingInEscrow) : "…"} hint={s ? `${s.pendingOrderCount} sipariş · brüt, KDV dahil` : undefined} accent />
        <Kpi icon="wallet" label="Aktarılan (toplam)" value={s ? formatTL(s.releasedToDate) : "…"} hint={s ? `Brüt ${formatTL(s.releasedGrossToDate)} üzerinden` : undefined} />
        <Kpi icon="bolt" label="Bu ay satış" value={s ? formatTL(s.thisMonthGross) : "…"} hint={s ? `${s.thisMonthOrders} ödenmiş sipariş` : undefined} />
        <Kpi icon="table" label="Kesintiler (toplam)" value={s ? formatTL(fees) : "…"} hint="Güvenli ödeme bedeli, KDV, işlem bedeli, stopaj" />
      </div>

      <div className="grid-2" style={{ alignItems: "start" }}>
        <div className="card stack">
          <div className="row-between">
            <h3 style={{ margin: 0 }}>Sıradaki aktarımlar</h3>
            {s && s.nextReleaseEstimates.length > 0 && <span className="subtle num">≈ {formatTL(pendingEstimate)} net</span>}
          </div>
          <p className="subtle">Teslim edilen siparişler, alıcı onayladığında ya da otomatik onay süresi dolduğunda aktarılır. Tutarlar tahminidir.</p>
          {s && s.nextReleaseEstimates.length === 0 && <p className="muted">Onay bekleyen teslim edilmiş sipariş yok.</p>}
          <ul className="list-plain">
            {s?.nextReleaseEstimates.map((e) => (
              <li key={e.orderId}>
                <div>
                  <Link href={`/satici/siparisler/${e.orderId}`} style={{ fontWeight: 600, color: "var(--copper)" }}>{e.orderNo}</Link>
                  <div className="subtle">En geç {fmtDate(e.eta, true)} · brüt {formatTL(e.amount)}</div>
                </div>
                <span className="num" style={{ fontWeight: 700 }}>≈ {formatTL(e.estimatedPayout)}</span>
              </li>
            ))}
          </ul>
        </div>

        <div className="card stack">
          <h3 style={{ margin: 0 }}>Kesinti dökümü</h3>
          {s && (
            <div className="breakdown">
              <span className="muted">Platform güvenli ödeme bedeli ({fmtBps(s.feeRates.platformFeeRate)}{s.feeRates.promotional ? ", promosyon" : ""})</span>
              <span className="num">{formatTL(s.feesBreakdown.platformFee)}</span>
              <span className="muted">Güvenli ödeme bedeli KDV’si ({fmtBps(s.feeRates.platformFeeVatRate)})</span>
              <span className="num">{formatTL(s.feesBreakdown.platformFeeVat)}</span>
              <span className="muted">Ödeme işlem bedeli (kartta {fmtBps(s.feeRates.cardFeeRate)}, havalede yok)</span>
              <span className="num">{formatTL(s.feesBreakdown.paymentFee)}</span>
              <span className="muted">E-ticaret stopajı ({fmtBps(s.feeRates.stopajRate)}, {s.feeRates.stopajBase === "NET" ? "KDV hariç tutar" : "KDV dahil tutar"} üzerinden)</span>
              <span className="num">{formatTL(s.feesBreakdown.stopaj)}</span>
              <span className="total">Toplam kesinti</span>
              <span className="total num">{formatTL(fees)}</span>
              {s.refundedToDate > 0 && (
                <>
                  <span className="muted">İtiraz sonrası alıcıya iade</span>
                  <span className="num">{formatTL(s.refundedToDate)}</span>
                </>
              )}
            </div>
          )}
          <p className="subtle">Güvenli ödeme bedeli faturası aylık kesilir. Stopaj platform tarafından beyan edilir; muhtasar dökümü işlem geçmişindedir. Taksit vade farkını alıcı öder, hakedişinizden düşülmez.</p>
        </div>
      </div>

      {s && (
        <div className="card stack">
          <h3 style={{ margin: 0 }}>Ödeme bekleme süresi</h3>
          <p className="muted" style={{ maxWidth: "72ch" }}>
            Teslimattan sonra alıcının kontrol süresi, tamamladığınız sipariş sayısına göre kısalır. Şu an{" "}
            <strong className="num">{s.holdPolicy.completedOrders}</strong> tamamlanmış siparişiniz var; süreniz{" "}
            <strong>{hoursLabel(s.holdPolicy.holdHours)}</strong>.
            {s.holdPolicy.nextTier &&
              ` ${s.holdPolicy.nextTier.ordersRemaining} sipariş daha tamamlarsanız ${hoursLabel(s.holdPolicy.nextTier.acceptanceHours)}e iner.`}
            {" "}Alıcı “Hızlı Onay” verirse ödeme beklemeden aktarılır.
          </p>
          <div className="tier-list">
            {s.holdPolicy.tiers.map((t) => (
              <span key={t.minCompletedOrders} className={`tier-pill num ${t.acceptanceHours === s.holdPolicy.holdHours ? "current" : ""}`}>
                {t.minCompletedOrders}+ sipariş → {hoursLabel(t.acceptanceHours)}
              </span>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
