"use client";

import { formatTL } from "@tedarikhub/shared";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { ComparisonView, MatchCard, NegotiationView, RejectedList, SourceTag, TrustBadge, type ComparisonResult, type Match, type NegotiationResult, type Rejected } from "@/components/connectus";
import { fmtBps, fmtDate, PageHead, useLoad } from "@/components/dashboard";
import { aiErrorText, ErrorBox, RequireRole } from "@/components/ui";
import { api, errMsg } from "@/lib/api";
import { QUOTE_STATUS, RFQ_STATUS, type BuyerRfqDetail, type Quote } from "../shared";

function NextSteps({ quote }: { quote: Quote }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const message = async () => {
    setBusy(true);
    setError(null);
    try {
      const conv = await api<{ id: string }>("/conversations", {
        body: { sellerOrgId: quote.sellerOrgId, productId: quote.productId ?? undefined },
      });
      router.push(`/mesajlar/${conv.id}`);
    } catch (e) {
      setError(errMsg(e));
      setBusy(false);
    }
  };
  return (
    <div className="card stack" style={{ borderColor: "var(--line-2)" }}>
      <div className="eyebrow">Sonraki adımlar</div>
      <p style={{ margin: 0 }}>
        <strong>{quote.seller.legalName}</strong> teklifini kabul ettiniz ({formatTL(quote.unitPrice)} / birim, {quote.leadTimeDays} gün termin).
        Diğer teklifler otomatik olarak reddedildi.
      </p>
      <ol className="subtle" style={{ margin: 0, paddingLeft: 18 }}>
        <li>Satıcıyla platform üzerinden detayları (renk, baskı, paketleme) netleştirin.</li>
        <li>{quote.product ? "Ürün sayfasından siparişinizi ödeme güvenceli olarak verin." : "Satıcıdan ürünü kataloğa eklemesini isteyin; siparişi ödeme güvenceli verin."}</li>
      </ol>
      <div className="row" style={{ flexWrap: "wrap" }}>
        <button className="btn btn-primary" onClick={message} disabled={busy}>{busy ? "Açılıyor…" : "Satıcıya mesaj yaz"}</button>
        {quote.product && (
          <Link className="btn" href={`/urun/${quote.product.id}`}>Ürün sayfasına git: {quote.product.title}</Link>
        )}
      </div>
      <ErrorBox error={error} />
    </div>
  );
}

interface MatchesResult {
  hs: { code: string; formatted: string; title: string | null } | null;
  request: { certifications: string[]; leadTimeDays: number | null; period: string };
  matches: Match[];
  rejected: Rejected[];
  rejectedCount: number;
  explainSource: string;
}

/** ConnectUs: talebe uygun üreticiler (S skoru), elenenler ve nedenleri */
function AiMatches({ rfqId, quotedIds }: { rfqId: string; quotedIds: string[] }) {
  const router = useRouter();
  const { data, error } = useLoad<MatchesResult>(`/rfqs/${rfqId}/matches`);
  const [busy, setBusy] = useState<string | null>(null);
  const message = async (sellerOrgId: string) => {
    setBusy(sellerOrgId);
    try {
      const conv = await api<{ id: string }>("/conversations", { body: { sellerOrgId } });
      router.push(`/mesajlar/${conv.id}`);
    } catch {
      setBusy(null);
    }
  };
  if (error) return <ErrorBox error={error} />;
  if (!data) return <div className="card empty">AI uygun üreticileri arıyor…</div>;
  return (
    <div className="stack">
      <div className="row-between" style={{ flexWrap: "wrap", marginTop: 8 }}>
        <h3 style={{ margin: 0 }}>AI eşleşen üreticiler ({data.matches.length})</h3>
        <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
          {data.hs && <span className="badge" title={data.hs.title ?? ""}>HS {data.hs.formatted}</span>}
          {data.request.certifications.map((c) => <span key={c} className="badge badge-brand">{c.replace("_", " ")} şartı</span>)}
          <SourceTag source={data.explainSource} what="Gerekçeler" />
        </div>
      </div>
      <p className="subtle" style={{ margin: 0 }}>
        Sert filtre (ürün grubu, kapasite, minimum sipariş, belge, termin, teslim bölgesi) → uyum skoru S = 0,35 ürün + 0,25 kapasite + 0,25 güven + 0,15 metin benzerliği. Karar kodda; AI yalnızca gerekçeyi yazar.
      </p>
      {data.matches.length === 0 ? (
        <div className="card empty">Şartlara uyan üretici bulunamadı. Elenenlerin nedenlerine bakıp şartları gevşetebilirsiniz.</div>
      ) : (
        <div className="card">
          {data.matches.slice(0, 6).map((m) => (
            <MatchCard
              key={m.orgId}
              m={m}
              actions={
                quotedIds.includes(m.orgId) ? (
                  <span className="badge badge-info">Teklif verdi</span>
                ) : (
                  <button className="btn btn-sm" disabled={busy !== null} onClick={() => message(m.orgId)}>{busy === m.orgId ? "…" : "Mesajla teklif iste"}</button>
                )
              }
            />
          ))}
        </div>
      )}
      <RejectedList items={data.rejected} total={data.rejectedCount} />
    </div>
  );
}

function Detail() {
  const { id } = useParams<{ id: string }>();
  const { data: rfq, error: loadError, reload } = useLoad<BuyerRfqDetail>(`/rfqs/${id}`);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [trust, setTrust] = useState<Record<string, { score: number; verifiedDocs: string[] }>>({});
  const [compare, setCompare] = useState<ComparisonResult | null>(null);
  const [neg, setNeg] = useState<NegotiationResult | null>(null);
  const [aiBusy, setAiBusy] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const router = useRouter();
  const sellerIds = rfq?.quotes.map((q) => q.sellerOrgId).join(",") ?? "";
  useEffect(() => {
    if (!sellerIds) return;
    api<Record<string, { score: number; verifiedDocs: string[] }>>(`/orgs/trust?ids=${sellerIds}`).then(setTrust).catch(() => {});
  }, [sellerIds]);

  const runCompare = async () => {
    setAiBusy("compare");
    setError(null);
    try {
      setCompare(await api<ComparisonResult>("/ai/compare", { body: { rfqId: id } }));
    } catch (e) {
      setError(aiErrorText(e));
    } finally {
      setAiBusy(null);
    }
  };
  const runNegotiate = async (q: Quote) => {
    setAiBusy(q.id);
    setError(null);
    setSent(false);
    try {
      setNeg(await api<NegotiationResult>("/ai/negotiate", { body: { rfqId: id, quoteId: q.id } }));
    } catch (e) {
      setError(aiErrorText(e));
    } finally {
      setAiBusy(null);
    }
  };
  const sendNegotiation = async (text: string) => {
    if (!neg) return;
    setAiBusy("send");
    try {
      const conv = await api<{ id: string }>("/conversations", { body: { sellerOrgId: neg.quote.sellerOrgId, productId: neg.quote.productId ?? undefined } });
      await api(`/conversations/${conv.id}/messages`, { body: { body: text } });
      setSent(true);
      router.push(`/mesajlar/${conv.id}`);
    } catch (e) {
      setError(aiErrorText(e));
    } finally {
      setAiBusy(null);
    }
  };

  const accept = async (q: Quote) => {
    if (!confirm(`${q.seller.legalName} teklifini kabul etmek istiyor musunuz? Diğer teklifler reddedilecek.`)) return;
    setBusy(q.id);
    setError(null);
    try {
      await api(`/rfqs/${id}/quotes/${q.id}/accept`, { method: "POST", body: {} });
      reload();
    } catch (e) {
      setError(errMsg(e));
    } finally {
      setBusy(null);
    }
  };

  const close = async () => {
    if (!confirm("Talebi kapatmak istiyor musunuz? Yeni teklif alınmayacak.")) return;
    setBusy("close");
    setError(null);
    try {
      await api(`/rfqs/${id}/close`, { method: "POST", body: {} });
      reload();
    } catch (e) {
      setError(errMsg(e));
    } finally {
      setBusy(null);
    }
  };

  if (loadError) return <ErrorBox error={loadError} />;
  if (!rfq) return <div className="empty">Yükleniyor…</div>;

  const quotes = rfq.quotes;
  const minPrice = quotes.length ? Math.min(...quotes.map((q) => q.unitPrice)) : null;
  const minLead = quotes.length ? Math.min(...quotes.map((q) => q.leadTimeDays)) : null;
  const accepted = quotes.find((q) => q.status === "ACCEPTED");
  const st = RFQ_STATUS[rfq.status];

  return (
    <div className="stack">
      <div>
        <Link href="/hesabim/teklifler" className="subtle">← Teklif talepleri</Link>
      </div>
      <PageHead eyebrow="Hesabım · Teklif talebi" title={rfq.title}>
        <span className={`badge ${st.tone}`}>{st.label}</span>
        {rfq.status === "OPEN" && (
          <button className="btn btn-sm" onClick={close} disabled={busy !== null}>Talebi kapat</button>
        )}
      </PageHead>

      <div className="card">
        <div className="grid-2">
          <div className="stack" style={{ gap: 6 }}>
            <div><span className="muted">Miktar: </span><strong className="num">{rfq.quantity.toLocaleString("tr-TR")} {rfq.unit}</strong></div>
            <div><span className="muted">Kategori: </span>{rfq.category ? `${rfq.category.sector} · ${rfq.category.name}` : "—"}</div>
            <div><span className="muted">Hedef birim fiyat: </span>{rfq.targetUnitPrice !== null ? <span className="num">{formatTL(rfq.targetUnitPrice)} <span className="subtle">(KDV hariç)</span></span> : "—"}</div>
          </div>
          <div className="stack" style={{ gap: 6 }}>
            <div><span className="muted">Teslim şehri: </span>{rfq.deliveryCity ?? "—"}</div>
            <div><span className="muted">Termin: </span>{fmtDate(rfq.neededBy)}</div>
            <div><span className="muted">Oluşturma: </span>{fmtDate(rfq.createdAt)}</div>
          </div>
        </div>
        {rfq.description && <p className="subtle" style={{ marginBottom: 0, whiteSpace: "pre-wrap" }}>{rfq.description}</p>}
      </div>

      <ErrorBox error={error} />
      {accepted && <NextSteps quote={accepted} />}

      <div className="row-between" style={{ flexWrap: "wrap", marginTop: 8 }}>
        <h3 style={{ margin: 0 }}>Gelen teklifler ({quotes.length})</h3>
        {quotes.length > 0 && (
          <button className="btn btn-sm" onClick={runCompare} disabled={aiBusy !== null}>
            <span className="status-dot" /> &nbsp;{aiBusy === "compare" ? "Karşılaştırılıyor…" : "AI ile karşılaştır"}
          </button>
        )}
      </div>
      {compare && <ComparisonView data={compare} />}
      {quotes.length === 0 ? (
        <div className="card empty">
          {rfq.status === "OPEN" ? "Henüz teklif gelmedi. İlgili sektördeki satıcılar talebinizi görüyor." : "Bu talebe teklif gelmedi."}
        </div>
      ) : (
        <div className="card" style={{ overflowX: "auto" }}>
          <table>
            <thead>
              <tr>
                <th>Satıcı</th>
                <th className="r">Birim fiyat</th>
                <th className="r">Toplam</th>
                <th className="r">Termin</th>
                <th>Not</th>
                <th className="r">Tamamlanan sipariş</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {quotes.map((q) => {
                const cheapest = q.unitPrice === minPrice && quotes.length > 1;
                const fastest = q.leadTimeDays === minLead && quotes.length > 1;
                const qs = QUOTE_STATUS[q.status];
                return (
                  <tr key={q.id} style={q.status === "REJECTED" ? { opacity: 0.55 } : undefined}>
                    <td>
                      <div style={{ fontWeight: 600 }}>{q.seller.legalName}</div>
                      <div className="row" style={{ gap: 6, flexWrap: "wrap", marginTop: 4 }}>
                        <span className="subtle">{q.seller.city}</span>
                        {q.seller.manufacturerBadge ? (
                          <span className="badge badge-brand">Üretici · Fabrika</span>
                        ) : (
                          <span className="badge">{q.seller.sellerKind === "MANUFACTURER" ? "Üretici" : "Toptancı"}</span>
                        )}
                        {q.seller.responseRateBps !== null && <span className="subtle">Yanıt {fmtBps(q.seller.responseRateBps)}</span>}
                        <TrustBadge score={trust[q.sellerOrgId]?.score} docs={trust[q.sellerOrgId]?.verifiedDocs} />
                      </div>
                      {q.product && (
                        <div className="subtle" style={{ marginTop: 4 }}>
                          Ürün: <Link href={`/urun/${q.product.id}`}>{q.product.title}</Link>
                        </div>
                      )}
                    </td>
                    <td className="r">
                      <span className="price num">{formatTL(q.unitPrice)}</span>
                      {cheapest && <div><span className="badge badge-ok">En uygun</span></div>}
                    </td>
                    <td className="r num">{formatTL(q.unitPrice * rfq.quantity)}</td>
                    <td className="r">
                      <span className="num">{q.leadTimeDays} gün</span>
                      {fastest && <div><span className="badge badge-info">En hızlı</span></div>}
                    </td>
                    <td className="subtle" style={{ maxWidth: 240, whiteSpace: "pre-wrap" }}>{q.note ?? "—"}</td>
                    <td className="r num">{q.seller.completedOrderCount}</td>
                    <td className="r">
                      {rfq.status === "OPEN" ? (
                        <div className="stack" style={{ gap: 6, alignItems: "flex-end" }}>
                          <button className="btn btn-sm btn-accent" onClick={() => accept(q)} disabled={busy !== null}>
                            {busy === q.id ? "…" : "Bu teklifi kabul et"}
                          </button>
                          <button className="btn btn-sm btn-ghost" onClick={() => runNegotiate(q)} disabled={aiBusy !== null}>
                            {aiBusy === q.id ? "Hazırlanıyor…" : "AI pazarlık"}
                          </button>
                        </div>
                      ) : (
                        <span className={`badge ${qs.tone}`}>{qs.label}</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <p className="subtle" style={{ marginBottom: 0 }}>Fiyatlar KDV hariç birim fiyattır; toplam = birim fiyat × {rfq.quantity.toLocaleString("tr-TR")} {rfq.unit}.</p>
        </div>
      )}
      {neg && <NegotiationView key={neg.quote.id} data={neg} onSend={sendNegotiation} sending={aiBusy === "send"} sent={sent} />}
      {rfq.status === "OPEN" && <AiMatches rfqId={rfq.id} quotedIds={quotes.map((q) => q.sellerOrgId)} />}
    </div>
  );
}

export default function Page() {
  return (
    <RequireRole roles={["BUYER"]}>
      <Detail />
    </RequireRole>
  );
}
