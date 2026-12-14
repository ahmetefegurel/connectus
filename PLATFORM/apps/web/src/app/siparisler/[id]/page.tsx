"use client";

import {
  CARRIERS,
  DISPUTE_REASON_LABELS,
  DISPUTE_REASONS,
  formatTL,
  tlToKurus,
  type DisputeReason,
  type OrderStatus,
} from "@tedarikhub/shared";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { ErrorBox, RequireBuyer, StatusBadge } from "@/components/ui";
import { api, errMsg } from "@/lib/api";

interface Order {
  id: string;
  orderNo: string;
  status: OrderStatus;
  net: number;
  vat: number;
  gross: number;
  method: string;
  deliveryPin?: string;
  acceptanceHours: number | null;
  autoAcceptAt: string | null;
  invoiceEttn: string | null;
  createdAt: string;
  paidAt: string | null;
  shippedAt: string | null;
  deliveredAt: string | null;
  completedAt: string | null;
  shippingAddress: { fullName: string; city: string; district: string; line: string } | null;
  items: { id: string; titleSnapshot: string; color: string; packs: number; pieces: number; unitPrice: number; gross: number }[];
  shipment: { carrierCode: string; mode: string; trackingNumber: string | null; platformContracted: boolean } | null;
  dispute: { reason: DisputeReason; status: string; claimedGross: number; refundGross: number; resolutionNote: string | null } | null;
  seller: { legalName: string; city: string };
  vade: { termDays: number; financed: number; reduced: number; dueDate: string | null; status: string; statusLabel: string } | null;
}

const STEPS: { key: keyof Order; label: string }[] = [
  { key: "paidAt", label: "Ödendi" },
  { key: "shippedAt", label: "Kargoda" },
  { key: "deliveredAt", label: "Teslim edildi" },
  { key: "completedAt", label: "Tamamlandı" },
];

function Detail() {
  const { id } = useParams<{ id: string }>();
  const [o, setO] = useState<Order | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [showDispute, setShowDispute] = useState(false);
  const [d, setD] = useState({ reason: "MISSING" as DisputeReason, description: "", unboxingVideoUrl: "", amountTL: "" });
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => api<Order>(`/orders/${id}`).then(setO).catch((e) => setError(errMsg(e))), [id]);
  useEffect(() => {
    void load();
  }, [load]);

  if (!o) return error ? <ErrorBox error={error} /> : <div className="empty">Yükleniyor…</div>;

  const act = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
      await load();
      setShowDispute(false);
    } catch (e) {
      setError(errMsg(e));
    } finally {
      setBusy(false);
    }
  };

  const carrier = o.shipment && CARRIERS.find((c) => c.code === o.shipment!.carrierCode);
  const canAct = o.status === "SHIPPED" || o.status === "DELIVERED";
  const hoursLeft = o.autoAcceptAt ? Math.max(0, Math.round((new Date(o.autoAcceptAt).getTime() - Date.now()) / 3_600_000)) : null;

  return (
    <div className="layout-detail">
      <div className="stack">
        <div className="row-between">
          <h1 style={{ margin: 0 }}>Sipariş {o.orderNo}</h1>
          <StatusBadge status={o.status} />
        </div>
        {o.status !== "CANCELLED" && (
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
          <h3>{o.seller.legalName}</h3>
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
            <span className="muted">KDV hariç {formatTL(o.net)} · KDV {formatTL(o.vat)}</span>
            <span className="price num">{formatTL(o.gross)}</span>
          </div>
          {o.vade && (
            <div className="vade-order-note">
              <span>
                <strong className="num">{formatTL(o.vade.financed)}</strong> vadeli alındı · {o.vade.termDays} gün
                {o.vade.dueDate && <> · son ödeme {new Date(o.vade.dueDate).toLocaleDateString("tr-TR", { day: "numeric", month: "long" })}</>}
                {o.vade.reduced > 0 && <> · iadeyle {formatTL(o.vade.reduced)} düştü</>}
              </span>
              <Link href="/hesabim/vadeler">{o.vade.statusLabel} →</Link>
            </div>
          )}
        </div>

        {o.dispute && (
          <div className={`alert ${o.dispute.status === "OPEN" ? "alert-warn" : "alert-info"}`}>
            <strong>İtiraz: {DISPUTE_REASON_LABELS[o.dispute.reason]}</strong> — {formatTL(o.dispute.claimedGross)} blokede.{" "}
            {o.dispute.status === "OPEN"
              ? "Operasyon ekibimiz videoyu ve kargo tartı bilgisini inceliyor. Kalan tutar satıcıya aktarıldı."
              : `Sonuç: ${formatTL(o.dispute.refundGross)} iade edildi. ${o.dispute.resolutionNote ?? ""}`}
          </div>
        )}
      </div>

      <div className="stack">
        {o.shipment && (
          <div className="card">
            <h3>Gönderi</h3>
            <p>
              {carrier?.name ?? o.shipment.carrierCode}
              {o.shipment.trackingNumber && (
                <>
                  {" "}
                  · Takip no: <strong className="num">{o.shipment.trackingNumber}</strong>
                </>
              )}
            </p>
            {o.shipment.mode !== "PARCEL" && o.deliveryPin && o.status === "SHIPPED" && (
              <div className="alert alert-info">
                Teslim alırken bu kodu ambar görevlisine / satıcıya verin:
                <div className="pin">{o.deliveryPin}</div>
                Kodu malı kontrol etmeden vermeyin.
              </div>
            )}
          </div>
        )}

        {o.shippingAddress && (
          <div className="card">
            <h3>Teslimat adresi</h3>
            <p className="muted">
              {o.shippingAddress.fullName}
              <br />
              {o.shippingAddress.line}
              <br />
              {o.shippingAddress.district} / {o.shippingAddress.city}
            </p>
          </div>
        )}

        {o.invoiceEttn && (
          <div className="card">
            <h3>Fatura</h3>
            <p className="subtle">ETTN: {o.invoiceEttn}</p>
          </div>
        )}

        {canAct && !o.dispute && (
          <div className="card stack">
            <h3 style={{ margin: 0 }}>Teslimatı onaylayın</h3>
            {o.status === "DELIVERED" && hoursLeft !== null && (
              <p className="muted">
                Bir işlem yapmazsanız <strong>{hoursLeft} saat</strong> sonra sipariş otomatik onaylanır ve ödeme satıcıya aktarılır.
              </p>
            )}
            <button className="btn btn-ok btn-block" disabled={busy} onClick={() => act(() => api(`/orders/${o.id}/confirm`, { method: "POST" }))}>
              Malı eksiksiz teslim aldım
            </button>
            <button className="btn btn-block" onClick={() => setShowDispute((s) => !s)}>
              Sorun bildir (eksik / yanlış / ayıplı)
            </button>

            {showDispute && (
              <div className="stack">
                <div className="alert alert-warn">
                  B2B alımlarda “beğenmedim / satamadım” iadesi yoktur. Yalnızca eksik, yanlış veya ayıplı ürün için, koli/çuval
                  açılışının <strong>kesintisiz tek parça videosuyla</strong> itiraz açabilirsiniz. Yalnızca itiraz ettiğiniz tutar
                  blokede kalır.
                </div>
                <div className="field">
                  <label>Sorun</label>
                  <select value={d.reason} onChange={(e) => setD({ ...d, reason: e.target.value as DisputeReason })}>
                    {DISPUTE_REASONS.map((r) => (
                      <option key={r} value={r}>
                        {DISPUTE_REASON_LABELS[r]}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="field">
                  <label>Açıklama</label>
                  <textarea rows={3} value={d.description} onChange={(e) => setD({ ...d, description: e.target.value })} placeholder="Örn. Siyah 10 serinin 2’sinde XL beden eksik" />
                </div>
                <div className="field">
                  <label>Açılış videosu bağlantısı</label>
                  {/* TODO(Faz 1): doğrudan video yükleme (nesne depolama + imzalı URL) */}
                  <input value={d.unboxingVideoUrl} onChange={(e) => setD({ ...d, unboxingVideoUrl: e.target.value })} placeholder="https://..." />
                </div>
                <div className="field">
                  <label>İtiraz edilen tutar (TL, KDV dahil, en fazla {formatTL(o.gross)})</label>
                  <input inputMode="decimal" value={d.amountTL} onChange={(e) => setD({ ...d, amountTL: e.target.value })} />
                </div>
                <button
                  className="btn btn-primary"
                  disabled={busy}
                  onClick={() =>
                    act(() =>
                      api(`/orders/${o.id}/dispute`, {
                        body: {
                          reason: d.reason,
                          description: d.description,
                          unboxingVideoUrl: d.unboxingVideoUrl,
                          claimedGross: tlToKurus(Number(d.amountTL.replace(/\./g, "").replace(",", ".")) || 0),
                        },
                      }),
                    )
                  }
                >
                  İtirazı gönder
                </button>
              </div>
            )}
          </div>
        )}
        <ErrorBox error={error} />
      </div>
    </div>
  );
}

export default function OrderDetailPage() {
  return (
    <RequireBuyer>
      <Detail />
    </RequireBuyer>
  );
}
