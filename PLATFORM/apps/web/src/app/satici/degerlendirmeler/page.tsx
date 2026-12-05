"use client";

import { useState } from "react";
import { Kpi, PageHead, Stars, useLoad } from "@/components/dashboard";
import { fmtRating, RATING_LABELS, ReviewCard, type Review } from "@/components/reviews";
import { ErrorBox } from "@/components/ui";
import { api, errMsg } from "@/lib/api";

function ReplyForm({ r, onDone }: { r: Review; onDone: (u: Review) => void }) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!open) return <div><button className="btn btn-sm" onClick={() => setOpen(true)}>Yanıt yaz</button></div>;
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (text.trim().length < 2) return setError("Yanıt en az 2 karakter olmalı.");
    setBusy(true);
    setError(null);
    try {
      onDone(await api<Review>(`/reviews/${r.id}/reply`, { body: { reply: text.trim() } }));
    } catch (err) {
      setError(errMsg(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <form className="stack" style={{ gap: 8 }} onSubmit={submit}>
      <textarea rows={3} maxLength={1000} value={text} onChange={(e) => setText(e.target.value)} placeholder="Teşekkür edin, sorun varsa nasıl çözdüğünüzü yazın. Yanıtınız herkese açık görünür." aria-label="Yanıtınız" />
      <ErrorBox error={error} />
      <div className="row">
        <button className="btn btn-sm btn-primary" disabled={busy} type="submit">{busy ? "Gönderiliyor…" : "Yanıtı yayınla"}</button>
        <button className="btn btn-sm btn-ghost" type="button" onClick={() => setOpen(false)}>Vazgeç</button>
        <span className="subtle num">{text.length}/1000</span>
      </div>
    </form>
  );
}

export default function SellerReviews() {
  const { data, error, setData } = useLoad<Review[]>("/reviews/received");
  const [filter, setFilter] = useState<"all" | "unanswered">("all");
  const n = data?.length ?? 0;
  const avg = (k: keyof typeof RATING_LABELS | "rating") => (n ? data!.reduce((a, r) => a + r[k], 0) / n : 0);
  const unanswered = data?.filter((r) => !r.sellerReply).length ?? 0;
  const rows = data?.filter((r) => filter === "all" || !r.sellerReply) ?? [];

  return (
    <div className="stack-lg">
      <PageHead eyebrow="Satıcı Merkezi · Müşteri" title="Değerlendirme" accent="karnesi" />
      <ErrorBox error={error} />
      <div className="kpi-grid">
        <Kpi
          label="Genel puan"
          value={n ? <span>{fmtRating(avg("rating"))} <Stars value={avg("rating")} /></span> : "—"}
          hint={`${n} değerlendirme`}
          accent
        />
        {(Object.keys(RATING_LABELS) as (keyof typeof RATING_LABELS)[]).map((k) => (
          <Kpi key={k} label={RATING_LABELS[k]} value={n ? fmtRating(avg(k)) : "—"} hint="5 üzerinden" />
        ))}
      </div>
      <div className="row-between" style={{ flexWrap: "wrap" }}>
        <div className="chips">
          <button className={`chip ${filter === "all" ? "active" : ""}`} onClick={() => setFilter("all")}>Tümü <span className="num">({n})</span></button>
          <button className={`chip ${filter === "unanswered" ? "active" : ""}`} onClick={() => setFilter("unanswered")}>
            Yanıtlanmamış <span className="num">({unanswered})</span>
          </button>
        </div>
        <span className="subtle">Her değerlendirmeye bir kez yanıt verebilirsiniz.</span>
      </div>
      {!data && !error && <div className="empty">Yükleniyor…</div>}
      {data && rows.length === 0 && <div className="card empty">{n === 0 ? "Henüz değerlendirme almadınız. Tamamlanan siparişlerden sonra alıcılar puan verebilir." : "Yanıt bekleyen değerlendirme yok."}</div>}
      {rows.map((r) => (
        <ReviewCard key={r.id} r={r} who={r.buyer ? `${r.buyer.legalName} · ${r.buyer.city}` : "Alıcı"}>
          {!r.sellerReply && <ReplyForm r={r} onDone={(u) => setData((cur) => cur?.map((x) => (x.id === u.id ? u : x)) ?? null)} />}
        </ReviewCard>
      ))}
    </div>
  );
}
