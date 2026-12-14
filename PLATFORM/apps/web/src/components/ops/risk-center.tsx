"use client";

import { DISPUTE_REASON_LABELS, formatTL, type DisputeReason, type OrderStatus } from "@tedarikhub/shared";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { ErrorBox, StatusBadge } from "@/components/ui";
import { api, errMsg } from "@/lib/api";

/** Risk merkezi: açık siparişlerin riski, dikkat isteyen satıcılar, alıcıların vade limiti, modelin isabeti */
type Level = "dusuk" | "orta" | "yuksek";
interface RcOrder {
  id: string;
  orderNo: string;
  status: OrderStatus;
  buyer: string;
  seller: string;
  gross: number;
  ageDays: number;
  mainItem: string;
  chatUsed: boolean;
  risk: { probability: number; iade: number; gecikme: number; level: Level; levelLabel: string; reasons: string[]; action: string | null };
  dispute: { reason: DisputeReason; claimedGross: number; openDays: number } | null;
  line: { side: "alici" | "satici"; level: "yuksek" | "dikkat"; text: string } | null;
}
interface RcLine {
  orgId: string;
  org: string;
  orgType: string;
  person: string;
  masked: string | null;
  level: "yuksek" | "dikkat";
  text: string;
  restrictions: string[];
}
interface RcSeller {
  id: string;
  name: string;
  orders: number;
  signals: { key: string; text: string; severity: "yuksek" | "orta" }[];
}
interface RcBuyer {
  id: string;
  name: string;
  limit: number;
  eligible: boolean;
  blocker: string | null;
  reasons: string[];
}
interface RiskCenterData {
  summary: {
    openOrders: number;
    byLevel: Record<Level, number>;
    grossAtRisk: number;
    openDisputes: number;
    disputedGross: number;
    flaggedDocs: number;
    highFraudDocs: number;
    leakageMessages: number;
    sellersWithSignals: number;
    buyersBlocked: number;
  };
  orders: RcOrder[];
  sellers: RcSeller[];
  buyers: RcBuyer[];
  lines: RcLine[];
  platform: { orders: number; iadeRate: number; gecikmeRate: number };
  model: { trainedOn: number; baseRate: number; testOrders: number; highBand: { orders: number; problemRate: number; overallRate: number }; healthy: boolean };
  note: string;
  generatedAt: string;
}

const LEVEL_TONE: Record<Level, string> = { yuksek: "badge-danger", orta: "badge-warn", dusuk: "badge-ok" };
const pctOf = (x: number) => `%${Math.round(x * 100)}`;
const tl0 = (kurus: number) => new Intl.NumberFormat("tr-TR", { style: "currency", currency: "TRY", maximumFractionDigits: 0 }).format(kurus / 100);
const SIGNAL_LABEL: Record<string, string> = { iade: "İade", gecikme: "Gecikme", belge: "Belge", kacak: "Kaçak", itiraz: "İtiraz", hat: "Hat" };
const SIGNAL_HREF: Partial<Record<string, string>> = { belge: "/yonetim/belgeler", kacak: "/yonetim/kacak", itiraz: "/yonetim/ihtilaflar", hat: "/yonetim/operator" };

export function RiskCenter() {
  const [data, setData] = useState<RiskCenterData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [allBuyers, setAllBuyers] = useState(false);
  const load = useCallback(() => {
    setError(null);
    api<RiskCenterData>("/admin/risk-merkezi").then(setData).catch((e) => setError(errMsg(e)));
  }, []);
  useEffect(load, [load]);

  if (error) return <ErrorBox error={error} />;
  if (!data) return <div className="card empty">Risk merkezi hazırlanıyor… İlk açılışta risk modeli eğitildiği için birkaç saniye sürer.</div>;
  const { summary: s, model: m } = data;
  const notable = data.buyers.filter((b) => !b.eligible || b.reasons.length > 0);
  const rest = data.buyers.filter((b) => b.eligible && b.reasons.length === 0);
  const buyersShown = allBuyers ? data.buyers : notable;

  return (
    <div className="stack-lg">
      <div className="rc-summary card">
        <div className="rc-sum-block rc-sum-orders">
          <span className="rc-sum-label">Açık sipariş</span>
          <span className="rc-sum-value num">{s.openOrders}</span>
          {s.openOrders > 0 && (
            <>
              <div className="rc-levels" aria-hidden>
                {(["yuksek", "orta", "dusuk"] as const).map((l) =>
                  s.byLevel[l] > 0 ? <span key={l} className={`lvl-${l}`} style={{ flexGrow: s.byLevel[l] }} /> : null,
                )}
              </div>
              <div className="rc-legend">
                <span className="lvl-yuksek">{s.byLevel.yuksek} yüksek</span>
                <span className="lvl-orta">{s.byLevel.orta} orta</span>
                <span className="lvl-dusuk">{s.byLevel.dusuk} düşük</span>
              </div>
            </>
          )}
        </div>
        <div className="rc-sum-block">
          <span className="rc-sum-label">Dikkat isteyen tutar</span>
          <span className="rc-sum-value num">{tl0(s.grossAtRisk)}</span>
          <span className="subtle">Orta ya da yüksek riskli ve itirazlı siparişlerde</span>
        </div>
        <div className="rc-sum-block">
          <span className="rc-sum-label">Dikkat isteyen satıcı</span>
          <span className="rc-sum-value num">{s.sellersWithSignals}</span>
          <span className="subtle">İade, gecikme, belge, kaçak ya da itiraz sinyali olan</span>
        </div>
      </div>

      <section className="stack">
        <div className="row-between">
          <h2 style={{ margin: 0 }}>Açık siparişler</h2>
          <button className="btn btn-ghost btn-sm" onClick={load}>
            Yenile
          </button>
        </div>
        <p className="subtle" style={{ margin: 0 }}>
          Her sipariş, verildiği andaki bilgiyle risk modelinden geçer: satıcının o güne kadarki iade ve gecikme geçmişi, ürün ailesi, adet ve, iki firma da
          izin verdiyse, sipariş öncesi yazışma. İtirazlı siparişler en üstte.
        </p>
        {data.orders.length === 0 ? (
          <div className="card empty">Açık sipariş yok.</div>
        ) : (
          <div className="rc-orders">
            {data.orders.map((o) => (
              <article key={o.id} className={`rc-order lvl-${o.risk.level}${o.dispute ? " disputed" : ""}`}>
                <header className="rc-order-head">
                  <div className="rc-order-id">
                    <span className="mono">{o.orderNo}</span>
                    <StatusBadge status={o.status} />
                    <span className="subtle">{o.ageDays === 0 ? "bugün" : `${o.ageDays} gün önce`}</span>
                  </div>
                  <strong className="rc-order-amount num">{formatTL(o.gross)}</strong>
                </header>

                <div className="rc-order-body">
                  <div className="rc-order-who">
                    <strong>{o.seller}</strong>
                    <span className="subtle">{o.mainItem}</span>
                    <span className="subtle">Alıcı: {o.buyer}</span>
                  </div>
                  <div className="rc-meter" aria-label={`Risk ${o.risk.levelLabel}, yüzde ${Math.round(o.risk.probability * 100)}`}>
                    <div className="rc-meter-top">
                      <span className={`badge ${LEVEL_TONE[o.risk.level]}`}>{o.risk.levelLabel} risk</span>
                      <span className="rc-meter-pct num">{pctOf(o.risk.probability)}</span>
                    </div>
                    <div className="rc-meter-bar">
                      <span style={{ width: `${Math.max(4, Math.round(o.risk.probability * 100))}%` }} />
                    </div>
                    <div className="subtle rc-meter-split">
                      İade {pctOf(o.risk.iade)} · Gecikme {pctOf(o.risk.gecikme)}
                    </div>
                  </div>
                </div>

                {(o.dispute || o.line || o.risk.reasons.length > 0 || o.risk.action) && (
                  <div className="rc-order-why">
                    {o.line && (
                      <div className={`rc-line lvl-${o.line.level}`}>
                        <span>
                          {o.line.side === "alici" ? "Alıcının" : "Satıcının"} telefon hattı: {o.line.text.charAt(0).toLocaleLowerCase("tr-TR") + o.line.text.slice(1)}
                          {o.line.level === "yuksek" && (o.line.side === "alici" ? ". Vadeli alım kapalı." : ". IBAN değişikliği kapalı.")}
                        </span>
                        <Link className="link-btn" href="/yonetim/operator">
                          Operatör sinyali
                        </Link>
                      </div>
                    )}
                    {o.dispute && (
                      <div className="rc-dispute">
                        <span>
                          İtiraz açık: {DISPUTE_REASON_LABELS[o.dispute.reason] ?? o.dispute.reason}, <span className="num">{formatTL(o.dispute.claimedGross)}</span> blokede
                        </span>
                        <Link className="link-btn" href="/yonetim/ihtilaflar">
                          İhtilafa git
                        </Link>
                      </div>
                    )}
                    {o.risk.reasons.length > 0 && (
                      <ul className="rc-reasons">
                        {o.risk.reasons.map((r) => (
                          <li key={r}>{r}</li>
                        ))}
                      </ul>
                    )}
                    {o.risk.action && (
                      <div className="rc-action">
                        <span className="rc-action-label">Önerilen adım</span>
                        {o.risk.action}
                      </div>
                    )}
                  </div>
                )}
                {!o.chatUsed && <div className="subtle rc-chat">Sipariş öncesi yazışma hesaba katılmadı (sohbet yok ya da izin verilmedi).</div>}
              </article>
            ))}
          </div>
        )}
      </section>

      {data.lines.length > 0 && (
        <section className="stack">
          <div className="row-between">
            <h2 style={{ margin: 0 }}>Telefon hattı uyarıları</h2>
            <Link className="link-btn" href="/yonetim/operator">
              Tüm hatlar
            </Link>
          </div>
          <p className="subtle" style={{ margin: 0 }}>
            Operatörden gelen SIM değişikliği sinyali. Numarası yeni bir SIM&apos;e taşınan hesap ele geçirilmiş olabilir; son 72 saatte IBAN değişikliği ve vadeli
            alım kapalı, 30 güne kadar takipte.
          </p>
          <div className="rc-sellers">
            {data.lines.map((l) => (
              <div key={`${l.orgId}-${l.person}`} className={`card rc-hat lvl-${l.level}`}>
                <div className="rc-hat-top">
                  <strong>{l.org}</strong>
                  <span className={`badge ${l.level === "yuksek" ? "badge-danger" : "badge-warn"}`}>{l.level === "yuksek" ? "72 saat içinde" : "Takipte"}</span>
                </div>
                <span className="subtle">
                  {l.person} · {l.orgType === "SELLER" ? "satıcı" : "alıcı"}
                  {l.masked ? ` · ${l.masked}` : ""}
                </span>
                <span>{l.text}</span>
                {l.restrictions.length > 0 && <span className="subtle">Kapalı: {l.restrictions.join(", ")}</span>}
              </div>
            ))}
          </div>
        </section>
      )}

      <section className="stack">
        <h2 style={{ margin: 0 }}>Dikkat isteyen satıcılar</h2>
        <p className="subtle" style={{ margin: 0 }}>
          Geçmiş oranlar en az 10 sonuçlanmış siparişte ve platform ortalamasının 1,5 katını geçince yazılır (platform: iade {pctOf(data.platform.iadeRate)},
          gecikme {pctOf(data.platform.gecikmeRate)}, {data.platform.orders} sipariş).
        </p>
        {data.sellers.length === 0 ? (
          <div className="card empty">Dikkat isteyen satıcı yok.</div>
        ) : (
          <div className="rc-sellers">
            {data.sellers.map((sl) => (
              <div key={sl.id} className="card rc-seller">
                <strong>{sl.name}</strong>
                <ul className="rc-signals">
                  {sl.signals.map((g) => (
                    <li key={g.key}>
                      <span className={`badge ${g.severity === "yuksek" ? "badge-danger" : "badge-warn"}`}>{SIGNAL_LABEL[g.key] ?? g.key}</span>
                      <span>
                        {g.text}
                        {SIGNAL_HREF[g.key] && (
                          <>
                            {" "}
                            <Link className="link-btn" href={SIGNAL_HREF[g.key]!}>
                              Ayrıntı
                            </Link>
                          </>
                        )}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="stack">
        <h2 style={{ margin: 0 }}>Alıcıların vadeli alım limiti</h2>
        <p className="subtle" style={{ margin: 0 }}>
          Vadeli alım teklifiyle aynı kurallar: doğrulanmış firmaya başlangıç limiti, tamamlanan siparişler artırır, itiraz ve ödenmeyen sipariş düşürür. Yüksek
          riskli sipariş vadeye alınmaz, orta riskli en fazla 30 gün.
        </p>
        {buyersShown.length > 0 && (
          <ul className="rc-buyers card">
            {buyersShown.map((b) => (
              <li key={b.id}>
                <div className="rc-buyer-name">
                  <strong>{b.name}</strong>
                  {b.blocker ? (
                    <span className="subtle">{b.blocker}</span>
                  ) : b.reasons.length ? (
                    <span className="subtle">{b.reasons.join(" ")}</span>
                  ) : (
                    <span className="subtle">Başlangıç limiti, henüz sipariş geçmişi yok.</span>
                  )}
                </div>
                <div className="rc-buyer-limit">
                  {b.eligible ? (
                    <>
                      <span className="subtle">Vade limiti</span>
                      <strong className="num">{formatTL(b.limit)}</strong>
                    </>
                  ) : (
                    <span className="badge badge-danger">Vade kapalı</span>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
        {rest.length > 0 && (
          <button className="link-btn" style={{ alignSelf: "flex-start" }} onClick={() => setAllBuyers((v) => !v)}>
            {allBuyers ? "Yalnızca dikkat isteyenleri göster" : `Başlangıç limitindeki diğer ${rest.length} alıcıyı da göster`}
          </button>
        )}
      </section>

      <section className="card stack rc-model">
        <div className="row-between">
          <strong>Risk modeli ne kadar isabetli?</strong>
          <span className={`badge ${m.healthy ? "badge-ok" : "badge-warn"}`}>{m.healthy ? "Ayırt ediyor" : "Gözden geçirilmeli"}</span>
        </div>
        <p style={{ margin: 0 }}>
          Eski siparişlerle eğitilip yeni {m.testOrders} siparişte denendiğinde, "yüksek riskli" dediği {m.highBand.orders} siparişin{" "}
          <strong>{pctOf(m.highBand.problemRate)}</strong>'i gerçekten sorunlu bitti; tüm siparişlerde bu oran {pctOf(m.highBand.overallRate)}. Canlı model{" "}
          {m.trainedOn} sonuçlanmış siparişle eğitildi.
        </p>
        <p className="subtle" style={{ margin: 0 }}>
          {data.note}
        </p>
      </section>
    </div>
  );
}

