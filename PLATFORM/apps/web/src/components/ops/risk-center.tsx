"use client";

import { DISPUTE_REASON_LABELS, formatTL, type DisputeReason, type OrderStatus } from "@tedarikhub/shared";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { Kpi } from "@/components/dashboard";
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
  platform: { orders: number; iadeRate: number; gecikmeRate: number };
  model: { trainedOn: number; baseRate: number; testOrders: number; highBand: { orders: number; problemRate: number; overallRate: number }; healthy: boolean };
  note: string;
  generatedAt: string;
}

const LEVEL_TONE: Record<Level, string> = { yuksek: "badge-danger", orta: "badge-warn", dusuk: "badge-ok" };
const pctOf = (x: number) => `%${Math.round(x * 100)}`;
const tl0 = (kurus: number) => new Intl.NumberFormat("tr-TR", { style: "currency", currency: "TRY", maximumFractionDigits: 0 }).format(kurus / 100);
const SIGNAL_LABEL: Record<string, string> = { iade: "İade", gecikme: "Gecikme", belge: "Belge", kacak: "Kaçak", itiraz: "İtiraz" };
const SIGNAL_HREF: Partial<Record<string, string>> = { belge: "/yonetim/belgeler", kacak: "/yonetim/kacak", itiraz: "/yonetim/ihtilaflar" };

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
      <div className="kpi-grid">
        <Kpi
          icon="package"
          label="Açık sipariş"
          value={<span className="num">{s.openOrders}</span>}
          hint={`${s.byLevel.yuksek} yüksek · ${s.byLevel.orta} orta · ${s.byLevel.dusuk} düşük risk`}
          accent={s.byLevel.yuksek > 0}
        />
        <Kpi icon="wallet" label="Dikkat isteyen tutar" value={tl0(s.grossAtRisk)} hint="Orta ya da yüksek riskli ve itirazlı siparişler" />
        <Kpi icon="store" label="Dikkat isteyen satıcı" value={<span className="num">{s.sellersWithSignals}</span>} hint="İade, gecikme, belge, kaçak ya da itiraz sinyali" />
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
          <div className="rc-table-wrap">
            <table className="rc-table">
              <thead>
                <tr>
                  <th>Sipariş</th>
                  <th>Satıcı ve ürün</th>
                  <th className="num">Tutar</th>
                  <th>Risk</th>
                  <th>Neden ve önerilen adım</th>
                </tr>
              </thead>
              <tbody>
                {data.orders.map((o) => (
                  <tr key={o.id}>
                    <td>
                      <div className="mono">{o.orderNo}</div>
                      <div className="row" style={{ gap: 6, flexWrap: "wrap", marginTop: 4 }}>
                        <StatusBadge status={o.status} />
                        <span className="subtle">{o.ageDays === 0 ? "bugün" : `${o.ageDays} gün önce`}</span>
                      </div>
                    </td>
                    <td>
                      <strong>{o.seller}</strong>
                      <div className="subtle">{o.mainItem}</div>
                      <div className="subtle">Alıcı: {o.buyer}</div>
                    </td>
                    <td className="num">{formatTL(o.gross)}</td>
                    <td>
                      <span className={`badge ${LEVEL_TONE[o.risk.level]}`}>
                        {o.risk.levelLabel} · {pctOf(o.risk.probability)}
                      </span>
                      <div className="subtle rc-heads">
                        İade {pctOf(o.risk.iade)} · Gecikme {pctOf(o.risk.gecikme)}
                      </div>
                    </td>
                    <td>
                      {o.dispute && (
                        <div className="rc-dispute">
                          İtiraz açık: {DISPUTE_REASON_LABELS[o.dispute.reason] ?? o.dispute.reason}, {formatTL(o.dispute.claimedGross)} blokede.{" "}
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
                      {o.risk.action && <div className="rc-action">{o.risk.action}</div>}
                      {!o.chatUsed && <div className="subtle rc-chat">Yazışma kullanılmadı (sohbet yok ya da izin yok).</div>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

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
          <div className="rc-table-wrap">
            <table className="rc-table">
              <thead>
                <tr>
                  <th>Alıcı</th>
                  <th className="num">Limit</th>
                  <th>Neden</th>
                </tr>
              </thead>
              <tbody>
                {buyersShown.map((b) => (
                  <tr key={b.id}>
                    <td>
                      <strong>{b.name}</strong>
                    </td>
                    <td className="num">{b.eligible ? formatTL(b.limit) : <span className="badge badge-danger">Kapalı</span>}</td>
                    <td>
                      {b.blocker ? (
                        b.blocker
                      ) : b.reasons.length ? (
                        <ul className="rc-reasons">
                          {b.reasons.map((r) => (
                            <li key={r}>{r}</li>
                          ))}
                        </ul>
                      ) : (
                        <span className="subtle">Başlangıç limiti, henüz sipariş geçmişi yok.</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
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

