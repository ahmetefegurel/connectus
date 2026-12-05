"use client";

import { useEffect, useState } from "react";
import { Shell } from "@/components/shell";
import type { BuyerRfq } from "@/lib/offers";
import { cap, CERT_TEXT, rfqChips, shortDate, tl } from "@/lib/rfq/format";

const NAV = [
  { href: "/alici/ai", label: "AI Mod" },
  { href: "/alici", label: "Hızlı arama" },
  { href: "/alici/teklifler", label: "Teklifler" },
];

export default function BuyerOffersPage() {
  const [items, setItems] = useState<BuyerRfq[] | null>(null);
  const [sel, setSel] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  function load() {
    return fetch("/api/alici/talepler")
      .then(async (r) => ({ ok: r.ok, j: await r.json() }))
      .then(({ ok, j }) => {
        if (!ok) return setError(j.error);
        setItems(j);
        setSel((s) => s ?? j[0]?.rfqId ?? null);
      })
      .catch(() => setError("Teklifler yüklenemedi"));
  }
  useEffect(() => {
    fetch("/api/alici/talepler")
      .then(async (r) => ({ ok: r.ok, j: await r.json() }))
      .then(({ ok, j }) => {
        if (!ok) return setError(j.error);
        setItems(j);
        setSel((s) => s ?? j[0]?.rfqId ?? null);
      })
      .catch(() => setError("Teklifler yüklenemedi"));
  }, []);

  const cur = items?.find((x) => x.rfqId === sel) ?? null;

  return (
    <Shell who="Kerem · Kuzey Basic Giyim (alıcı)" nav={NAV}>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Gelen teklifler</h1>
          <p className="mt-1 text-neutral-600">Fiyat, termin ve güveni tek tabloda karşılaştır.</p>
        </div>
        <button type="button" onClick={load} className="rounded-lg border border-neutral-300 px-3 py-1.5 text-sm text-neutral-800 hover:border-neutral-900">
          Yenile
        </button>
      </div>
      {error && <p className="mt-4 rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>}
      {items && items.length === 0 && (
        <p className="mt-6 rounded-xl border border-dashed border-neutral-300 px-4 py-8 text-center text-sm text-neutral-600">Henüz talep oluşturmadın.</p>
      )}

      {items && items.length > 1 && (
        <div className="mt-6 flex flex-wrap gap-2">
          {items.map((x) => (
            <button
              key={x.rfqId}
              type="button"
              onClick={() => setSel(x.rfqId)}
              className={`rounded-full px-3 py-1 text-sm ${x.rfqId === sel ? "bg-neutral-900 text-white" : "border border-neutral-300 text-neutral-800"}`}
            >
              {cap(x.rfq.urun)} · {shortDate(x.createdAt)} ({x.offers.length})
            </button>
          ))}
        </div>
      )}

      {cur && <OfferTable r={cur} />}
    </Shell>
  );
}

function OfferTable({ r }: { r: BuyerRfq }) {
  const qty = r.rfq.miktar ?? 0;
  const minPrice = Math.min(...r.offers.map((o) => o.unitPrice));
  const minLead = Math.min(...r.offers.map((o) => o.leadTimeDays));
  return (
    <section className="mt-6">
      <p className="text-sm text-neutral-700">&ldquo;{r.rawText}&rdquo;</p>
      <div className="mt-2 flex flex-wrap gap-2">
        {rfqChips(r.rfq).map(([k, v]) => (
          <span key={k} className="rounded-full border border-neutral-200 bg-white px-3 py-0.5 text-sm">
            <span className="text-neutral-600">{k}: </span>
            {v}
          </span>
        ))}
      </div>

      {r.offers.length === 0 ? (
        <p className="mt-6 rounded-xl border border-dashed border-neutral-300 px-4 py-8 text-center text-sm text-neutral-600">
          {r.matchCount} uygun üreticiye iletildi, henüz teklif gelmedi.
        </p>
      ) : (
        <div className="mt-4 overflow-x-auto rounded-xl border border-neutral-200 bg-white">
          <table className="w-full min-w-[760px] text-sm">
            <thead className="border-b border-neutral-200 text-left text-xs uppercase tracking-wide text-neutral-600">
              <tr>
                <th className="px-4 py-3 font-medium">Üretici</th>
                <th className="px-4 py-3 text-right font-medium">Birim fiyat</th>
                {qty > 0 && <th className="px-4 py-3 text-right font-medium">Toplam</th>}
                <th className="px-4 py-3 text-right font-medium">Termin</th>
                <th className="px-4 py-3 text-right font-medium">Güven</th>
                <th className="px-4 py-3 text-right font-medium">Eşleşme</th>
                <th className="px-4 py-3 font-medium">Not</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-neutral-100">
              {r.offers.map((o) => (
                <tr key={o.id} className="align-top">
                  <td className="px-4 py-3">
                    <p className="font-medium text-neutral-900">{o.name}</p>
                    <p className="text-xs text-neutral-600">
                      {o.city}
                      {o.sample && <span className="ml-2 rounded bg-neutral-100 px-1.5 py-0.5 text-neutral-500">örnek teklif</span>}
                    </p>
                    <div className="mt-1 flex flex-wrap gap-1">
                      {o.verifiedDocs.filter((d) => d !== "KAPASITE_RAPORU").map((d) => (
                        <span key={d} className="rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] text-emerald-700">✓ {CERT_TEXT[d] ?? d}</span>
                      ))}
                      {o.verifiedDocs.includes("KAPASITE_RAPORU") && <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] text-emerald-700">✓ Kapasite belgeli</span>}
                    </div>
                  </td>
                  <td className={`whitespace-nowrap px-4 py-3 text-right tabular-nums ${o.unitPrice === minPrice ? "font-semibold text-emerald-700" : ""}`}>{tl(o.unitPrice)}</td>
                  {qty > 0 && <td className="whitespace-nowrap px-4 py-3 text-right tabular-nums">{tl(o.unitPrice * qty)}</td>}
                  <td className={`whitespace-nowrap px-4 py-3 text-right tabular-nums ${o.leadTimeDays === minLead ? "font-semibold text-emerald-700" : ""} ${r.rfq.terminGun && o.leadTimeDays > r.rfq.terminGun ? "text-red-700" : ""}`}>
                    {o.leadTimeDays} gün
                  </td>
                  <td className="px-4 py-3 text-right tabular-nums">{o.trustScore}</td>
                  <td className="px-4 py-3 text-right tabular-nums">{o.score ?? "—"}</td>
                  <td className="px-4 py-3 text-neutral-700">{o.note ?? ""}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
