"use client";

import { formatTL } from "@tedarikhub/shared";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useState } from "react";
import { fmtBps, fmtDate, PageHead, useLoad } from "@/components/dashboard";
import { ErrorBox, RequireRole } from "@/components/ui";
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

function Detail() {
  const { id } = useParams<{ id: string }>();
  const { data: rfq, error: loadError, reload } = useLoad<BuyerRfqDetail>(`/rfqs/${id}`);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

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

      <h3 style={{ margin: "8px 0 0" }}>Gelen teklifler ({quotes.length})</h3>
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
                        <button className="btn btn-sm btn-accent" onClick={() => accept(q)} disabled={busy !== null}>
                          {busy === q.id ? "…" : "Bu teklifi kabul et"}
                        </button>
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
