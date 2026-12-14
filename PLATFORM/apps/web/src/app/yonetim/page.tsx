"use client";

import { DISPUTE_REASON_LABELS, formatTL, tlToKurus, type DisputeReason, type OrderStatus } from "@tedarikhub/shared";
import { useCallback, useEffect, useState } from "react";
import { cert, RuleList } from "@/components/connectus";
import { ErrorBox, RequireRole, StatusBadge } from "@/components/ui";
import { api, errMsg } from "@/lib/api";

type Tab = "sellers" | "disputes" | "leakage" | "docfraud";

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

// ───────────── Sayfa ─────────────
const TABS: { key: Tab; label: string }[] = [
  { key: "sellers", label: "Satıcı doğrulama" },
  { key: "disputes", label: "İhtilaflar" },
  { key: "leakage", label: "Kaçak uyarıları" },
  { key: "docfraud", label: "Belge sahteciliği" },
];

function Admin() {
  const [tab, setTab] = useState<Tab>("sellers");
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
