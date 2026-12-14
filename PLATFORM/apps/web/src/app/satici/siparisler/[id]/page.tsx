"use client";

import { CARRIERS, DISPUTE_REASON_LABELS, formatTL, type DisputeReason, type OrderStatus } from "@tedarikhub/shared";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { ErrorBox, RequireRole, StatusBadge } from "@/components/ui";
import { api, errMsg } from "@/lib/api";
import { PartnerTag } from "@/lib/partners";

interface Settlement {
  id: string;
  kind: string;
  goodsGross: number;
  platformFee: number;
  platformFeeVat: number;
  paymentFee: number;
  stopaj: number;
  payout: number;
  createdAt: string;
}

interface Order {
  id: string;
  orderNo: string;
  status: OrderStatus;
  net: number;
  vat: number;
  gross: number;
  method: string;
  /** Vadeli alım: satıcı yalnızca vadeli kısmın tutarını görür, ödemesi etkilenmez */
  vade: { termDays: number; financed: number } | null;
  autoAcceptAt: string | null;
  invoiceEttn: string | null;
  invoiceUrl: string | null;
  cancelReason: string | null;
  createdAt: string;
  paidAt: string | null;
  shippedAt: string | null;
  deliveredAt: string | null;
  completedAt: string | null;
  shippingAddress: { fullName: string; phone?: string; city: string; district: string; line: string } | null;
  items: { id: string; titleSnapshot: string; color: string; packs: number; pieces: number; unitPrice: number; gross: number }[];
  shipment: {
    carrierCode: string;
    mode: "PARCEL" | "AMBAR" | "OWN_VEHICLE";
    trackingNumber: string | null;
    proofPhotoUrl: string | null;
    deliveryEvidence: string | null;
  } | null;
  dispute: { reason: DisputeReason; status: string; claimedGross: number; refundGross: number; resolutionNote: string | null } | null;
  settlements?: Settlement[];
  buyer: { legalName: string; city: string };
}

const STEPS: { key: keyof Order; label: string }[] = [
  { key: "paidAt", label: "Ödendi" },
  { key: "shippedAt", label: "Kargoda" },
  { key: "deliveredAt", label: "Teslim edildi" },
  { key: "completedAt", label: "Tamamlandı" },
];

const METHOD_LABELS: Record<string, string> = {
  CARD: "Kart",
  CARD_INSTALLMENT: "Taksitli kart",
  BANK_TRANSFER: "Havale / EFT",
};

const EVIDENCE_LABELS: Record<string, string> = {
  CARRIER_API: "Kargo firması bildirdi",
  PIN: "Teslimat kodu ile",
  BUYER_CONFIRM: "Alıcı onayladı",
};

function Detail() {
  const { id } = useParams<{ id: string }>();
  const [o, setO] = useState<Order | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [ettn, setEttn] = useState("");
  const [invoiceUrl, setInvoiceUrl] = useState("");
  const [carrierCode, setCarrierCode] = useState(CARRIERS[0]!.code);
  const [tracking, setTracking] = useState("");
  const [proofUrl, setProofUrl] = useState("");
  const [pin, setPin] = useState("");
  const [showCancel, setShowCancel] = useState(false);
  const [cancelReason, setCancelReason] = useState("");

  const load = useCallback(() => api<Order>(`/orders/${id}`).then(setO).catch((e) => setError(errMsg(e))), [id]);
  useEffect(() => {
    void load();
  }, [load]);

  if (!o) return error ? <ErrorBox error={error} /> : <div className="empty">Yükleniyor…</div>;

  const act = async (fn: () => Promise<unknown>, done: string) => {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await fn();
      await load();
      setNotice(done);
    } catch (e) {
      setError(errMsg(e));
    } finally {
      setBusy(false);
    }
  };

  const carrier = CARRIERS.find((c) => c.code === carrierCode)!;
  const shipCarrier = o.shipment && CARRIERS.find((c) => c.code === o.shipment!.carrierCode);
  const canInvoice = !o.invoiceEttn && ["PAID_HELD", "SHIPPED", "DELIVERED", "DISPUTED"].includes(o.status);
  const isParcel = o.shipment?.mode === "PARCEL";

  return (
    <div className="stack">
      <Link href="/satici/siparisler" className="subtle">
        ← Tüm siparişler
      </Link>
      <div className="layout-detail">
        <div className="stack">
          <div className="row-between">
            <div>
              <div className="eyebrow">Sipariş</div>
              <h1 style={{ margin: 0 }} className="num">
                {o.orderNo}
              </h1>
            </div>
            <StatusBadge status={o.status} />
          </div>

          {o.status === "CANCELLED" ? (
            <div className="alert alert-warn">Sipariş iptal edildi{o.cancelReason ? `: ${o.cancelReason}` : "."} Tutar alıcıya iade edildi.</div>
          ) : (
            <div className="card">
              <div className="timeline">
                {STEPS.map((s) => (
                  <div key={s.key} className={`step ${o[s.key] ? "done" : ""}`}>
                    {s.label}
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="card">
            <h3>{o.buyer.legalName}</h3>
            <table>
              <thead>
                <tr>
                  <th>Ürün</th>
                  <th className="r">Miktar</th>
                  <th className="r">Adet fiyatı</th>
                  <th className="r">Tutar</th>
                </tr>
              </thead>
              <tbody>
                {o.items.map((it) => (
                  <tr key={it.id}>
                    <td>
                      <strong>{it.titleSnapshot}</strong>
                      <div className="subtle">{it.color}</div>
                    </td>
                    <td className="r num">
                      {it.packs} paket
                      <div className="subtle">{it.pieces} adet</div>
                    </td>
                    <td className="r num">{formatTL(it.unitPrice)}</td>
                    <td className="r num">{formatTL(it.gross)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <hr className="divider" />
            <div className="row-between">
              <span className="muted">
                KDV hariç {formatTL(o.net)} · KDV {formatTL(o.vat)} · {METHOD_LABELS[o.method] ?? o.method}
              </span>
              <span className="price num">{formatTL(o.gross)}</span>
            </div>
            {o.vade && (
              <div className="vade-order-note">
                <span>
                  Alıcı bu siparişin <strong className="num">{formatTL(o.vade.financed)}</strong> kısmını {o.vade.termDays} gün vadeli aldı. Tutarı finansman ortağı<PartnerTag kind="financing" /> ödedi; hakedişiniz peşin siparişle aynı şekilde aktarılır.
                </span>
              </div>
            )}
          </div>

          {o.dispute && (
            <div className={`alert ${o.dispute.status === "OPEN" ? "alert-warn" : "alert-info"}`}>
              <strong>İtiraz: {DISPUTE_REASON_LABELS[o.dispute.reason]}</strong> — {formatTL(o.dispute.claimedGross)} blokede.{" "}
              {o.dispute.status === "OPEN"
                ? "Operasyon ekibi inceliyor. İtiraz dışı tutar size aktarıldı."
                : `Sonuç: ${formatTL(o.dispute.refundGross)} alıcıya iade edildi. ${o.dispute.resolutionNote ?? ""}`}
            </div>
          )}

          {o.settlements && o.settlements.length > 0 && (
            <div className="card">
              <h3>Hakediş</h3>
              <table>
                <thead>
                  <tr>
                    <th>Tür</th>
                    <th className="r">Mal bedeli</th>
                    <th className="r">Kesintiler</th>
                    <th className="r">Size aktarılan</th>
                  </tr>
                </thead>
                <tbody>
                  {o.settlements.map((s) => (
                    <tr key={s.id}>
                      <td>
                        {s.kind === "PARTIAL_RELEASE" ? "Kısmi aktarım" : "Son aktarım"}
                        <div className="subtle">{new Date(s.createdAt).toLocaleDateString("tr-TR")}</div>
                      </td>
                      <td className="r num">{formatTL(s.goodsGross)}</td>
                      <td className="r num">
                        −{formatTL(s.platformFee + s.platformFeeVat + s.paymentFee + s.stopaj)}
                        <div className="subtle">
                          Komisyon {formatTL(s.platformFee)} + KDV {formatTL(s.platformFeeVat)} · Ödeme {formatTL(s.paymentFee)} · Stopaj{" "}
                          {formatTL(s.stopaj)}
                        </div>
                      </td>
                      <td className="r num">
                        <strong>{formatTL(s.payout)}</strong>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div className="stack">
          {notice && <div className="alert alert-ok">{notice}</div>}
          <ErrorBox error={error} />

          {o.shippingAddress && (
            <div className="card">
              <h3>Teslimat adresi</h3>
              <p className="muted">
                {o.shippingAddress.fullName}
                {o.shippingAddress.phone && (
                  <>
                    {" "}
                    · <span className="num">{o.shippingAddress.phone}</span>
                  </>
                )}
                <br />
                {o.shippingAddress.line}
                <br />
                {o.shippingAddress.district} / {o.shippingAddress.city}
              </p>
            </div>
          )}

          {/* 1) Fatura */}
          {o.invoiceEttn ? (
            <div className="card">
              <h3>Fatura</h3>
              <p className="subtle num">ETTN: {o.invoiceEttn}</p>
              {o.invoiceUrl && (
                <a href={o.invoiceUrl} target="_blank" rel="noreferrer" style={{ color: "var(--copper)" }}>
                  Faturayı aç
                </a>
              )}
            </div>
          ) : (
            canInvoice && (
              <div className="card stack">
                <div>
                  <h3 style={{ margin: 0 }}>1. Faturayı ekleyin</h3>
                  <p className="subtle">Fatura eklenmeden kargolanamaz ve ödeme aktarılmaz.</p>
                </div>
                <div className="field">
                  <label>e-Fatura / e-Arşiv ETTN</label>
                  <div className="row">
                    <input className="num" value={ettn} onChange={(e) => setEttn(e.target.value.trim())} placeholder="xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx" />
                    <button className="btn btn-sm btn-ghost" type="button" onClick={() => setEttn(crypto.randomUUID())}>
                      Test ETTN üret
                    </button>
                  </div>
                </div>
                <div className="field">
                  <label>Fatura bağlantısı (isteğe bağlı)</label>
                  <input value={invoiceUrl} onChange={(e) => setInvoiceUrl(e.target.value)} placeholder="https://..." />
                </div>
                <button
                  className="btn btn-primary"
                  disabled={busy || !ettn}
                  onClick={() =>
                    act(
                      () => api(`/seller/orders/${o.id}/invoice`, { body: { ettn, ...(invoiceUrl ? { url: invoiceUrl } : {}) } }),
                      "Fatura eklendi.",
                    )
                  }
                >
                  Faturayı kaydet
                </button>
              </div>
            )
          )}

          {/* 2) Kargo */}
          {o.status === "PAID_HELD" && (
            <div className="card stack">
              <div>
                <h3 style={{ margin: 0 }}>2. Kargoya verin</h3>
                {!o.invoiceEttn && <p className="subtle">Önce faturayı ekleyin.</p>}
              </div>
              <div className="field">
                <label>Gönderim şekli</label>
                <select value={carrierCode} onChange={(e) => setCarrierCode(e.target.value)}>
                  {CARRIERS.map((c) => (
                    <option key={c.code} value={c.code}>
                      {c.name}
                      {c.platformContracted ? " (anlaşmalı)" : ""}
                    </option>
                  ))}
                </select>
              </div>
              {carrier.mode === "PARCEL" ? (
                <div className="field">
                  <label>Takip numarası</label>
                  <input className="num" value={tracking} onChange={(e) => setTracking(e.target.value.trim())} placeholder="Örn. 1234567890" />
                  <div className="subtle">Teslim bilgisi kargo firmasından otomatik alınır.</div>
                </div>
              ) : (
                <>
                  <div className="field">
                    <label>{carrier.mode === "AMBAR" ? "Ambar fişi fotoğrafı (bağlantı)" : "Yükleme fotoğrafı (bağlantı)"}</label>
                    <input value={proofUrl} onChange={(e) => setProofUrl(e.target.value.trim())} placeholder="https://..." />
                  </div>
                  <div className="alert alert-info">
                    Teslimde alıcıdan 6 haneli teslimat kodunu alıp bu sayfaya girmeniz gerekir.
                  </div>
                </>
              )}
              <button
                className="btn btn-primary"
                disabled={busy || !o.invoiceEttn || (carrier.mode === "PARCEL" ? !tracking : !proofUrl)}
                onClick={() =>
                  act(
                    () =>
                      api(`/seller/orders/${o.id}/ship`, {
                        body:
                          carrier.mode === "PARCEL"
                            ? { carrierCode, trackingNumber: tracking }
                            : { carrierCode, proofPhotoUrl: proofUrl },
                      }),
                    "Sipariş kargoya verildi olarak işaretlendi.",
                  )
                }
              >
                Kargoya verildi olarak işaretle
              </button>
            </div>
          )}

          {o.shipment && (
            <div className="card stack">
              <h3 style={{ margin: 0 }}>Gönderi</h3>
              <p>
                {shipCarrier?.name ?? o.shipment.carrierCode}
                {o.shipment.trackingNumber && (
                  <>
                    {" "}
                    · Takip no: <strong className="num">{o.shipment.trackingNumber}</strong>
                  </>
                )}
              </p>
              {o.shipment.proofPhotoUrl && (
                <a href={o.shipment.proofPhotoUrl} target="_blank" rel="noreferrer" style={{ color: "var(--copper)" }}>
                  Ambar fişini aç
                </a>
              )}
              {o.shipment.deliveryEvidence && (
                <p className="subtle">Teslim: {EVIDENCE_LABELS[o.shipment.deliveryEvidence] ?? o.shipment.deliveryEvidence}</p>
              )}

              {o.status === "SHIPPED" && !isParcel && (
                <div className="stack">
                  <div className="field">
                    <label>Alıcının teslimat kodu</label>
                    <input
                      className="num"
                      inputMode="numeric"
                      maxLength={6}
                      value={pin}
                      onChange={(e) => setPin(e.target.value.replace(/\D/g, ""))}
                      placeholder="6 hane"
                    />
                  </div>
                  <button
                    className="btn btn-ok"
                    disabled={busy || pin.length !== 6}
                    onClick={() => act(() => api(`/seller/orders/${o.id}/deliver-with-pin`, { body: { pin } }), "Teslimat kodla doğrulandı.")}
                  >
                    Kodla teslim et
                  </button>
                </div>
              )}

              {o.status === "SHIPPED" && isParcel && (
                <div className="card-flat card stack">
                  <div className="row-between">
                    <span className="badge badge-warn">Simülasyon</span>
                    <span className="subtle">Yalnızca geliştirme ortamı</span>
                  </div>
                  <p className="subtle">Kargo firmasından “teslim edildi” bildirimi gelmiş gibi yapar.</p>
                  <button
                    className="btn btn-sm"
                    disabled={busy}
                    onClick={() => act(() => api(`/dev/carrier/deliver/${o.id}`, { method: "POST" }), "Teslim simüle edildi.")}
                  >
                    Teslim edildi (simülasyon)
                  </button>
                </div>
              )}
            </div>
          )}

          {o.status === "DELIVERED" && o.autoAcceptAt && (
            <div className="alert alert-info">
              Alıcı itiraz etmezse {new Date(o.autoAcceptAt).toLocaleString("tr-TR")} tarihinde ödeme size aktarılır.
            </div>
          )}

          {o.status === "PAID_HELD" && (
            <div className="card stack">
              {!showCancel ? (
                <button className="btn btn-ghost btn-sm" onClick={() => setShowCancel(true)}>
                  Siparişi iptal et…
                </button>
              ) : (
                <>
                  <div className="alert alert-warn">İptal edilen siparişin tutarı alıcıya tamamen iade edilir, stok geri eklenir.</div>
                  <div className="field">
                    <label>İptal nedeni</label>
                    <input value={cancelReason} onChange={(e) => setCancelReason(e.target.value)} placeholder="Örn. Stok tükendi" />
                  </div>
                  <div className="row">
                    <button
                      className="btn btn-primary"
                      disabled={busy || cancelReason.trim().length < 3}
                      onClick={() =>
                        act(() => api(`/seller/orders/${o.id}/cancel`, { body: { reason: cancelReason.trim() } }), "Sipariş iptal edildi.")
                      }
                    >
                      İptal et ve iade başlat
                    </button>
                    <button className="btn btn-ghost" onClick={() => setShowCancel(false)}>
                      Vazgeç
                    </button>
                  </div>
                </>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export default function SellerOrderDetailPage() {
  return (
    <RequireRole roles={["SELLER"]}>
      <Detail />
    </RequireRole>
  );
}
