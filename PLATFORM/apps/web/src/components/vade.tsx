"use client";

/**
 * Vadeli alım teklifi (pilot): sepet için limit, açık vadeler ve satıcı başına karar. Karar sipariş risk skoruna bağlı:
 * yüksek riskli sipariş peşin, orta riskli en fazla 30 gün. Alıcı "Vadeli öde"yi seçerse sepet bu vadeyle oluşturulur:
 * vadeye alınan kısmı finansman ortağı öder, kalanı alıcı seçtiği yöntemle hemen öder.
 */
import { CONSENTS, formatTL } from "@tedarikhub/shared";
import { useEffect, useState } from "react";
import { api, errMsg } from "@/lib/api";
import { PartnerTag } from "@/lib/partners";

type Level = "dusuk" | "orta" | "yuksek";
interface VadeOffer {
  eligible: boolean;
  blocker?: string;
  limit: number;
  available: number;
  outstanding: number;
  amount: number;
  financed: number;
  payNow: number;
  maxDays: number;
  terms: { days: number; available: boolean; reason?: string; fee: number; dueTotal: number; dueDate: string }[];
  orders: { sellerId: string; sellerName: string; gross: number; risk: { probability: number; level: Level; levelLabel: string; baseRate: number; actions: string[] }; decision: "vade" | "kisa_vade" | "pesin"; reason: string }[];
  limitReasons: { text: string; effect: "artirir" | "azaltir" | "bilgi" }[];
  monthlyRate: number;
  note: string;
  operator?: OperatorTrust;
}

/** Operatör güven profili (API: modules/operator/trust.ts) */
interface OperatorTrust {
  level: "guclu" | "orta" | "yok";
  factor: number;
  consent: boolean;
  phone: string | null;
  next: "rıza" | "telefon" | "dogrula" | null;
  checks: { label: string; ok: boolean | null; text: string }[];
  /** Platform geçmişi ince mi (değilse sinyal limiti değiştirmez) */
  appliesToLimit: boolean;
  /** Güçlü sinyalde başlangıç limiti */
  strongLimit: number;
}

const BADGE: Record<Level, string> = { yuksek: "badge-danger", orta: "badge-warn", dusuk: "badge-ok" };
const DECISION: Record<VadeOffer["orders"][number]["decision"], string> = { vade: "Vadeye alınır", kisa_vade: "En fazla 30 gün", pesin: "Peşin ödenir" };
const date = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString("tr-TR", { day: "numeric", month: "long", year: "numeric" });

/** Sepette seçilen vade: sipariş bu değerlerle oluşturulur */
export interface VadeChoice {
  days: number;
  financed: number;
  fee: number;
  dueTotal: number;
  dueDate: string;
  payNow: number;
}

export function VadeOfferCard({ items, onChange }: { items: { variantId: string; packs: number }[]; onChange?: (c: VadeChoice | null) => void }) {
  const [o, setO] = useState<VadeOffer | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [days, setDays] = useState<number | null>(null);
  const [on, setOn] = useState(false);
  /** Operatör doğrulamasından sonra teklifi yeniden çekmek için */
  const [nonce, setNonce] = useState(0);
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
  }, [key, nonce]);

  const term = o?.terms.find((t) => t.days === days && t.available);
  const active = !!(o?.eligible && on && term);
  useEffect(() => {
    onChange?.(active && o && term ? { days: term.days, financed: o.financed, fee: term.fee, dueTotal: term.dueTotal, dueDate: term.dueDate, payNow: o.payNow } : null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, term?.days, term?.fee, o?.financed, o?.payNow]);

  if (error) return null; // sepet hatası zaten ödeme kartında gösteriliyor
  if (!o) return null;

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
        <label className={`option vade-toggle ${on ? "selected" : ""}`}>
          <input type="checkbox" checked={on} onChange={(e) => setOn(e.target.checked)} />
          <span style={{ flex: 1 }}>
            <strong>Bu siparişi vadeli öde</strong>
            <div className="subtle">
              Vadeye alınan kısmı finansman ortağı<PartnerTag kind="financing" /> satıcıya şimdi öder, siz seçtiğiniz gün ortağa ödersiniz. Erken öderseniz vade farkı azalır.
            </div>
          </span>
        </label>
      )}

      {o.eligible && on && (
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
      {active && term && (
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

      {o.operator && o.operator.appliesToLimit && (o.eligible || o.operator.level !== "yok") && (
        <OperatorBox t={o.operator} onDone={() => setNonce((n) => n + 1)} />
      )}

      {o.limitReasons.length > 0 && (
        <>
          <div className="eyebrow vade-sub">
            Limitiniz <span className="num">{formatTL(o.limit)}</span>
            {o.outstanding > 0 && (
              <>
                {" "}
                · kullanılabilir <span className="num">{formatTL(o.available)}</span>
              </>
            )}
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

/**
 * Kredi geçmişi olmayan alıcı için: operatör numarayı doğrular, hattın süresini, türünü ve sahibini evet/hayır söyler.
 * Açık rıza ister (operator_kredi); rıza burada, ne için olduğu yazılarak alınır ve Gizlilik ve izinler'den geri alınabilir.
 */
function OperatorBox({ t, onDone }: { t: OperatorTrust; onDone: () => void }) {
  const [agree, setAgree] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  async function verify(withConsent: boolean) {
    setBusy(true);
    setMsg(null);
    try {
      if (withConsent) await api("/account/consents", { method: "PUT", body: { kind: "operator_kredi", granted: true, channel: "ayarlar" } });
      const r = await api<{ ok: boolean; reason: string | null }>("/vade/operator/dogrula", { method: "POST" });
      if (!r.ok) setMsg(r.reason ?? "Numara doğrulanamadı");
      onDone();
    } catch (e) {
      setMsg(errMsg(e));
    } finally {
      setBusy(false);
    }
  }

  const strong = t.level === "guclu";
  return (
    <div className={`vade-op ${strong ? "ok" : ""}`}>
      <div className="row-between" style={{ gap: 8 }}>
        <strong>Operatör sinyali</strong>
        <span className={`badge ${strong ? "badge-ok" : t.level === "orta" ? "badge-brand" : ""}`}>
          {strong ? "Güçlü" : t.level === "orta" ? "Orta" : t.consent ? "Doğrulanmadı" : "Kapalı"}
        </span>
      </div>
      {t.next === "rıza" && (
        <>
          <p className="subtle" style={{ margin: "4px 0 8px" }}>
            Platformda sipariş geçmişiniz henüz yok. Operatörünüz numaranızı doğrular ve hattınızın yıllardır sizde olduğunu söylerse başlangıç limitiniz{" "}
            <span className="num">{formatTL(t.strongLimit)}</span> olabilir. Operatörden yalnızca evet/hayır cevapları alınır.
          </p>
          <label style={{ display: "flex", gap: 8, alignItems: "flex-start", cursor: "pointer" }}>
            <input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} style={{ width: "auto", flex: "none", marginTop: 3 }} />
            <span className="subtle">
              {CONSENTS.operator_kredi.label}{" "}
              <a href="/yasal/acik-riza" target="_blank" rel="noreferrer">
                Açık Rıza Metni
              </a>
            </span>
          </label>
          <button className="btn btn-primary btn-sm" style={{ marginTop: 8 }} disabled={!agree || busy} onClick={() => verify(true)}>
            {busy ? "Operatöre soruluyor…" : "Rıza ver ve numaramı doğrula"}
          </button>
        </>
      )}
      {t.next === "telefon" && <p className="subtle" style={{ margin: "4px 0 0" }}>Firma bilgilerinize yetkilinin cep telefonunu ekleyin; operatör sinyali o numarayla çalışır.</p>}
      {t.consent && t.checks.length > 0 && (
        <ul className="vade-op-checks">
          {t.checks.map((c) => (
            <li key={c.label} className={c.ok === true ? "ok" : c.ok === false ? "no" : ""}>
              <span>{c.label}</span> {c.text}
            </li>
          ))}
        </ul>
      )}
      {t.next === "dogrula" && (
        <button className="btn btn-primary btn-sm" disabled={busy} onClick={() => verify(false)}>
          {busy ? "Operatöre soruluyor…" : `Numaramı operatörle doğrula${t.phone ? ` (${t.phone})` : ""}`}
        </button>
      )}
      {t.consent && (
        <p className="subtle" style={{ margin: "6px 0 0", fontSize: 12 }}>
          Gerçekte doğrulama telefonunuzun mobil verisiyle, SMS kodu olmadan yapılır; bu demoda operatör yanıtı simüle edilir. Rızanızı Gizlilik ve izinler&apos;den geri alabilirsiniz.
        </p>
      )}
      {msg && <div className="alert alert-warn" style={{ marginTop: 8 }}>{msg}</div>}
    </div>
  );
}
