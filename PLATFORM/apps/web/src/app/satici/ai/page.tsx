"use client";

import { formatTL } from "@tedarikhub/shared";
import Link from "next/link";
import { useState } from "react";
import { fmtDate, PageHead, useLoad } from "@/components/dashboard";
import { cert, ScoreRing, SourceTag, TrustCard, type TrustView } from "@/components/connectus";
import { aiErrorText, ErrorBox } from "@/components/ui";
import { Icon, type IconName } from "@/components/icons";
import { api } from "@/lib/api";

/** Üretici AI Asistanı (ConnectUs üretici AI Modu): fırsatlar, profil ve güven, teklif asistanı. */
interface Opp {
  id: string;
  title: string;
  quantity: number;
  unit: string;
  deliveryCity: string | null;
  neededBy: string | null;
  targetUnitPrice: number | null;
  buyer: { masked: string; city: string };
  certifications: string[];
  quoted: boolean;
  fit: { pass: boolean; score: number | null; reasons: string[]; facts: string[] };
}
interface Opps {
  fitting: Opp[];
  near: Opp[];
  total: number;
  trustScore: number;
}
interface Health {
  name: string;
  trust: TrustView;
  potential: number;
  missing: string[];
  actions: { title: string; detail: string; gain: number; href: string }[];
  rejections: { reason: string; count: number }[];
  stats: { fitting: number; near: number; open: number };
}
interface Suggestion {
  rfq: { id: string; title: string; quantity: number; unit: string; targetUnitPrice: number | null };
  fit: { pass: boolean; score: number | null; reasons: string[]; facts: string[] };
  catalog: { title: string; unitPrice: number; packs: number } | null;
  band: { min: number; median: number; max: number; n: number } | null;
  suggested: { low: number; high: number } | null;
  leadTimeDays: number | null;
  leadNote: string;
  capacityNote: string;
  note: string;
  source: string;
  alreadyQuoted: { unitPrice: number; leadTimeDays: number } | null;
}

type Tab = "firsat" | "profil" | "teklif";
const TABS: { k: Tab; title: string; text: string; icon: IconName; qs: string[] }[] = [
  { k: "firsat", title: "Fırsatlar", text: "Şartlarına uyduğun açık talepler", icon: "search", qs: ["Bana uygun hangi talepler var?", "Hangi taleplere neden giremiyorum?"] },
  { k: "profil", title: "Profil ve güven", text: "Güven skorunu artıracak adımlar", icon: "shield", qs: ["Güven skorumu nasıl artırırım?", "Hangi belgeyi yüklemeliyim?"] },
  { k: "teklif", title: "Geri teklif asistanı", text: "Fiyat aralığı, termin ve not", icon: "wallet", qs: ["Bu talebe ne fiyat vermeliyim?", "Teklif notumu yaz"] },
];

export default function SellerAi() {
  const [tab, setTab] = useState<Tab>("firsat");
  const { data: opps, error: oppErr } = useLoad<Opps>("/seller/ai/opportunities");
  const { data: health, error: healthErr } = useLoad<Health>(tab === "profil" ? "/seller/ai/health" : null);
  const [sug, setSug] = useState<Suggestion | null>(null);
  const [sugFor, setSugFor] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const suggest = async (rfqId: string) => {
    setTab("teklif");
    setSugFor(rfqId);
    setError(null);
    try {
      setSug(await api<Suggestion>("/seller/ai/offer-suggest", { body: { rfqId } }));
    } catch (e) {
      setError(aiErrorText(e));
    } finally {
      setSugFor(null);
    }
  };

  return (
    <div className="stack-lg">
      <PageHead eyebrow="Firmam · AI" title="AI" accent="asistan">
        <Link className="btn btn-sm" href="/satici/profil-ai">Profil ve belgeler</Link>
      </PageHead>
      <p className="subtle" style={{ margin: 0 }}>
        Alıcıların açık taleplerini profilinize göre süzer, güven skorunuzu nasıl artıracağınızı gösterir ve teklif fiyatı önerir. Hesaplar koddadır;
        notları Muse Glimmer yazar (model yoksa kural yedeği). Her çağrı üst menüdeki AI panelinde görünür.
      </p>

      <div className="aimode-tabs aimode-row cols-3" role="tablist" aria-label="AI asistan">
        {TABS.map((t) => (
          <button key={t.k} className={`aimode-tab${tab === t.k ? " active" : ""}`} onClick={() => setTab(t.k)} aria-pressed={tab === t.k}>
            <span className="aimode-ico"><Icon name={t.icon} size={20} /></span>
            {t.k === "firsat" && opps && opps.fitting.length > 0 && <span className="aimode-count">{opps.fitting.length}</span>}
            <strong>{t.title}</strong>
            <span className="subtle">{t.text}</span>
          </button>
        ))}
      </div>
      <div className="template-qs">
        <span className="qs-label">Hızlı sor</span>
        {TABS.find((t) => t.k === tab)!.qs.map((q) => (
          <button
            key={q}
            className="chip"
            onClick={() => {
              if (tab === "teklif" && opps?.fitting[0]) void suggest(opps.fitting.find((o) => !o.quoted)?.id ?? opps.fitting[0].id);
              const el = document.getElementById(`sec-${tab}`);
              el?.scrollIntoView({ behavior: "smooth", block: "start" });
            }}
          >
            <Icon name="spark" size={14} />
            {q}
            <span className="q-go"><Icon name="arrow" size={14} /></span>
          </button>
        ))}
      </div>
      <ErrorBox error={error ?? oppErr ?? healthErr} />

      {tab === "firsat" && (
        <div className="stack" id="sec-firsat">
          {!opps && <div className="empty">Talepler taranıyor…</div>}
          {opps && (
            <>
              <div className="subtle">{opps.total} açık talep tarandı · {opps.fitting.length} talebin şartlarına uyuyorsunuz · {opps.near.length} talebe tek bir şart yüzünden giremiyorsunuz</div>
              {opps.fitting.length === 0 && <div className="card empty">Şu an şartlarına uyduğunuz açık talep yok. Profil ve güven sekmesine bakın.</div>}
              {opps.fitting.map((o) => (
                <div key={o.id} className="card match-card">
                  <ScoreRing value={o.fit.score ?? 0} label="Uyum" />
                  <div className="stack" style={{ flex: 1, gap: 6 }}>
                    <div className="row-between" style={{ alignItems: "flex-start", flexWrap: "wrap" }}>
                      <div>
                        <strong>{o.title}</strong>
                        <div className="subtle">{o.buyer.masked} · {o.buyer.city} · {o.quantity.toLocaleString("tr-TR")} {o.unit}{o.deliveryCity ? ` → ${o.deliveryCity}` : ""} · termin {fmtDate(o.neededBy)}</div>
                      </div>
                      <div className="row" style={{ gap: 6 }}>
                        {o.certifications.map((c) => <span key={c} className="badge badge-brand">{cert(c)}</span>)}
                        {o.quoted ? <span className="badge badge-info">Geri teklif verdiniz</span> : null}
                      </div>
                    </div>
                    <div className="subtle">{o.fit.facts.join(" · ")}</div>
                    <div className="row" style={{ flexWrap: "wrap" }}>
                      <button className="btn btn-sm" onClick={() => suggest(o.id)} disabled={sugFor !== null}>{sugFor === o.id ? "Hesaplanıyor…" : "Fiyat öner"}</button>
                      {!o.quoted && <Link className="btn btn-sm btn-accent" href={`/satici/teklifler?q=${encodeURIComponent(o.title.split(" ").slice(0, 3).join(" "))}`}>Geri teklif ver</Link>}
                    </div>
                  </div>
                </div>
              ))}
              {opps.near.length > 0 && (
                <div className="card card-flat stack" style={{ padding: 18 }}>
                  <div className="eyebrow">Tek şart yüzünden giremediğiniz talepler</div>
                  <ul className="reject-list">
                    {opps.near.map((o) => (
                      <li key={o.id}><strong>{o.title}</strong>: {o.fit.reasons[0]}</li>
                    ))}
                  </ul>
                </div>
              )}
            </>
          )}
        </div>
      )}

      {tab === "profil" && (
        <div className="grid-2" style={{ alignItems: "start" }} id="sec-profil">
          {!health && <div className="empty">Hesaplanıyor…</div>}
          {health && (
            <>
              <TrustCard trust={health.trust} title="Güven skorunuz">
                <div className="subtle">Aşağıdaki adımlarla ulaşabileceğiniz skor: <strong>{health.potential}</strong></div>
              </TrustCard>
              <div className="stack">
                <div className="card stack">
                  <div className="eyebrow">Yapılacaklar</div>
                  {health.actions.length === 0 && <div className="subtle">Her şey tamam görünüyor.</div>}
                  {health.actions.map((a) => (
                    <Link key={a.title} href={a.href} className="card card-flat" style={{ padding: "12px 16px", display: "block" }}>
                      <div className="row-between">
                        <strong>{a.title}</strong>
                        {a.gain > 0 ? <span className="badge badge-ok">+{a.gain} puan</span> : <span className="badge">Rozet</span>}
                      </div>
                      <div className="subtle">{a.detail}</div>
                    </Link>
                  ))}
                </div>
                {health.rejections.length > 0 && (
                  <div className="card stack">
                    <div className="eyebrow">Açık taleplerde en sık elenme nedeniniz</div>
                    <ul className="reject-list">{health.rejections.map((r) => <li key={r.reason}>{r.reason} <span className="subtle">({r.count} talep)</span></li>)}</ul>
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      )}

      {tab === "teklif" && (
        <div className="stack" id="sec-teklif">
          {opps && opps.fitting.length > 0 && (
            <div className="chips">
              {opps.fitting.map((o) => (
                <button key={o.id} className={`chip${sug?.rfq.id === o.id ? " active" : ""}`} onClick={() => suggest(o.id)} disabled={sugFor !== null}>
                  {o.title.length > 48 ? `${o.title.slice(0, 46)}…` : o.title}
                </button>
              ))}
            </div>
          )}
          {!sug && <div className="card empty">{sugFor ? "Hesaplanıyor…" : "Bir talep seçin; fiyat aralığı, termin ve teklif notu hazırlansın."}</div>}
          {sug && (
            <div className="grid-2" style={{ alignItems: "start" }}>
              <div className="card stack">
                <div className="eyebrow">{sug.rfq.quantity.toLocaleString("tr-TR")} {sug.rfq.unit}</div>
                <h3 style={{ margin: 0 }}>{sug.rfq.title}</h3>
                <div className="row" style={{ gap: 24, flexWrap: "wrap" }}>
                  <div><div className="muted">Önerilen birim fiyat</div><span className="price num">{sug.suggested ? `${formatTL(sug.suggested.low)} – ${formatTL(sug.suggested.high)}` : "—"}</span></div>
                  <div><div className="muted">Alıcının hedefi</div><strong className="num">{sug.rfq.targetUnitPrice != null ? formatTL(sug.rfq.targetUnitPrice) : "—"}</strong></div>
                </div>
                <div className="breakdown">
                  <span className="subtle">Kataloğunuzdaki kademe</span><span>{sug.catalog ? `${formatTL(sug.catalog.unitPrice)} (${sug.catalog.title})` : "—"}</span>
                  <span className="subtle">Benzer taleplere verilen</span><span>{sug.band ? `${formatTL(sug.band.min)} – ${formatTL(sug.band.max)} (${sug.band.n} geri teklif)` : "—"}</span>
                  <span className="subtle">Termin</span><span>{sug.leadNote}</span>
                  <span className="subtle">Kapasite</span><span>{sug.capacityNote}</span>
                </div>
                {sug.alreadyQuoted && <div className="alert alert-info">Bu talebe {formatTL(sug.alreadyQuoted.unitPrice)} / {sug.alreadyQuoted.leadTimeDays} gün geri teklif verdiniz.</div>}
              </div>
              <div className="card stack">
                <div className="eyebrow">Geri teklif notu taslağı</div>
                <p style={{ margin: 0, whiteSpace: "pre-wrap" }}>{sug.note}</p>
                <SourceTag source={sug.source} what="Not" />
                {!sug.alreadyQuoted && (
                  <Link className="btn btn-accent" href={`/satici/teklifler?q=${encodeURIComponent(sug.rfq.title.split(" ").slice(0, 3).join(" "))}`}>Talepler sayfasında geri teklif ver</Link>
                )}
                <span className="subtle">Talepler sayfasındaki “AI ile öner” düğmesi aynı öneriyi forma doldurur.</span>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
