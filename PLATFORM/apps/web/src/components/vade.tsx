"use client";

/**
 * Vadeli alım teklifi (pilot): sepet için limit, açık vadeler ve satıcı başına karar. Karar sipariş risk skoruna bağlı:
 * yüksek riskli sipariş peşin, orta riskli en fazla 30 gün. Bu kart yalnızca teklifi gösterir; ödeme bu yöntemle henüz alınmaz.
 */
import { formatTL } from "@tedarikhub/shared";
import { useEffect, useState } from "react";
import { api, errMsg } from "@/lib/api";

type Level = "dusuk" | "orta" | "yuksek";
interface VadeOffer {
  eligible: boolean;
  blocker?: string;
  limit: number;
  amount: number;
  financed: number;
  payNow: number;
  maxDays: number;
  terms: { days: number; available: boolean; reason?: string; fee: number; dueTotal: number; dueDate: string }[];
  orders: { sellerId: string; sellerName: string; gross: number; risk: { probability: number; level: Level; levelLabel: string; baseRate: number; actions: string[] }; decision: "vade" | "kisa_vade" | "pesin"; reason: string }[];
  limitReasons: { text: string; effect: "artirir" | "azaltir" | "bilgi" }[];
  monthlyRate: number;
  note: string;
}

const BADGE: Record<Level, string> = { yuksek: "badge-danger", orta: "badge-warn", dusuk: "badge-ok" };
const DECISION: Record<VadeOffer["orders"][number]["decision"], string> = { vade: "Vadeye alınır", kisa_vade: "En fazla 30 gün", pesin: "Peşin ödenir" };
const date = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString("tr-TR", { day: "numeric", month: "long", year: "numeric" });

export function VadeOfferCard({ items }: { items: { variantId: string; packs: number }[] }) {
  const [o, setO] = useState<VadeOffer | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [days, setDays] = useState<number | null>(null);
  const key = JSON.stringify(items);

  useEffect(() => {
    if (items.length === 0) return;
    let live = true;
    const t = setTimeout(() => {
      api<VadeOffer>("/vade/teklif", { body: { items } })
        .then((r) => {
          if (!live) return;
          setO(r);
          setError(null);
          setDays((d) => (d && r.terms.find((x) => x.days === d)?.available ? d : (r.terms.find((x) => x.available)?.days ?? null)));
        })
        .catch((e) => live && (setO(null), setError(errMsg(e))));
    }, 300);
    return () => {
      live = false;
      clearTimeout(t);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  if (error) return null; // sepet hatası zaten ödeme kartında gösteriliyor
  if (!o) return null;
  const term = o.terms.find((t) => t.days === days);

  return (
    <div className="card vade-card">
      <div className="row-between">
        <h3 style={{ margin: 0 }}>Vadeli alım</h3>
        <span className="badge badge-info">Pilot</span>
      </div>

      {o.eligible ? (
        <p className="vade-head">
          <strong className="num">{formatTL(o.financed)}</strong> için {o.maxDays} güne kadar vade açılabilir.
          {o.payNow > 0 && (
            <>
              {" "}
              Kalan <span className="num">{formatTL(o.payNow)}</span> peşin ödenir.
            </>
          )}
        </p>
      ) : (
        <p className="vade-head">{o.blocker ?? "Bu sepette vadeye alınabilecek sipariş yok."}</p>
      )}

      {o.eligible && (
        <div className="vade-terms" role="radiogroup" aria-label="Vade">
          {o.terms.map((t) => (
            <label key={t.days} className={`option ${t.days === days ? "selected" : ""} ${t.available ? "" : "disabled"}`}>
              <input type="radio" disabled={!t.available} checked={t.days === days} onChange={() => setDays(t.days)} />
              <span style={{ flex: 1 }}>
                <strong>{t.days} gün</strong>
                {t.available ? (
                  <div className="subtle">
                    Son ödeme {date(t.dueDate)} · vade farkı <span className="num">{formatTL(t.fee)}</span>
                  </div>
                ) : (
                  <div className="subtle">{t.reason}</div>
                )}
              </span>
              {t.available && <span className="num">{formatTL(t.dueTotal)}</span>}
            </label>
          ))}
        </div>
      )}
      {term && (
        <div className="subtle">
          {term.days} gün sonra ödenecek: <span className="num">{formatTL(term.dueTotal)}</span> ({formatTL(o.financed)} + vade farkı {formatTL(term.fee)}).
        </div>
      )}

      <div className="eyebrow vade-sub">Satıcı başına karar · sipariş riskine göre</div>
      <ul className="vade-orders">
        {o.orders.map((x) => (
          <li key={x.sellerId}>
            <div className="row-between" style={{ gap: 8, flexWrap: "wrap" }}>
              <strong>{x.sellerName}</strong>
              <span className="row" style={{ gap: 6 }}>
                <span className={`badge ${BADGE[x.risk.level]}`}>
                  {x.risk.levelLabel} risk · %{Math.round(x.risk.probability * 100)}
                </span>
                <span className={`badge ${x.decision === "pesin" ? "badge-danger" : x.decision === "kisa_vade" ? "badge-warn" : "badge-ok"}`}>{DECISION[x.decision]}</span>
              </span>
            </div>
            <div className="subtle">
              <span className="num">{formatTL(x.gross)}</span> · {x.reason}
            </div>
            {x.decision !== "vade" && x.risk.actions.length > 0 && (
              <ul className="mt-tips" style={{ marginTop: 6 }}>
                {x.risk.actions.map((a) => (
                  <li key={a}>{a}</li>
                ))}
              </ul>
            )}
          </li>
        ))}
      </ul>

      {o.limitReasons.length > 0 && (
        <>
          <div className="eyebrow vade-sub">
            Limitiniz <span className="num">{formatTL(o.limit)}</span>
          </div>
          <ul className="vade-reasons">
            {o.limitReasons.map((r) => (
              <li key={r.text} className={r.effect}>
                {r.text}
              </li>
            ))}
          </ul>
        </>
      )}
      <p className="subtle risk-note">{o.note}</p>
    </div>
  );
}
