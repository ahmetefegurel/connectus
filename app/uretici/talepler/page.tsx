"use client";

import { useEffect, useState } from "react";
import { Shell } from "@/components/shell";
import type { ProducerRfq } from "@/lib/offers";
import { cap, rfqChips, shortDate, tl } from "@/lib/rfq/format";

const NAV = [
  { href: "/uretici/ai", label: "AI Mod" },
  { href: "/uretici", label: "Profil" },
  { href: "/uretici/talepler", label: "Talepler" },
];

export default function ProducerRfqsPage() {
  const [items, setItems] = useState<ProducerRfq[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  function load() {
    return fetch("/api/uretici/talepler")
      .then(async (r) => ({ ok: r.ok, j: await r.json() }))
      .then(({ ok, j }) => (ok ? setItems(j) : setError(j.error)))
      .catch(() => setError("Talepler yüklenemedi"));
  }
  useEffect(() => {
    fetch("/api/uretici/talepler")
      .then(async (r) => ({ ok: r.ok, j: await r.json() }))
      .then(({ ok, j }) => (ok ? setItems(j) : setError(j.error)))
      .catch(() => setError("Talepler yüklenemedi"));
  }, []);

  return (
    <Shell who="Ayşe · Bursa Limonlu Örme (üretici)" nav={NAV}>
      <h1 className="text-2xl font-semibold tracking-tight">Sana uyan talepler</h1>
      <p className="mt-1 text-neutral-600">Alıcının adı teklifini kabul edene kadar gizli kalır. Uygun gördüğün talebe fiyat ve termin ver.</p>
      {error && <p className="mt-4 rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>}
      {items && items.length === 0 && (
        <p className="mt-6 rounded-xl border border-dashed border-neutral-300 px-4 py-8 text-center text-sm text-neutral-600">
          Henüz eşleştiğin bir talep yok. Profilin yayındaysa, alıcı aradığında burada görünecek.
        </p>
      )}
      <div className="mt-6 space-y-4">
        {items?.map((it) => (
          <RfqCard key={it.rfqId} it={it} onSent={load} />
        ))}
      </div>
    </Shell>
  );
}

function RfqCard({ it, onSent }: { it: ProducerRfq; onSent: () => void }) {
  const [price, setPrice] = useState(it.myOffer ? String(it.myOffer.unitPrice) : "");
  const [lead, setLead] = useState(it.myOffer ? String(it.myOffer.leadTimeDays) : "");
  const [note, setNote] = useState(it.myOffer?.note ?? "");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [editing, setEditing] = useState(!it.myOffer);
  const qty = it.rfq.miktar ?? 0;

  async function send() {
    setBusy(true);
    setMsg(null);
    const r = await fetch("/api/teklifler", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ rfqId: it.rfqId, unitPrice: Number(price.replace(",", ".")), leadTimeDays: Number(lead), note }),
    });
    const j = await r.json();
    setBusy(false);
    if (!r.ok) return setMsg(j.error);
    setEditing(false);
    onSent();
  }

  return (
    <article className="rounded-xl border border-neutral-200 bg-white p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-xs text-neutral-600">{it.buyerLabel} · {shortDate(it.createdAt)}</p>
          <h2 className="font-semibold">{cap(it.rfq.urun)}</h2>
        </div>
        {it.score != null && (
          <div className="text-right">
            <p className="text-2xl font-semibold tabular-nums">{it.score}</p>
            <p className="text-xs text-neutral-600">eşleşme</p>
          </div>
        )}
      </div>
      <div className="mt-2 flex flex-wrap gap-2">
        {rfqChips(it.rfq).map(([k, v]) => (
          <span key={k} className="rounded-full border border-neutral-200 px-3 py-0.5 text-sm">
            <span className="text-neutral-600">{k}: </span>
            {v}
          </span>
        ))}
      </div>
      {it.why && <p className="mt-2 text-sm text-neutral-700">Neden sen: {it.why}</p>}

      {!editing && it.myOffer ? (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-800">
          <span>
            Teklifin gönderildi: <b>{tl(it.myOffer.unitPrice)}</b>/adet · {it.myOffer.leadTimeDays} gün
            {qty > 0 && <> · toplam {tl(it.myOffer.unitPrice * qty)}</>} · bu talepte {it.offerCount} teklif var
          </span>
          <button type="button" onClick={() => setEditing(true)} className="text-emerald-900 underline">
            Güncelle
          </button>
        </div>
      ) : (
        <div className="mt-4 grid gap-2 sm:grid-cols-[140px_120px_1fr_auto]">
          <label className="text-xs text-neutral-600">
            Birim fiyat (TL)
            <input value={price} onChange={(e) => setPrice(e.target.value)} inputMode="decimal" placeholder="92" className="mt-1 w-full rounded-lg border border-neutral-200 px-3 py-2 text-sm text-neutral-900 outline-none focus:border-neutral-900" />
          </label>
          <label className="text-xs text-neutral-600">
            Termin (gün)
            <input value={lead} onChange={(e) => setLead(e.target.value)} inputMode="numeric" placeholder="30" className="mt-1 w-full rounded-lg border border-neutral-200 px-3 py-2 text-sm text-neutral-900 outline-none focus:border-neutral-900" />
          </label>
          <label className="text-xs text-neutral-600">
            Not
            <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Baskı dahil, numune 3 iş günü" className="mt-1 w-full rounded-lg border border-neutral-200 px-3 py-2 text-sm text-neutral-900 outline-none focus:border-neutral-900" />
          </label>
          <button type="button" onClick={send} disabled={busy || !price || !lead} className="self-end rounded-lg bg-neutral-900 px-4 py-2 text-sm font-medium text-white disabled:opacity-40">
            {busy ? "Gönderiliyor…" : "Teklif ver"}
          </button>
          {qty > 0 && Number(price) > 0 && (
            <p className="text-xs text-neutral-600 sm:col-span-4">Toplam: {tl(Number(price.replace(",", ".")) * qty)} ({qty.toLocaleString("tr-TR")} adet)</p>
          )}
        </div>
      )}
      {msg && <p className="mt-2 text-sm text-red-700">{msg}</p>}
    </article>
  );
}
