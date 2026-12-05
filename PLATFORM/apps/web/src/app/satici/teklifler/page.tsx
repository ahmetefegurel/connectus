"use client";

import { formatTL, tlToKurus } from "@tedarikhub/shared";
import { Suspense, useEffect, useState, type FormEvent } from "react";
import { useSearchParams } from "next/navigation";
import { fmtDate, PageHead, useLoad } from "@/components/dashboard";
import { SourceTag } from "@/components/connectus";
import { aiErrorText, ErrorBox, RequireRole } from "@/components/ui";
import { api, errMsg } from "@/lib/api";
import { QUOTE_STATUS, type QuoteStatus, type RfqBase } from "../../hesabim/teklifler/shared";

interface MyQuote {
  id: string;
  productId: string | null;
  unitPrice: number;
  leadTimeDays: number;
  note: string | null;
  status: QuoteStatus;
  createdAt: string;
}

interface SellerRfq extends RfqBase {
  buyer: { masked: string; city: string };
  quoteCount: number;
  myQuote: MyQuote | null;
  sectorMatch: boolean;
  /** ConnectUs: bu talebe uygunluğum (S skoru) ya da elenme nedenim */
  fit: { pass: boolean; score: number | null; reasons: string[]; facts: string[] } | null;
}

interface OfferSuggestion {
  suggested: { low: number; high: number } | null;
  band: { min: number; median: number; max: number; n: number } | null;
  catalog: { productId: string; title: string; unitPrice: number; packs: number } | null;
  leadTimeDays: number | null;
  leadNote: string;
  capacityNote: string;
  note: string;
  source: string;
}

interface MyProduct {
  id: string;
  title: string;
  status: string;
}

function QuoteForm({ rfq, products, onSent }: { rfq: SellerRfq; products: MyProduct[]; onSent: () => void }) {
  const [price, setPrice] = useState("");
  const [lead, setLead] = useState("");
  const [productId, setProductId] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sug, setSug] = useState<OfferSuggestion | null>(null);
  const [sugBusy, setSugBusy] = useState(false);

  const suggest = async () => {
    setSugBusy(true);
    setError(null);
    try {
      const r = await api<OfferSuggestion>("/seller/ai/offer-suggest", { body: { rfqId: rfq.id } });
      setSug(r);
      if (r.suggested && !price) setPrice(String(r.suggested.high / 100).replace(".", ","));
      if (r.leadTimeDays != null && !lead) setLead(String(Math.min(90, r.leadTimeDays)));
      if (r.catalog && !productId) setProductId(r.catalog.productId);
      if (!note) setNote(r.note);
    } catch (e) {
      setError(aiErrorText(e));
    } finally {
      setSugBusy(false);
    }
  };

  const priceNum = Number(price.replace(",", "."));
  const total = price && Number.isFinite(priceNum) && priceNum > 0 ? tlToKurus(priceNum) * rfq.quantity : null;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    const leadNum = Number(lead);
    if (!Number.isFinite(priceNum) || priceNum <= 0) return setError("Birim fiyat geçersiz.");
    if (!Number.isInteger(leadNum) || leadNum < 0 || leadNum > 90) return setError("Termin 0–90 gün arasında olmalı.");
    setBusy(true);
    try {
      await api(`/rfqs/${rfq.id}/quotes`, {
        body: {
          unitPrice: tlToKurus(priceNum),
          leadTimeDays: leadNum,
          productId: productId || undefined,
          note: note.trim() || undefined,
        },
      });
      onSent();
    } catch (err) {
      setError(errMsg(err));
      setBusy(false);
    }
  };

  return (
    <form className="stack" onSubmit={submit} style={{ gap: 0, borderTop: "1px solid var(--line)", paddingTop: 14 }}>
      <div className="ai-box stack" style={{ marginBottom: 14 }}>
        <div className="row-between" style={{ flexWrap: "wrap" }}>
          <span><strong>Teklif asistanı</strong> <span className="subtle">— fiyat aralığı, termin ve not önerir</span></span>
          <button type="button" className="btn btn-sm" onClick={suggest} disabled={sugBusy}>{sugBusy ? "Hesaplanıyor…" : sug ? "Yeniden öner" : "AI ile öner"}</button>
        </div>
        {sug && (
          <div className="stack" style={{ gap: 6 }}>
            <div>
              {sug.suggested ? <>Önerilen birim fiyat: <strong className="num">{formatTL(sug.suggested.low)} – {formatTL(sug.suggested.high)}</strong></> : "Fiyat aralığı için yeterli veri yok."}
              {sug.catalog && <span className="subtle"> · kataloğunuzda {sug.catalog.title}: {formatTL(sug.catalog.unitPrice)}</span>}
              {sug.band && <span className="subtle"> · benzer taleplere verilen {sug.band.n} teklif: {formatTL(sug.band.min)}–{formatTL(sug.band.max)}</span>}
            </div>
            <div className="subtle">{sug.leadNote} {sug.capacityNote}</div>
            <SourceTag source={sug.source} what="Not" />
          </div>
        )}
      </div>
      <div className="grid-2">
        <div className="field">
          <label htmlFor={`p-${rfq.id}`}>Birim fiyat (TL, KDV hariç)</label>
          <input id={`p-${rfq.id}`} inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} required />
          {total !== null && <div className="subtle" style={{ marginTop: 4 }}>Toplam: <span className="num">{formatTL(total)}</span></div>}
        </div>
        <div className="field">
          <label htmlFor={`l-${rfq.id}`}>Termin (gün)</label>
          <input id={`l-${rfq.id}`} type="number" min={0} max={90} step={1} value={lead} onChange={(e) => setLead(e.target.value)} required />
        </div>
      </div>
      <div className="field">
        <label htmlFor={`pr-${rfq.id}`}>İlgili ürünüm</label>
        <select id={`pr-${rfq.id}`} value={productId} onChange={(e) => setProductId(e.target.value)}>
          <option value="">Seçmeyin (isteğe bağlı)</option>
          {products.map((p) => (
            <option key={p.id} value={p.id}>{p.title}{p.status !== "ACTIVE" ? " (yayında değil)" : ""}</option>
          ))}
        </select>
      </div>
      <div className="field">
        <label htmlFor={`n-${rfq.id}`}>Not</label>
        <textarea id={`n-${rfq.id}`} rows={2} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Numune, baskı, paketleme, ödeme koşulları…" />
      </div>
      <ErrorBox error={error} />
      <div style={{ marginTop: 8 }}>
        <button className="btn btn-primary btn-sm" disabled={busy}>{busy ? "Gönderiliyor…" : "Teklif gönder"}</button>
      </div>
    </form>
  );
}

function RfqCard({ rfq, products, onSent }: { rfq: SellerRfq; products: MyProduct[]; onSent: () => void }) {
  const [open, setOpen] = useState(false);
  const q = rfq.myQuote;
  const productTitle = q?.productId ? products.find((p) => p.id === q.productId)?.title : null;
  return (
    <div className="card stack">
      <div className="row-between" style={{ alignItems: "flex-start", gap: 12 }}>
        <div>
          <div className="row" style={{ gap: 6, flexWrap: "wrap", marginBottom: 4 }}>
            {rfq.category && <span className="eyebrow">{rfq.category.sector} · {rfq.category.name}</span>}
            {rfq.sectorMatch && <span className="badge badge-brand">Sektörünüze uygun</span>}
            {rfq.fit?.pass && rfq.fit.score != null && <span className="badge badge-ok" title={rfq.fit.facts.join(" · ")}>AI uyum {rfq.fit.score}</span>}
          </div>
          <h3 style={{ margin: 0 }}>{rfq.title}</h3>
          <div className="subtle" style={{ marginTop: 4 }}>Alıcı: {rfq.buyer.masked} · {rfq.buyer.city} · {fmtDate(rfq.createdAt)}</div>
        </div>
        <span className="badge">{rfq.quoteCount === 0 ? "İlk teklifi siz verin" : `${rfq.quoteCount} teklif var`}</span>
      </div>
      <div className="row" style={{ gap: 20, flexWrap: "wrap" }}>
        <div><div className="muted">Miktar</div><strong className="num">{rfq.quantity.toLocaleString("tr-TR")} {rfq.unit}</strong></div>
        <div><div className="muted">Hedef birim fiyat</div><strong className="num">{rfq.targetUnitPrice !== null ? formatTL(rfq.targetUnitPrice) : "—"}</strong></div>
        <div><div className="muted">Teslim şehri</div><strong>{rfq.deliveryCity ?? "—"}</strong></div>
        <div><div className="muted">Termin</div><strong>{fmtDate(rfq.neededBy)}</strong></div>
      </div>
      {rfq.description && <p className="subtle" style={{ margin: 0, whiteSpace: "pre-wrap" }}>{rfq.description}</p>}
      {rfq.fit && (rfq.fit.pass ? (
        rfq.fit.facts.length > 0 && <div className="subtle">Neden uygunsunuz: {rfq.fit.facts.join(" · ")}</div>
      ) : (
        <div className="subtle warn">Alıcının şartlarına uymuyorsunuz: {rfq.fit.reasons.join("; ")}</div>
      ))}
      {q ? (
        <div className="alert alert-ok">
          <div className="row-between" style={{ flexWrap: "wrap", gap: 8 }}>
            <strong>Teklifiniz gönderildi</strong>
            <span className={`badge ${QUOTE_STATUS[q.status].tone}`}>{QUOTE_STATUS[q.status].label}</span>
          </div>
          <div style={{ marginTop: 6 }}>
            <span className="num">{formatTL(q.unitPrice)}</span> / {rfq.unit} · toplam <span className="num">{formatTL(q.unitPrice * rfq.quantity)}</span> · {q.leadTimeDays} gün termin
            {productTitle && <> · {productTitle}</>}
          </div>
          {q.note && <div className="subtle" style={{ marginTop: 4, whiteSpace: "pre-wrap" }}>{q.note}</div>}
        </div>
      ) : open ? (
        <QuoteForm rfq={rfq} products={products} onSent={onSent} />
      ) : (
        <div>
          <button className="btn btn-accent btn-sm" onClick={() => setOpen(true)}>Teklif ver</button>
        </div>
      )}
    </div>
  );
}

function SellerRfqs() {
  const { data, error, reload } = useLoad<SellerRfq[]>("/seller/rfqs");
  const { data: products } = useLoad<MyProduct[]>("/seller/products");
  const [filter, setFilter] = useState<"all" | "match" | "ai" | "pending">("all");
  const params = useSearchParams();
  const [q, setQ] = useState(params.get("q") ?? "");
  useEffect(() => setQ(params.get("q") ?? ""), [params]);
  const fold = (s: string) => s.toLocaleLowerCase("tr").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/ı/g, "i");
  const words = fold(q).split(/\s+/).filter(Boolean);
  const list = (data ?? [])
    .filter((r) => (filter === "match" ? r.sectorMatch : filter === "ai" ? r.fit?.pass : filter === "pending" ? !r.myQuote : true))
    .filter((r) => {
      if (!words.length) return true;
      const hay = fold([r.title, r.description, r.category?.name, r.category?.sector, r.deliveryCity, r.unit].filter(Boolean).join(" "));
      return words.every((w) => hay.includes(w));
    });

  return (
    <div className="stack">
      <PageHead eyebrow="Satıcı paneli · Satış" title="Teklif" accent="talepleri" />
      <p className="subtle">Alıcıların açık talepleri. Sektörünüze uygun olanlar önce listelenir; AI her talebin şartlarını (ürün grubu, kapasite, minimum sipariş, belge, termin) profilinizle karşılaştırıp uyum skorunu ya da elenme nedenini gösterir.</p>
      <div className="search" style={{ maxWidth: 520 }}>
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Taleplerde ara: sandalye, menteşe, Ankara…" aria-label="Alıcı taleplerinde ara" />
      </div>
      <div className="chips">
        <button className={`chip${filter === "all" ? " active" : ""}`} onClick={() => setFilter("all")}>Tümü</button>
        <button className={`chip${filter === "match" ? " active" : ""}`} onClick={() => setFilter("match")}>Sektörüme uygun</button>
        <button className={`chip${filter === "ai" ? " active" : ""}`} onClick={() => setFilter("ai")}>Şartlarına uyduklarım (AI)</button>
        <button className={`chip${filter === "pending" ? " active" : ""}`} onClick={() => setFilter("pending")}>Teklif vermediklerim</button>
      </div>
      <ErrorBox error={error} />
      {!data && !error && <div className="empty">Yükleniyor…</div>}
      {data && list.length === 0 && <div className="card empty">Şu an bu filtrede açık talep yok.</div>}
      {list.map((r) => (
        <RfqCard key={r.id} rfq={r} products={products ?? []} onSent={reload} />
      ))}
    </div>
  );
}

export default function Page() {
  return (
    <RequireRole roles={["SELLER"]}>
      <Suspense fallback={<div className="empty">Yükleniyor…</div>}>
        <SellerRfqs />
      </Suspense>
    </RequireRole>
  );
}
