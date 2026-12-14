"use client";

/**
 * ConnectUs AI parçaları (Al Götür tasarımıyla): güven skoru, eşleşme kartları, karşılaştırma, denetim, pazarlık.
 * Sayılar ve kararlar API'de koddan gelir; model yalnızca açıklama/mesaj yazar. "Kaynak" etiketi hangisinin yazdığını söyler.
 */
import { formatTL } from "@tedarikhub/shared";
import Link from "next/link";
import { useState, type ReactNode } from "react";

export const CERT_LABEL: Record<string, string> = {
  ISO_9001: "ISO 9001",
  CE: "CE",
  TSE: "TSE",
  FSC: "FSC",
  E1: "E1",
  ISO_14001: "ISO 14001",
  KAPASITE_RAPORU: "Kapasite raporu",
  VERGI_LEVHASI: "Vergi levhası",
  DIGER: "Diğer",
};
export const cert = (c: string) => CERT_LABEL[c] ?? c;

/** Metni hangi yolun yazdığı: Muse/Claude (model) ya da kural yedeği */
export function SourceTag({ source, what = "Açıklama" }: { source?: string | null; what?: string }) {
  if (!source) return null;
  const label = source === "model" ? "Muse Glimmer" : source === "kayit" ? "kayıtlı demo çıkarımı" : source === "ocr" ? "OCR + kurallar" : source === "demo" ? "demo kaydı" : "kural yedeği";
  return (
    <span className="ai-source" title="Ayrıntılar üst menüdeki AI panelinde">
      <span className="status-dot" /> {what}: {label}
    </span>
  );
}

export function ScoreRing({ value, label }: { value: number; label?: string }) {
  return (
    <div style={{ display: "grid", justifyItems: "center", gap: 4 }}>
      <div className="score-ring" style={{ ["--v" as string]: value }}>
        <span>{value}</span>
      </div>
      {label && <span className="eyebrow" style={{ fontSize: 9.5 }}>{label}</span>}
    </div>
  );
}

export function TrustBadge({ score, docs }: { score: number | null | undefined; docs?: string[] }) {
  if (score == null) return null;
  const tone = score >= 80 ? "badge-ok" : score >= 55 ? "badge-info" : "badge-warn";
  return (
    <span className={`badge ${tone} trust-badge`} title={`Güven skoru G: kimlik %30 + belge-beyan tutarlılığı %30 + belge geçerliliği %20 + profil doluluğu %20${docs?.length ? ` · Belgeli: ${docs.map(cert).join(", ")}` : ""}`}>
      Güven {score}
    </span>
  );
}

export function Bars({ rows }: { rows: { label: string; value: number; weight?: number }[] }) {
  return (
    <div className="score-bars">
      {rows.map((r) => (
        <FragmentRow key={r.label} r={r} />
      ))}
    </div>
  );
}
function FragmentRow({ r }: { r: { label: string; value: number; weight?: number } }) {
  return (
    <>
      <span>{r.label}{r.weight ? <span className="subtle"> ×{r.weight.toLocaleString("tr-TR")}</span> : null}</span>
      <div className="score-bar"><i style={{ width: `${Math.round(Math.max(0, Math.min(1, r.value)) * 100)}%` }} /></div>
      <span className="num">{Math.round(r.value * 100)}</span>
    </>
  );
}

export interface TrustView {
  score: number;
  parts: { kimlik: number; tutarlilik: number; sertifika: number; doluluk: number };
  verifiedDocs: string[];
  declaredCerts: string[];
  docs?: { docType: string; verdict: string; validUntil: string | null; source: string; fraud?: "temiz" | "supheli" | "yuksek" | null }[];
}

export function TrustCard({ trust, title = "Güven skoru", children }: { trust: TrustView; title?: string; children?: ReactNode }) {
  return (
    <div className="card stack">
      <div className="row-between" style={{ alignItems: "flex-start" }}>
        <div>
          <div className="eyebrow">Al Götür · Güven skoru</div>
          <h3 style={{ margin: "4px 0 0" }}>{title}</h3>
        </div>
        <ScoreRing value={trust.score} />
      </div>
      <Bars
        rows={[
          { label: "Kimlik doğrulama", value: trust.parts.kimlik, weight: 0.3 },
          { label: "Belge-beyan tutarlılığı", value: trust.parts.tutarlilik, weight: 0.3 },
          { label: "Belge geçerliliği", value: trust.parts.sertifika, weight: 0.2 },
          { label: "Profil doluluğu", value: trust.parts.doluluk, weight: 0.2 },
        ]}
      />
      <div className="row" style={{ gap: 6, flexWrap: "wrap" }}>
        {trust.verifiedDocs.map((d) => (
          <span key={d} className="badge badge-ok">✓ {cert(d)} belgeli</span>
        ))}
        {trust.declaredCerts.filter((c) => c !== "DIGER" && !trust.verifiedDocs.includes(c)).map((c) => (
          <span key={c} className="badge">{cert(c)} beyan</span>
        ))}
        {!trust.verifiedDocs.length && !trust.declaredCerts.length && <span className="subtle">Henüz belge yok.</span>}
      </div>
      {(() => {
        const held = (trust.docs ?? []).filter((d) => d.fraud === "yuksek");
        return held.length ? (
          <div className="subtle">
            {held.map((d) => cert(d.docType)).join(", ")} {held.length > 1 ? "belgeleri" : "belgesi"} incelemede; doğrulanmış sayılmıyor.
          </div>
        ) : null;
      })()}
      {children}
    </div>
  );
}

// ───────────── Eşleşmeler ─────────────
export interface Match {
  orgId: string;
  name: string;
  city: string;
  district: string | null;
  score: number;
  components: { urun: number; kapasite: number; guven: number; anlamsal: number };
  trustScore: number;
  identityVerified: boolean;
  manufacturerBadge: boolean;
  certifications: string[];
  verifiedDocs: string[];
  products: string[];
  why: string;
}
export interface Rejected {
  orgId: string;
  name: string;
  city: string;
  reasons: string[];
}

export function MatchCard({ m, actions }: { m: Match; actions?: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="match-card">
      <ScoreRing value={m.score} label="Uyum" />
      <div style={{ flex: 1, minWidth: 0 }} className="stack">
        <div className="row-between" style={{ alignItems: "flex-start", gap: 10 }}>
          <div>
            <Link href={`/magaza/${m.orgId}`} style={{ fontWeight: 650 }}>{m.name}</Link>
            <div className="row" style={{ gap: 6, flexWrap: "wrap", marginTop: 4 }}>
              <span className="subtle">{m.city}{m.district ? ` / ${m.district}` : ""}</span>
              <TrustBadge score={m.trustScore} docs={m.verifiedDocs} />
              {m.manufacturerBadge && <span className="badge badge-brand">Üretici · Fabrika</span>}
              {!m.identityVerified && <span className="badge badge-warn">Doğrulama bekliyor</span>}
              {m.verifiedDocs.filter((d) => d !== "KAPASITE_RAPORU").map((d) => <span key={d} className="badge badge-ok">✓ {cert(d)}</span>)}
              {m.verifiedDocs.includes("KAPASITE_RAPORU") && <span className="badge badge-ok">✓ Kapasite belgeli</span>}
            </div>
          </div>
          {actions}
        </div>
        <p style={{ margin: 0 }}>{m.why}</p>
        <button className="btn btn-ghost btn-sm" style={{ alignSelf: "flex-start", padding: 0 }} onClick={() => setOpen(!open)}>
          {open ? "Skor ayrıntısını gizle" : "Skor nasıl hesaplandı?"}
        </button>
        {open && (
          <div className="card card-flat" style={{ padding: 14 }}>
            <Bars
              rows={[
                { label: "Ürün uyumu (HS)", value: m.components.urun, weight: 0.35 },
                { label: "Kapasite uyumu", value: m.components.kapasite, weight: 0.25 },
                { label: "Güven skoru G", value: m.components.guven, weight: 0.25 },
                { label: "Metin benzerliği", value: m.components.anlamsal, weight: 0.15 },
              ]}
            />
            {m.products.length > 0 && <div className="subtle" style={{ marginTop: 8 }}>Ürünleri: {m.products.join(" · ")}</div>}
          </div>
        )}
      </div>
    </div>
  );
}

export function RejectedList({ items, total }: { items: Rejected[]; total: number }) {
  const [open, setOpen] = useState(false);
  if (!items.length) return null;
  return (
    <div className="card card-flat stack" style={{ padding: 18 }}>
      <button className="btn btn-ghost btn-sm" style={{ alignSelf: "flex-start", padding: 0 }} onClick={() => setOpen(!open)}>
        {open ? "▾" : "▸"} Elenen {total} tedarikçi ve nedenleri
      </button>
      {open && (
        <ul className="reject-list">
          {items.map((r) => (
            <li key={r.orgId}>
              <strong>{r.name}</strong> <span className="subtle">({r.city})</span>: {r.reasons.join("; ")}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

// ───────────── Karşılaştırma ─────────────
export interface CompareRow {
  id: string;
  name: string;
  city: string;
  score: number | null;
  rejectedReasons: string[];
  trustScore: number;
  verified: boolean;
  manufacturer: boolean;
  capacity: number | null;
  capacityRatio: number | null;
  moq: number | null;
  leadTimeDays: number | null;
  certsVerified: string[];
  certsDeclared: string[];
  capacityDocumented: boolean;
  completedOrders: number;
  responseRate: number | null;
  onTimeRate: number | null;
  rating: { avg: number; n: number } | null;
  offer: { unitPrice: number; leadTimeDays: number; total: number; note: string | null } | null;
}
export interface ComparisonResult {
  rfq: { id: string; title: string; quantity: number; unit: string };
  rows: CompareRow[];
  report: { ozet: string; oneri: { id: string; gerekce: string }; tedarikciler: { id: string; artilar: string[]; eksiler: string[] }[]; sorulacaklar: string[] };
  source: string;
}

export function ComparisonView({ data }: { data: ComparisonResult }) {
  const { rows, report } = data;
  const pc = (id: string) => report.tedarikciler.find((t) => t.id === id);
  const cell = (r: CompareRow, k: string): ReactNode => {
    switch (k) {
      case "offer": return r.offer ? <><span className="price num">{formatTL(r.offer.unitPrice)}</span><div className="subtle">{r.offer.leadTimeDays} gün · {formatTL(r.offer.total)}</div></> : <span className="subtle">Teklif yok</span>;
      case "fit": return r.score != null ? <strong className="num">{r.score}</strong> : <span className="badge badge-warn">Şartı karşılamıyor</span>;
      case "trust": return <TrustBadge score={r.trustScore} docs={[...r.certsVerified]} />;
      case "cap": return r.capacity ? <span className="num">{r.capacity.toLocaleString("tr-TR")}/ay{r.capacityRatio ? <div className="subtle">talebin {r.capacityRatio} katı{r.capacityDocumented ? " · belgeli" : " · beyan"}</div> : null}</span> : "—";
      case "lead": return r.leadTimeDays != null ? `${r.leadTimeDays} gün` : "—";
      case "certs": return <span className="row" style={{ gap: 4, flexWrap: "wrap" }}>{r.certsVerified.map((c) => <span key={c} className="badge badge-ok">✓ {cert(c)}</span>)}{r.certsDeclared.map((c) => <span key={c} className="badge">{cert(c)} beyan</span>)}{!r.certsVerified.length && !r.certsDeclared.length && "—"}</span>;
      case "history": return <span className="subtle">{r.completedOrders} sipariş{r.onTimeRate != null ? ` · zamanında %${r.onTimeRate}` : ""}{r.rating ? ` · ${r.rating.avg}★` : ""}</span>;
      case "pros": return <ul className="reject-list" style={{ color: "var(--ok)" }}>{(pc(r.id)?.artilar ?? []).map((a) => <li key={a}>{a}</li>)}</ul>;
      case "cons": return <ul className="reject-list" style={{ color: "var(--danger)" }}>{[...(pc(r.id)?.eksiler ?? []), ...r.rejectedReasons.filter((x) => !(pc(r.id)?.eksiler ?? []).includes(x)).slice(0, 1)].map((a) => <li key={a}>{a}</li>)}</ul>;
      default: return null;
    }
  };
  const ROWS: [string, string][] = [["offer", "Teklif"], ["fit", "Eşleşme skoru"], ["trust", "Güven"], ["cap", "Kapasite"], ["lead", "Olağan termin"], ["certs", "Belgeler"], ["history", "Geçmiş"], ["pros", "Artılar"], ["cons", "Dikkat"]];
  return (
    <div className="stack">
      <div className="alert alert-info">
        <strong>Öneri: {rows.find((r) => r.id === report.oneri.id)?.name.replace(/\.$/, "")}.</strong> {report.oneri.gerekce}
        <div style={{ marginTop: 6 }}>{report.ozet}</div>
      </div>
      <div className="card" style={{ overflowX: "auto", padding: 0 }}>
        <table className="compare-table">
          <thead>
            <tr>
              <th style={{ minWidth: 130 }}></th>
              {rows.map((r) => (
                <th key={r.id} className={r.id === report.oneri.id ? "best" : ""} style={{ minWidth: 230 }}>
                  <Link href={`/magaza/${r.id}`}>{r.name}</Link>
                  <div className="subtle" style={{ fontWeight: 400 }}>{r.city}{r.manufacturer ? " · Üretici" : ""}</div>
                  {r.id === report.oneri.id && <span className="badge badge-ok">AI önerisi</span>}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {ROWS.map(([k, label]) => (
              <tr key={k}>
                <th scope="row" className="ct-label">{label}</th>
                {rows.map((r) => <td key={r.id} className={r.id === report.oneri.id ? "best" : ""}>{cell(r, k)}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {report.sorulacaklar.length > 0 && (
        <div className="card card-flat stack" style={{ padding: 18 }}>
          <div className="eyebrow">Tedarikçilere sorun</div>
          <ul className="reject-list">{report.sorulacaklar.map((s) => <li key={s}>{s}</li>)}</ul>
        </div>
      )}
      <SourceTag source={data.source} what="Yorum ve öneri" />
    </div>
  );
}

// ───────────── Denetim ─────────────
export interface VetResult {
  seller: { id: string; name: string; city: string; district: string | null; manufacturerBadge: boolean; sellerKind: string | null; verificationStatus: string };
  trust: TrustView;
  capability: Record<string, unknown>;
  checks: { label: string; status: "ok" | "warn" | "bad"; detail: string }[];
  docs: { id: string; label: string; verdict: string; validUntil: string | null; source: string; rules: { key: string; label: string; status: string; detail: string }[] }[];
  rating: { avg: number; n: number } | null;
  report: { degerlendirme: string; riskler: string[]; sorulacaklar: string[] };
  source: string;
}

const ICON = { ok: "✓", warn: "!", bad: "✗" } as const;
const TONE = { ok: "rule-ok", warn: "rule-warn", bad: "rule-bad" } as const;

export function VetView({ data }: { data: VetResult }) {
  return (
    <div className="grid-2" style={{ alignItems: "start" }}>
      <div className="stack">
        <div className="card stack">
          <div className="row-between" style={{ alignItems: "flex-start" }}>
            <div>
              <div className="eyebrow">Tedarikçi denetimi</div>
              <h3 style={{ margin: "4px 0 2px" }}><Link href={`/magaza/${data.seller.id}`}>{data.seller.name}</Link></h3>
              <span className="subtle">{data.seller.city}{data.seller.district ? ` / ${data.seller.district}` : ""}</span>
            </div>
            <ScoreRing value={data.trust.score} label="Güven" />
          </div>
          <p style={{ margin: 0 }}>{data.report.degerlendirme}</p>
          <ul className="rule-list">
            {data.checks.map((c) => (
              <li key={c.label}>
                <span className={TONE[c.status]}>{ICON[c.status]}</span>
                <span><strong>{c.label}</strong> <span className="subtle">— {c.detail}</span></span>
              </li>
            ))}
          </ul>
          <SourceTag source={data.source} what="Değerlendirme" />
        </div>
      </div>
      <div className="stack">
        {data.report.riskler.length > 0 && (
          <div className="card stack">
            <div className="eyebrow">Riskler</div>
            <ul className="reject-list">{data.report.riskler.map((r) => <li key={r}>{r}</li>)}</ul>
          </div>
        )}
        <div className="card stack">
          <div className="eyebrow">Sorulacaklar</div>
          <ul className="reject-list">{data.report.sorulacaklar.map((r) => <li key={r}>{r}</li>)}</ul>
        </div>
        {data.docs.length > 0 && (
          <div className="card stack">
            <div className="eyebrow">AI kontrolünden geçen belgeler</div>
            {data.docs.map((d) => (
              <details key={d.id}>
                <summary className="row-between" style={{ cursor: "pointer" }}>
                  <span>{d.label}</span>
                  <span className={`badge ${d.verdict === "tutarli" ? "badge-ok" : d.verdict === "tutarsiz" ? "badge-danger" : "badge-warn"}`}>{d.verdict === "tutarli" ? "Tutarlı" : d.verdict === "tutarsiz" ? "Tutarsız" : "İncelenmeli"}</span>
                </summary>
                <RuleList rules={d.rules} />
              </details>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

export function RuleList({ rules }: { rules: { key: string; label: string; status: string; detail: string }[] }) {
  const t = (s: string) => (s === "gecti" ? "ok" : s === "kaldi" ? "bad" : "warn") as "ok" | "bad" | "warn";
  return (
    <ul className="rule-list" style={{ marginTop: 8 }}>
      {rules.map((r) => (
        <li key={r.key}>
          <span className={TONE[t(r.status)]}>{ICON[t(r.status)]}</span>
          <span>{r.label} <span className="subtle">— {r.detail}</span></span>
        </li>
      ))}
    </ul>
  );
}

// ───────────── Pazarlık ─────────────
export interface NegotiationResult {
  quote: { id: string; unitPrice: number; leadTimeDays: number; sellerOrgId: string; productId: string | null; sellerName: string };
  rfq: { id: string; title: string; quantity: number; unit: string; targetUnitPrice: number | null };
  numbers: { counter: number; gap: number; savingTotal: number; floor: number; tierPrice: number | null; tierNote: string | null; bestOther: number | null };
  levers: string[];
  report: { mesaj: string; taktik: string[] };
  source: string;
}

export function NegotiationView({ data, onSend, sending, sent }: { data: NegotiationResult; onSend?: (text: string) => void; sending?: boolean; sent?: boolean }) {
  const [text, setText] = useState(data.report.mesaj);
  return (
    <div className="grid-2" style={{ alignItems: "start" }}>
      <div className="card stack">
        <div className="eyebrow">{data.quote.sellerName} · teklif</div>
        <div className="row" style={{ gap: 24, flexWrap: "wrap" }}>
          <div><div className="muted">Teklif</div><span className="price num">{formatTL(data.quote.unitPrice)}</span></div>
          <div><div className="muted">Önerilen karşı teklif</div><span className="price num" style={{ color: "var(--copper)" }}>{formatTL(data.numbers.counter)}</span></div>
          <div><div className="muted">Toplam tasarruf</div><strong className="num">{formatTL(data.numbers.savingTotal)}</strong></div>
        </div>
        <div className="breakdown">
          <span className="subtle">Hedef fiyatınız</span><span className="num">{data.rfq.targetUnitPrice != null ? formatTL(data.rfq.targetUnitPrice) : "—"}</span>
          <span className="subtle">En iyi diğer teklif</span><span className="num">{data.numbers.bestOther != null ? formatTL(data.numbers.bestOther) : "—"}</span>
          <span className="subtle">Satıcının katalog kademesi</span><span className="num">{data.numbers.tierPrice != null ? formatTL(data.numbers.tierPrice) : "—"}</span>
        </div>
        {data.numbers.tierNote && <div className="subtle">{data.numbers.tierNote}</div>}
        <div className="eyebrow">Kozlarınız</div>
        <ul className="reject-list">{data.levers.map((l) => <li key={l}>{l}</li>)}</ul>
        <div className="eyebrow">Taktik</div>
        <ul className="reject-list">{data.report.taktik.map((l) => <li key={l}>{l}</li>)}</ul>
      </div>
      <div className="card stack">
        <div className="eyebrow">Satıcıya mesaj taslağı</div>
        <textarea rows={8} value={text} onChange={(e) => setText(e.target.value)} />
        <SourceTag source={data.source} what="Mesaj" />
        {onSend && (
          <div className="row" style={{ flexWrap: "wrap" }}>
            <button className="btn btn-primary" disabled={sending || sent || !text.trim()} onClick={() => onSend(text.trim())}>
              {sent ? "Gönderildi" : sending ? "Gönderiliyor…" : "Mesajlarda gönder"}
            </button>
            <span className="subtle">Mesaj platform içinden gider; gönderme kararı sizde.</span>
          </div>
        )}
      </div>
    </div>
  );
}
