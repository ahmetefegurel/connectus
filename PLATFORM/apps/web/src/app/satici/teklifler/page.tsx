"use client";

import { formatTL, tlToKurus } from "@tedarikhub/shared";
import { Suspense, useEffect, useState, type FormEvent } from "react";
import { useSearchParams } from "next/navigation";
import { fmtDate, PageHead, useLoad } from "@/components/dashboard";
import { SourceTag } from "@/components/connectus";
import { Icon, type IconName } from "@/components/icons";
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

/** Talebin termin tarihine kalan gün */
function daysLeft(d: string | null) {
  if (!d) return null;
  return Math.ceil((new Date(d).getTime() - Date.now()) / 86_400_000);
}

function Spec({ icon, label, value, sub, strong }: { icon: IconName; label: string; value: string; sub?: string | null; strong?: boolean }) {
  return (
    <div className={`rfq-spec${strong ? " strong" : ""}`}>
      <span className="rfq-spec-label">
        <Icon name={icon} size={15} /> {label}
      </span>
      <span className="rfq-spec-value num">{value}</span>
      {sub && <span className="rfq-spec-sub">{sub}</span>}
    </div>
  );
}

function QuoteForm({ rfq, products, onSent, onCancel }: { rfq: SellerRfq; products: MyProduct[]; onSent: () => void; onCancel: () => void }) {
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

  const target = rfq.targetUnitPrice;
  const unitK = price && Number.isFinite(priceNum) && priceNum > 0 ? tlToKurus(priceNum) : null;
  const vsTarget = unitK != null && target ? Math.round(((unitK - target) / target) * 100) : null;
  const leadNum = Number(lead);
  const left = daysLeft(rfq.neededBy);
  const leadOk = lead !== "" && left != null ? leadNum <= left : null;

  return (
    <form className="rfq-quote" onSubmit={submit}>
      <div className="rfq-quote-head">
        <div>
          <div className="eyebrow">Geri teklifin</div>
          <strong>Fiyatı ve termini yaz, gönder</strong>
        </div>
        <button type="button" className="btn btn-sm" onClick={suggest} disabled={sugBusy}>
          <Icon name="spark" size={14} /> {sugBusy ? "Hesaplanıyor…" : sug ? "Yeniden öner" : "AI ile doldur"}
        </button>
      </div>
      {sug && (
        <div className="ai-box stack" style={{ gap: 6 }}>
          <div>
            {sug.suggested ? <>Önerilen birim fiyat: <strong className="num">{formatTL(sug.suggested.low)} – {formatTL(sug.suggested.high)}</strong></> : "Fiyat aralığı için yeterli veri yok."}
            {sug.catalog && <span className="subtle"> · kataloğunuzda {sug.catalog.title}: {formatTL(sug.catalog.unitPrice)}</span>}
            {sug.band && <span className="subtle"> · benzer taleplere verilen {sug.band.n} teklif: {formatTL(sug.band.min)}–{formatTL(sug.band.max)}</span>}
          </div>
          <div className="subtle">{sug.leadNote} {sug.capacityNote}</div>
          <SourceTag source={sug.source} what="Not" />
        </div>
      )}

      <div className="rfq-inputs">
        <div className="rfq-input">
          <label htmlFor={`p-${rfq.id}`}>Birim fiyat <span>TL, KDV hariç · 1 {rfq.unit}</span></label>
          <div className="rfq-affix">
            <span>₺</span>
            <input id={`p-${rfq.id}`} inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} placeholder={target ? String(target / 100).replace(".", ",") : "0,00"} required />
          </div>
          <span className="rfq-input-hint">Alıcının hedefi: {target != null ? formatTL(target) : "belirtilmemiş"}</span>
        </div>
        <div className="rfq-input">
          <label htmlFor={`l-${rfq.id}`}>Termin <span>siparişten teslime gün</span></label>
          <div className="rfq-affix">
            <input id={`l-${rfq.id}`} type="number" min={0} max={90} step={1} value={lead} onChange={(e) => setLead(e.target.value)} placeholder="21" required />
            <span>gün</span>
          </div>
          <span className="rfq-input-hint">{left != null ? `Alıcının tarihine ${left} gün var` : "Alıcı tarih vermemiş"}</span>
        </div>
      </div>

      <div className="rfq-sum" aria-live="polite">
        <div>
          <span className="rfq-spec-label">Toplam teklif</span>
          <span className="rfq-sum-value num">{total != null ? formatTL(total) : "—"}</span>
          <span className="subtle num">{rfq.quantity.toLocaleString("tr-TR")} {rfq.unit} × {unitK != null ? formatTL(unitK) : "birim fiyat"}</span>
        </div>
        <div className="row" style={{ gap: 6, flexWrap: "wrap" }}>
          {vsTarget != null && (
            <span className={`badge ${vsTarget <= 0 ? "badge-ok" : "badge-warn"}`}>
              {vsTarget === 0 ? "Hedefle aynı" : vsTarget < 0 ? `Hedefin %${-vsTarget} altında` : `Hedefin %${vsTarget} üstünde`}
            </span>
          )}
          {leadOk != null && <span className={`badge ${leadOk ? "badge-ok" : "badge-warn"}`}>{leadOk ? "Termine yetişir" : "Alıcının tarihini aşar"}</span>}
        </div>
      </div>

      <div className="grid-2">
        <div className="field">
          <label htmlFor={`pr-${rfq.id}`}>İlgili ürünüm (isteğe bağlı)</label>
          <select id={`pr-${rfq.id}`} value={productId} onChange={(e) => setProductId(e.target.value)}>
            <option value="">Seçmeyin</option>
            {products.map((p) => (
              <option key={p.id} value={p.id}>{p.title}{p.status !== "ACTIVE" ? " (yayında değil)" : ""}</option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor={`n-${rfq.id}`}>Not</label>
          <textarea id={`n-${rfq.id}`} rows={2} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Numune, paketleme, ödeme koşulları…" />
        </div>
      </div>
      <ErrorBox error={error} />
      <div className="row" style={{ gap: 10, justifyContent: "flex-end" }}>
        <button type="button" className="btn" onClick={onCancel} disabled={busy}>Vazgeç</button>
        <button className="btn btn-accent btn-lg" disabled={busy}>
          {busy ? "Gönderiliyor…" : <>Geri teklifi gönder <Icon name="arrow" size={17} /></>}
        </button>
      </div>
    </form>
  );
}

function RfqCard({ rfq, products, onSent }: { rfq: SellerRfq; products: MyProduct[]; onSent: () => void }) {
  const [open, setOpen] = useState(false);
  const q = rfq.myQuote;
  const productTitle = q?.productId ? products.find((p) => p.id === q.productId)?.title : null;
  const left = daysLeft(rfq.neededBy);
  const budget = rfq.targetUnitPrice != null ? rfq.targetUnitPrice * rfq.quantity : null;
  const fails = rfq.fit && !rfq.fit.pass;
  return (
    <article className={`card rfq-card${open ? " open" : ""}${fails ? " dim" : ""}`}>
      <div className="row-between" style={{ alignItems: "flex-start", gap: 12 }}>
        <div style={{ minWidth: 0 }}>
          <div className="row" style={{ gap: 6, flexWrap: "wrap", marginBottom: 6 }}>
            {rfq.category && <span className="eyebrow">{rfq.category.sector} · {rfq.category.name}</span>}
            {rfq.sectorMatch && <span className="badge badge-brand">Sektörünüze uygun</span>}
          </div>
          <h3 className="rfq-title">{rfq.title}</h3>
          <div className="subtle" style={{ marginTop: 4 }}>Alıcı: {rfq.buyer.masked} · {rfq.buyer.city} · {fmtDate(rfq.createdAt)}</div>
        </div>
        {rfq.fit?.pass && rfq.fit.score != null && (
          <span className="rfq-score" title="AI uyum skoru (S)">
            <strong className="num">{rfq.fit.score}</strong>
            <span>AI uyum</span>
          </span>
        )}
      </div>

      <div className="rfq-specs">
        <Spec icon="box" label="Miktar" value={`${rfq.quantity.toLocaleString("tr-TR")} ${rfq.unit}`} strong />
        <Spec icon="wallet" label="Hedef birim fiyat" value={rfq.targetUnitPrice !== null ? formatTL(rfq.targetUnitPrice) : "Belirtilmemiş"} strong />
        <Spec icon="chart" label="Tahmini bütçe" value={budget != null ? `≈ ${new Intl.NumberFormat("tr-TR", { style: "currency", currency: "TRY", maximumFractionDigits: 0 }).format(budget / 100)}` : "—"} sub="miktar × hedef fiyat" />
        <Spec icon="truck" label="Teslim şehri" value={rfq.deliveryCity ?? "—"} />
        <Spec icon="clock" label="Teslim tarihi" value={fmtDate(rfq.neededBy)} sub={left != null ? (left >= 0 ? `${left} gün kaldı` : "Tarihi geçti") : null} />
      </div>

      {rfq.description && <p className="rfq-desc">{rfq.description}</p>}

      {rfq.fit && (
        <div className={`rfq-fit ${rfq.fit.pass ? "ok" : "no"}`}>
          <strong>
            <Icon name={rfq.fit.pass ? "check" : "help"} size={16} /> {rfq.fit.pass ? "Alıcının şartlarına uyuyorsunuz" : "Alıcının şartlarına uymuyorsunuz"}
          </strong>
          <div className="rfq-fit-chips">
            {(rfq.fit.pass ? rfq.fit.facts : rfq.fit.reasons).map((t) => (
              <span key={t}>{rfq.fit!.pass ? "✓" : "✕"} {t}</span>
            ))}
          </div>
        </div>
      )}

      {q ? (
        <div className="alert alert-ok">
          <div className="row-between" style={{ flexWrap: "wrap", gap: 8 }}>
            <strong>Geri teklifiniz gönderildi</strong>
            <span className={`badge ${QUOTE_STATUS[q.status].tone}`}>{QUOTE_STATUS[q.status].label}</span>
          </div>
          <div style={{ marginTop: 6 }}>
            <span className="num">{formatTL(q.unitPrice)}</span> / {rfq.unit} · toplam <span className="num">{formatTL(q.unitPrice * rfq.quantity)}</span> · {q.leadTimeDays} gün termin
            {productTitle && <> · {productTitle}</>}
          </div>
          {q.note && <div className="subtle" style={{ marginTop: 4, whiteSpace: "pre-wrap" }}>{q.note}</div>}
        </div>
      ) : open ? (
        <QuoteForm rfq={rfq} products={products} onSent={onSent} onCancel={() => setOpen(false)} />
      ) : (
        <div className="rfq-foot">
          <span className="rfq-compete">
            {rfq.quoteCount === 0 ? (
              <><strong>Henüz geri teklif yok</strong> · ilk geri teklifi sen ver</>
            ) : (
              <><strong className="num">{rfq.quoteCount} geri teklif</strong> verildi · rakip fiyatlar gizli</>
            )}
          </span>
          <button className={`btn btn-lg ${fails ? "" : "btn-accent"}`} onClick={() => setOpen(true)}>
            {fails ? "Yine de geri teklif ver" : "Geri teklif ver"} <Icon name="arrow" size={17} />
          </button>
        </div>
      )}
    </article>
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
      <PageHead eyebrow="Alıcı talepleri" title="Teklif" accent="talepleri" />
      <p className="subtle">Alıcıların açık talepleri. Sektörünüze uygun olanlar önce listelenir; AI her talebin şartlarını (ürün grubu, kapasite, minimum sipariş, belge, termin) profilinizle karşılaştırıp uyum skorunu ya da elenme nedenini gösterir.</p>
      <div className="search" style={{ maxWidth: 520 }}>
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Taleplerde ara: sandalye, menteşe, Ankara…" aria-label="Alıcı taleplerinde ara" />
      </div>
      <div className="chips">
        <button className={`chip${filter === "all" ? " active" : ""}`} onClick={() => setFilter("all")}>Tümü</button>
        <button className={`chip${filter === "match" ? " active" : ""}`} onClick={() => setFilter("match")}>Sektörüme uygun</button>
        <button className={`chip${filter === "ai" ? " active" : ""}`} onClick={() => setFilter("ai")}>Şartlarına uyduklarım (AI)</button>
        <button className={`chip${filter === "pending" ? " active" : ""}`} onClick={() => setFilter("pending")}>Geri teklif vermediklerim</button>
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
