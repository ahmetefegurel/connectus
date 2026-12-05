"use client";

import Link from "next/link";
import { useState } from "react";
import { fmtDate, PageHead, StarInput, useLoad } from "@/components/dashboard";
import { RATING_LABELS, ReviewCard, type PendingReview, type Review } from "@/components/reviews";
import { ErrorBox } from "@/components/ui";
import { api, errMsg } from "@/lib/api";

type Ratings = Record<keyof typeof RATING_LABELS, number>;

function ReviewForm({ p, onDone }: { p: PendingReview; onDone: () => void }) {
  const [r, setR] = useState<Ratings>({ ratingQuality: 0, ratingService: 0, ratingDelivery: 0 });
  const [comment, setComment] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const complete = Object.values(r).every((v) => v >= 1);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!complete) return setError("Üç başlığın hepsine 1–5 arası puan verin.");
    setBusy(true);
    setError(null);
    try {
      await api(`/orders/${p.orderId}/review`, { body: { ...r, ...(comment.trim() ? { comment: comment.trim() } : {}) } });
      onDone();
    } catch (err) {
      setError(errMsg(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form className="card stack" onSubmit={submit}>
      <div className="row-between" style={{ alignItems: "flex-start" }}>
        <div>
          <strong>{p.seller.legalName}</strong>
          <div className="subtle">
            {p.firstProduct?.title ?? "Sipariş"} ·{" "}
            <Link href={`/siparisler/${p.orderId}`} style={{ color: "var(--copper)" }}>{p.orderNo}</Link> · {fmtDate(p.completedAt)} tarihinde tamamlandı
          </div>
        </div>
      </div>
      <div className="stack" style={{ gap: 6 }}>
        {(Object.keys(RATING_LABELS) as (keyof Ratings)[]).map((k) => (
          <div key={k} className="row-between" style={{ maxWidth: 420 }}>
            <span className="muted">{RATING_LABELS[k]}</span>
            <StarInput label={RATING_LABELS[k]} value={r[k]} onChange={(v) => setR({ ...r, [k]: v })} />
          </div>
        ))}
      </div>
      <div className="field" style={{ margin: 0 }}>
        <label htmlFor={`c-${p.orderId}`}>Yorumunuz (isteğe bağlı)</label>
        <textarea
          id={`c-${p.orderId}`}
          rows={3}
          maxLength={1000}
          value={comment}
          onChange={(e) => setComment(e.target.value)}
          placeholder="Kumaş, dikiş, paketleme, iletişim… Diğer alıcılara yol gösterin."
        />
        <div className="subtle num" style={{ textAlign: "right" }}>{comment.length}/1000</div>
      </div>
      <ErrorBox error={error} />
      <div>
        <button className="btn btn-primary" type="submit" disabled={busy || !complete}>
          {busy ? "Gönderiliyor…" : "Değerlendirmeyi gönder"}
        </button>
      </div>
    </form>
  );
}

export default function BuyerReviews() {
  const [tab, setTab] = useState<"pending" | "mine">("pending");
  const pending = useLoad<PendingReview[]>("/reviews/pending");
  const mine = useLoad<Review[]>("/reviews/mine");

  return (
    <div className="stack">
      <PageHead eyebrow="Hesabım · İletişim" title="Siparişlerinizi" accent="puanlayın" />
      <p className="muted" style={{ maxWidth: "70ch" }}>
        Tamamlanan siparişlerinizi ürün kalitesi, satıcı iletişimi ve teslimat açısından puanlayın. Puanlar satıcının mağaza sayfasında görünür;
        firma adınız kısaltılarak gösterilir.
      </p>
      <div className="chips" role="tablist">
        <button role="tab" aria-selected={tab === "pending"} className={`chip ${tab === "pending" ? "active" : ""}`} onClick={() => setTab("pending")}>
          Değerlendirme bekleyen <span className="num">({pending.data?.length ?? 0})</span>
        </button>
        <button role="tab" aria-selected={tab === "mine"} className={`chip ${tab === "mine" ? "active" : ""}`} onClick={() => setTab("mine")}>
          Yazdıklarım <span className="num">({mine.data?.length ?? 0})</span>
        </button>
      </div>

      {tab === "pending" && (
        <>
          <ErrorBox error={pending.error} />
          {!pending.data && !pending.error && <div className="empty">Yükleniyor…</div>}
          {pending.data?.length === 0 && <div className="card empty">Değerlendirme bekleyen siparişiniz yok.</div>}
          {pending.data?.map((p) => (
            <ReviewForm
              key={p.orderId}
              p={p}
              onDone={() => {
                pending.reload();
                mine.reload();
              }}
            />
          ))}
        </>
      )}

      {tab === "mine" && (
        <>
          <ErrorBox error={mine.error} />
          {!mine.data && !mine.error && <div className="empty">Yükleniyor…</div>}
          {mine.data?.length === 0 && <div className="card empty">Henüz değerlendirme yazmadınız.</div>}
          {mine.data?.map((r) => <ReviewCard key={r.id} r={r} who={r.seller?.legalName} />)}
        </>
      )}
    </div>
  );
}
