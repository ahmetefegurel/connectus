"use client";

import { DISPUTE_REASON_LABELS, formatTL, tlToKurus, type DisputeReason, type OrderStatus } from "@tedarikhub/shared";
import { useCallback, useEffect, useState } from "react";
import { cert, RuleList } from "@/components/connectus";
import { Kpi } from "@/components/dashboard";
import { ErrorBox, RequireRole, StatusBadge } from "@/components/ui";
import { api, errMsg } from "@/lib/api";

type Tab = "risk" | "sellers" | "disputes" | "leakage" | "docfraud";

// ───────────── Satıcı doğrulama ─────────────
type VerStatus = "PENDING" | "VERIFIED" | "REJECTED";
interface Seller {
  id: string;
  legalName: string;
  taxIdType: string;
  taxId: string;
  taxOffice: string;
  city: string;
  district: string | null;
  sellerKind: "MANUFACTURER" | "WHOLESALER" | null;
  manufacturerBadge: boolean;
  iban: string | null;
  verificationStatus: VerStatus;
  verificationMethod: string | null;
  rejectionReason: string | null;
  createdAt: string;
}

const VER_LABELS: Record<VerStatus, string> = { PENDING: "Bekliyor", VERIFIED: "Doğrulandı", REJECTED: "Reddedildi" };
const VER_TONE: Record<VerStatus, string> = { PENDING: "badge-warn", VERIFIED: "badge-ok", REJECTED: "badge-danger" };

function SellerRow({ s, onDone }: { s: Seller; onDone: () => void }) {
  const [method, setMethod] = useState<"FIELD_VISIT" | "VIDEO_CALL">(s.city === "İstanbul" ? "FIELD_VISIT" : "VIDEO_CALL");
  const [badge, setBadge] = useState(false);
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const send = async (body: unknown) => {
    setBusy(true);
    setError(null);
    try {
      await api(`/admin/sellers/${s.id}/verify`, { body });
      onDone();
    } catch (e) {
      setError(errMsg(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="card stack">
      <div className="row-between">
        <div>
          <strong>{s.legalName}</strong>
          <div className="subtle">
            {s.taxIdType} {s.taxId} · {s.taxOffice} VD · {s.district ? `${s.district} / ` : ""}
            {s.city}
          </div>
        </div>
        <div className="row" style={{ gap: 6 }}>
          <span className="badge">{s.sellerKind === "MANUFACTURER" ? "Üretici" : "Toptancı"}</span>
          {s.manufacturerBadge && <span className="badge badge-brand">Üretici rozeti</span>}
          <span className={`badge ${VER_TONE[s.verificationStatus]}`}>{VER_LABELS[s.verificationStatus]}</span>
        </div>
      </div>
      <div className="subtle num">IBAN: {s.iban ?? <span className="badge badge-danger">Eksik</span>}</div>
      {s.verificationStatus === "REJECTED" && s.rejectionReason && <div className="subtle">Red nedeni: {s.rejectionReason}</div>}

      {s.verificationStatus !== "VERIFIED" && (
        <>
          {!rejecting ? (
            <div className="row" style={{ flexWrap: "wrap" }}>
              <select value={method} onChange={(e) => setMethod(e.target.value as typeof method)} style={{ width: "auto" }}>
                <option value="FIELD_VISIT">Saha ziyareti</option>
                <option value="VIDEO_CALL">Görüntülü görüşme</option>
              </select>
              <label className="toggle">
                <input
                  type="checkbox"
                  checked={badge}
                  disabled={s.sellerKind !== "MANUFACTURER"}
                  onChange={(e) => setBadge(e.target.checked)}
                />
                Üretici rozeti ver
              </label>
              <button
                className="btn btn-ok btn-sm"
                disabled={busy}
                onClick={() => send({ approve: true, method, manufacturerBadge: badge })}
              >
                Doğrula ve satışa aç
              </button>
              <button className="btn btn-ghost btn-sm" onClick={() => setRejecting(true)}>
                Reddet…
              </button>
            </div>
          ) : (
            <div className="row" style={{ flexWrap: "wrap" }}>
              <input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Red nedeni" style={{ flex: 1, minWidth: 200 }} />
              <button
                className="btn btn-primary btn-sm"
                disabled={busy || reason.trim().length < 3}
                onClick={() => send({ approve: false, reason: reason.trim() })}
              >
                Başvuruyu reddet
              </button>
              <button className="btn btn-ghost btn-sm" onClick={() => setRejecting(false)}>
                Vazgeç
              </button>
            </div>
          )}
        </>
      )}
      <ErrorBox error={error} />
    </div>
  );
}

function Sellers() {
  const [filter, setFilter] = useState<VerStatus | "">("PENDING");
  const [rows, setRows] = useState<Seller[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(() => {
    setError(null);
    api<Seller[]>(`/admin/sellers${filter ? `?status=${filter}` : ""}`)
      .then(setRows)
      .catch((e) => setError(errMsg(e)));
  }, [filter]);
  useEffect(load, [load]);

  return (
    <div className="stack">
      <div className="chips">
        {(["PENDING", "VERIFIED", "REJECTED", ""] as const).map((f) => (
          <button key={f || "all"} className={`chip ${filter === f ? "active" : ""}`} onClick={() => setFilter(f)}>
            {f ? VER_LABELS[f] : "Tümü"}
          </button>
        ))}
      </div>
      <ErrorBox error={error} />
      {rows && rows.length === 0 && <div className="card empty">Bu durumda satıcı yok.</div>}
      {rows?.map((s) => <SellerRow key={s.id} s={s} onDone={load} />)}
    </div>
  );
}

// ───────────── İhtilaflar ─────────────
interface DisputeRow {
  dispute: {
    id: string;
    reason: DisputeReason;
    description: string;
    unboxingVideoUrl: string;
    claimedGross: number;
    createdAt: string;
  };
  order: { id: string; orderNo: string; status: OrderStatus; gross: number };
}

function DisputeCard({ r, onDone }: { r: DisputeRow; onDone: () => void }) {
  const [refundTL, setRefundTL] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const refundGross = tlToKurus(Number(refundTL.replace(/\./g, "").replace(",", ".")) || 0);

  const resolve = async () => {
    setBusy(true);
    setError(null);
    try {
      await api(`/admin/disputes/${r.order.id}/resolve`, { body: { refundGross, note: note.trim() } });
      onDone();
    } catch (e) {
      setError(errMsg(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="card stack">
      <div className="row-between">
        <div>
          <strong className="num">{r.order.orderNo}</strong>
          <div className="subtle">
            {new Date(r.dispute.createdAt).toLocaleString("tr-TR")} · Sipariş tutarı {formatTL(r.order.gross)}
          </div>
        </div>
        <div className="row" style={{ gap: 6 }}>
          <span className="badge badge-danger">{DISPUTE_REASON_LABELS[r.dispute.reason]}</span>
          <StatusBadge status={r.order.status} />
        </div>
      </div>
      <p className="muted">{r.dispute.description}</p>
      <div className="row-between">
        <a href={r.dispute.unboxingVideoUrl} target="_blank" rel="noreferrer" style={{ color: "var(--copper)", fontWeight: 600 }}>
          Açılış videosunu izle ↗
        </a>
        <span>
          Blokede: <strong className="num">{formatTL(r.dispute.claimedGross)}</strong>
        </span>
      </div>
      <div className="grid-2">
        <div className="field">
          <label>Alıcıya iade (TL, en fazla {formatTL(r.dispute.claimedGross)})</label>
          <input inputMode="decimal" value={refundTL} onChange={(e) => setRefundTL(e.target.value)} placeholder="0 = satıcı haklı" />
        </div>
        <div className="field">
          <label>Karar notu</label>
          <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Örn. Videoda 2 seri eksik görülüyor" />
        </div>
      </div>
      <div className="row" style={{ flexWrap: "wrap" }}>
        <button className="btn btn-primary btn-sm" disabled={busy || note.trim().length < 3} onClick={resolve}>
          {refundGross > 0 ? `${formatTL(refundGross)} iade et, kalanı satıcıya aktar` : "İadesiz kapat, tamamı satıcıya"}
        </button>
        <button className="btn btn-ghost btn-sm" type="button" onClick={() => setRefundTL(String(r.dispute.claimedGross / 100).replace(".", ","))}>
          Tamamını iade et
        </button>
      </div>
      <ErrorBox error={error} />
    </div>
  );
}

function Disputes() {
  const [rows, setRows] = useState<DisputeRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(() => {
    api<DisputeRow[]>("/admin/disputes").then(setRows).catch((e) => setError(errMsg(e)));
  }, []);
  useEffect(load, [load]);

  return (
    <div className="stack">
      <ErrorBox error={error} />
      {rows && rows.length === 0 && <div className="card empty">Açık itiraz yok.</div>}
      {rows?.map((r) => <DisputeCard key={r.dispute.id} r={r} onDone={load} />)}
    </div>
  );
}

// ───────────── Kaçak uyarıları ─────────────
interface LeakMsg {
  id: string;
  conversationId: string;
  senderOrgId: string;
  body: string;
  rawBody: string;
  leakageFindings: string[];
  createdAt: string;
}

const FINDING_LABELS: Record<string, string> = {
  PHONE: "Telefon",
  IBAN: "IBAN",
  EMAIL: "E-posta",
  URL: "Bağlantı",
  OFF_PLATFORM_KEYWORD: "Platform dışı ifade",
  AI_OFF_PLATFORM_INTENT: "AI: platform dışı niyet",
};

function Leakage() {
  const [rows, setRows] = useState<LeakMsg[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    api<LeakMsg[]>("/admin/leakage").then(setRows).catch((e) => setError(errMsg(e)));
  }, []);

  return (
    <div className="stack">
      <ErrorBox error={error} />
      {rows && rows.length === 0 && <div className="card empty">İşaretlenmiş mesaj yok.</div>}
      {rows && rows.length > 0 && (
        <div className="card" style={{ padding: 0 }}>
          <table>
            <thead>
              <tr>
                <th>Tarih</th>
                <th>Mesaj</th>
                <th>Bulgular</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((m) => (
                <tr key={m.id}>
                  <td className="muted num" style={{ whiteSpace: "nowrap" }}>
                    {new Date(m.createdAt).toLocaleString("tr-TR")}
                  </td>
                  <td>
                    {m.body}
                    {m.rawBody !== m.body && <div className="subtle">Orijinal: {m.rawBody}</div>}
                    <div className="subtle mono">Konuşma {m.conversationId.slice(0, 8)}</div>
                  </td>
                  <td>
                    <div className="row" style={{ gap: 6, flexWrap: "wrap" }}>
                      {m.leakageFindings.map((f) => (
                        <span key={f} className={`badge ${f.startsWith("AI_") ? "badge-brand" : "badge-warn"}`}>
                          {FINDING_LABELS[f] ?? f}
                        </span>
                      ))}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

// ───────────── Belge sahteciliği ─────────────
interface FraudDoc {
  id: string;
  orgName: string;
  docType: string;
  fileName: string;
  documentNo: string | null;
  issuer: string | null;
  validUntil: string | null;
  verdict: string;
  source: string;
  createdAt: string;
  fraud: { level: "supheli" | "yuksek"; summary: string; rules: { key: string; label: string; status: string; detail: string }[] };
  sharedWith: string[];
}

function DocFraud() {
  const [data, setData] = useState<{ total: number; flagged: FraudDoc[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    api<{ total: number; flagged: FraudDoc[] }>("/admin/doc-fraud").then(setData).catch((e) => setError(errMsg(e)));
  }, []);
  const high = data?.flagged.filter((d) => d.fraud.level === "yuksek").length ?? 0;

  return (
    <div className="stack">
      <ErrorBox error={error} />
      {data && (
        <p className="subtle" style={{ margin: 0 }}>
          {data.total} belgeden {data.flagged.length} tanesi işaretli, {high} tanesi yüksek şüpheli. Yüksek şüpheli belge satıcının güven skoruna ve
          doğrulanmış belgelerine sayılmaz. Kontrol: aynı dosya ya da belge numarası başka firmada var mı, düzenleyen kuruluş tanınıyor mu,
          geçerlilik süresi olağan mı, dosyada düzenleme programı izi var mı.
        </p>
      )}
      {data && data.flagged.length === 0 && <div className="card empty">İşaretli belge yok.</div>}
      {data?.flagged.map((d) => (
        <details key={d.id} className="card" open={d.fraud.level === "yuksek"}>
          <summary className="row-between" style={{ cursor: "pointer" }}>
            <span>
              <strong>{d.orgName}</strong> <span className="subtle">· {cert(d.docType)} · {d.fileName}</span>
            </span>
            <span className={`badge ${d.fraud.level === "yuksek" ? "badge-danger" : "badge-warn"}`}>
              {d.fraud.level === "yuksek" ? "Sahtecilik şüphesi" : "İncelenmeli"}
            </span>
          </summary>
          <div className="breakdown" style={{ marginTop: 10 }}>
            <span className="subtle">Belge no</span><span className="mono">{d.documentNo ?? "—"}</span>
            <span className="subtle">Düzenleyen</span><span>{d.issuer ?? "—"}</span>
            <span className="subtle">Geçerlilik</span><span>{d.validUntil ?? "—"}</span>
            <span className="subtle">Profil tutarlılığı</span><span>{d.verdict === "tutarli" ? "Tutarlı" : d.verdict === "tutarsiz" ? "Tutarsız" : "İncelenmeli"}</span>
            {d.sharedWith.length > 0 && (
              <>
                <span className="subtle">Aynı belge</span><span>{d.sharedWith.join(", ")}</span>
              </>
            )}
          </div>
          <RuleList rules={d.fraud.rules.filter((r) => r.status !== "uygulanmaz")} />
          {d.source === "demo" && <div className="subtle">Kurgusal demo kaydı.</div>}
        </details>
      ))}
    </div>
  );
}

// ───────────── Risk merkezi ─────────────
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
const SIGNAL_TAB: Partial<Record<string, Tab>> = { belge: "docfraud", kacak: "leakage", itiraz: "disputes" };

function RiskCenter({ go }: { go: (t: Tab) => void }) {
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
        <Kpi icon="shield" label="Açık itiraz" value={<span className="num">{s.openDisputes}</span>} hint={s.openDisputes ? `${tl0(s.disputedGross)} blokede` : "Bloke tutar yok"} />
        <Kpi icon="eye" label="Şüpheli belge" value={<span className="num">{s.flaggedDocs}</span>} hint={`${s.highFraudDocs} tanesi yüksek şüpheli`} />
        <Kpi icon="chat" label="Kaçak mesajı" value={<span className="num">{s.leakageMessages}</span>} hint="Platform dışına çekme girişimi" />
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
                          <button className="link-btn" onClick={() => go("disputes")}>
                            İhtilaflara git
                          </button>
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
                        {SIGNAL_TAB[g.key] && (
                          <>
                            {" "}
                            <button className="link-btn" onClick={() => go(SIGNAL_TAB[g.key]!)}>
                              Ayrıntı
                            </button>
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

// ───────────── Sayfa ─────────────
const TABS: { key: Tab; label: string }[] = [
  { key: "risk", label: "Risk merkezi" },
  { key: "sellers", label: "Satıcı doğrulama" },
  { key: "disputes", label: "İhtilaflar" },
  { key: "leakage", label: "Kaçak uyarıları" },
  { key: "docfraud", label: "Belge sahteciliği" },
];

function Admin() {
  const [tab, setTab] = useState<Tab>("risk");
  return (
    <div className="stack-lg">
      <div>
        <div className="eyebrow">Operasyon</div>
        <h1>
          Yönetim <span className="serif">paneli</span>
        </h1>
      </div>
      <div className="chips">
        {TABS.map((t) => (
          <button key={t.key} className={`chip ${tab === t.key ? "active" : ""}`} onClick={() => setTab(t.key)}>
            {t.label}
          </button>
        ))}
      </div>
      {tab === "risk" && <RiskCenter go={setTab} />}
      {tab === "sellers" && <Sellers />}
      {tab === "disputes" && <Disputes />}
      {tab === "leakage" && <Leakage />}
      {tab === "docfraud" && <DocFraud />}
    </div>
  );
}

export default function AdminPage() {
  return (
    <RequireRole roles={["PLATFORM"]}>
      <Admin />
    </RequireRole>
  );
}
