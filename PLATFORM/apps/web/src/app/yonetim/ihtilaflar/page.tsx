"use client";

import { DISPUTE_REASON_LABELS, formatTL, tlToKurus, type DisputeReason, type OrderStatus } from "@tedarikhub/shared";
import { useCallback, useEffect, useState } from "react";
import { agoText, fmtDateTime, fmtDay, OpsHeader, useOps } from "@/components/ops/shell";
import { ErrorBox, StatusBadge } from "@/components/ui";
import { api, errMsg } from "@/lib/api";

interface DisputeRow {
  dispute: {
    id: string;
    reason: DisputeReason;
    description: string;
    unboxingVideoUrl: string;
    claimedGross: number;
    createdAt: string;
    openedBy: string | null;
  };
  order: { id: string; orderNo: string; status: OrderStatus; gross: number; method: string; createdAt: string; deliveredAt: string | null };
  buyer: string;
  seller: string;
  items: { title: string; color: string | null; packs: number; pieces: number; gross: number }[];
  shipment: { carrierCode: string; trackingNumber: string; shippedAt: string | null; deliveredAt: string | null } | null;
}

const parseTL = (s: string) => tlToKurus(Number(s.replace(/\./g, "").replace(",", ".")) || 0);
const kurusToInput = (k: number) => String(k / 100).replace(".", ",");

function DisputeCard({ r, onDone }: { r: DisputeRow; onDone: (msg: string) => void }) {
  const [refundTL, setRefundTL] = useState("");
  const [note, setNote] = useState("");
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const refundGross = parseTL(refundTL);
  const over = refundGross > r.dispute.claimedGross;
  const ready = !over && note.trim().length >= 3;

  const resolve = async () => {
    setBusy(true);
    setError(null);
    try {
      await api(`/admin/disputes/${r.order.id}/resolve`, { body: { refundGross, note: note.trim() } });
      onDone(
        refundGross > 0
          ? `${r.order.orderNo}: alıcıya ${formatTL(refundGross)} iade edildi, kalan tutar satıcıya aktarıldı.`
          : `${r.order.orderNo}: iadesiz kapatıldı, tutarın tamamı satıcıya aktarıldı.`,
      );
    } catch (e) {
      setError(errMsg(e));
      setConfirming(false);
    } finally {
      setBusy(false);
    }
  };

  const preset = (k: number) => {
    setRefundTL(k ? kurusToInput(k) : "0");
    setConfirming(false);
  };

  return (
    <article className="card stack ops-case">
      <div className="row-between" style={{ alignItems: "flex-start" }}>
        <div>
          <strong className="num">{r.order.orderNo}</strong>
          <div className="subtle">
            {r.buyer} → {r.seller}
          </div>
        </div>
        <div className="row" style={{ gap: 6 }}>
          <span className="badge badge-danger">{DISPUTE_REASON_LABELS[r.dispute.reason]}</span>
          <StatusBadge status={r.order.status} />
        </div>
      </div>

      <div className="ops-case-grid">
        <div className="stack" style={{ gap: 10 }}>
          <div>
            <h3 className="ops-h3">Alıcının itirazı</h3>
            <p style={{ margin: 0 }}>{r.dispute.description}</p>
            <div className="subtle" style={{ marginTop: 6 }}>
              {r.dispute.openedBy ?? "Alıcı"} · {fmtDateTime(r.dispute.createdAt)} ({agoText(r.dispute.createdAt)})
            </div>
          </div>
          <a href={r.dispute.unboxingVideoUrl} target="_blank" rel="noreferrer" className="link-btn">
            Kutu açılış videosunu izle ↗
          </a>
        </div>
        <dl className="ops-dl">
          <dt>Sipariş</dt>
          <dd>
            {fmtDay(r.order.createdAt)} · <span className="num">{formatTL(r.order.gross)}</span>
          </dd>
          <dt>Kargo</dt>
          <dd>
            {r.shipment ? (
              <>
                {r.shipment.carrierCode} <span className="mono">{r.shipment.trackingNumber}</span>
                {r.shipment.deliveredAt ? ` · teslim ${fmtDay(r.shipment.deliveredAt)}` : r.shipment.shippedAt ? ` · yolda (${fmtDay(r.shipment.shippedAt)})` : ""}
              </>
            ) : (
              "Kargo kaydı yok"
            )}
          </dd>
          <dt>İtiraz tutarı</dt>
          <dd>
            <strong className="num">{formatTL(r.dispute.claimedGross)}</strong> blokede
          </dd>
        </dl>
      </div>

      {r.items.length > 0 && (
        <div>
          <h3 className="ops-h3">Siparişteki ürünler</h3>
          <ul className="ops-items">
            {r.items.map((i, k) => (
              <li key={k}>
                <span>
                  {i.title}
                  {i.color ? ` · ${i.color}` : ""}
                </span>
                <span className="subtle num">
                  {i.packs} seri ({i.pieces} adet) · {formatTL(i.gross)}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="ops-decision stack">
        <h3 className="ops-h3">Karar</h3>
        <div className="chips">
          <button type="button" className={`chip ${refundTL !== "" && refundGross === 0 ? "active" : ""}`} onClick={() => preset(0)}>
            Satıcı haklı, iade yok
          </button>
          <button type="button" className={`chip ${refundGross === Math.round(r.dispute.claimedGross / 2) ? "active" : ""}`} onClick={() => preset(Math.round(r.dispute.claimedGross / 2))}>
            Yarı yarıya
          </button>
          <button type="button" className={`chip ${refundGross === r.dispute.claimedGross ? "active" : ""}`} onClick={() => preset(r.dispute.claimedGross)}>
            Alıcı haklı, tamamı iade
          </button>
        </div>
        <div className="grid-2">
          <div className="field">
            <label>Alıcıya iade (TL)</label>
            <input
              inputMode="decimal"
              value={refundTL}
              onChange={(e) => {
                setRefundTL(e.target.value);
                setConfirming(false);
              }}
              placeholder={`0 ile ${formatTL(r.dispute.claimedGross)} arası`}
            />
            {over && <span className="ops-field-err">İade, itiraz tutarı olan {formatTL(r.dispute.claimedGross)} tutarını aşamaz.</span>}
          </div>
          <div className="field">
            <label>Karar notu (iki tarafa da gösterilir)</label>
            <input
              value={note}
              onChange={(e) => {
                setNote(e.target.value);
                setConfirming(false);
              }}
              placeholder="Örn. Videoda 2 seri eksik görülüyor"
            />
          </div>
        </div>
        {refundTL !== "" && !over && (
          <div className="ops-preview">
            {refundGross > 0 ? (
              <>
                Alıcıya <strong className="num">{formatTL(refundGross)}</strong> iade edilir. Bloke tutarın kalanı komisyon düşülerek satıcıya aktarılır ve sipariş tamamlanır.
              </>
            ) : (
              <>Alıcıya iade yapılmaz. Bloke tutarın tamamı komisyon düşülerek satıcıya aktarılır ve sipariş tamamlanır.</>
            )}
          </div>
        )}
        {!confirming ? (
          <div className="row" style={{ flexWrap: "wrap" }}>
            <button className="btn btn-primary btn-sm" disabled={!ready || refundTL === ""} onClick={() => setConfirming(true)}>
              Kararı gözden geçir
            </button>
            {refundTL !== "" && note.trim().length < 3 && <span className="subtle">Karar notu yazın.</span>}
          </div>
        ) : (
          <div className="ops-confirm row" style={{ flexWrap: "wrap" }}>
            <span>Para hareketi geri alınamaz. Emin misiniz?</span>
            <button className="btn btn-primary btn-sm" disabled={busy} onClick={resolve}>
              {busy ? "Uygulanıyor…" : refundGross > 0 ? `${formatTL(refundGross)} iade et ve kapat` : "İadesiz kapat"}
            </button>
            <button className="btn btn-ghost btn-sm" onClick={() => setConfirming(false)}>
              Vazgeç
            </button>
          </div>
        )}
        <ErrorBox error={error} />
      </div>
    </article>
  );
}

export default function Disputes() {
  const { refresh } = useOps();
  const [rows, setRows] = useState<DisputeRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const load = useCallback(() => {
    api<DisputeRow[]>("/admin/disputes")
      .then(setRows)
      .catch((e) => setError(errMsg(e)));
  }, []);
  useEffect(load, [load]);

  return (
    <div className="stack-lg">
      <OpsHeader
        title="İhtilaflar"
        lead="Alıcının itirazı, kutu açılış videosu, kargo ve ürünler bir arada. Karar verilene kadar itiraz tutarı blokede bekler."
      />
      {done && <div className="alert alert-ok">{done}</div>}
      <ErrorBox error={error} />
      {!rows && !error && <div className="card empty">Yükleniyor…</div>}
      {rows && rows.length === 0 && <div className="card empty">Açık ihtilaf yok.</div>}
      {rows?.map((r) => (
        <DisputeCard
          key={r.dispute.id}
          r={r}
          onDone={(msg) => {
            setDone(msg);
            load();
            refresh();
          }}
        />
      ))}
    </div>
  );
}
