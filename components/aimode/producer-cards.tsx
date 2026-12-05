// Üretici AI Mod kartları: uygun talepler, profil ve güven, teklif önerisi
import Link from "next/link";
import type { OfferSuggestion } from "@/lib/aimode/offer-suggest";
import type { ProfileHealth } from "@/lib/aimode/profile-health";
import type { ProducerRfq } from "@/lib/offers";
import { cap, rfqChips, tl } from "@/lib/rfq/format";

export function ProducerRfqsCard({ data }: { data: ProducerRfq[] }) {
  return (
    <section className="rounded-2xl border border-neutral-200 bg-white p-5">
      <div className="flex items-center justify-between">
        <h3 className="text-lg font-semibold">Sana uyan talepler ({data.length})</h3>
        <Link href="/uretici/talepler" className="text-sm font-medium text-orange-700 hover:underline">Tümü →</Link>
      </div>
      {data.length === 0 ? (
        <p className="mt-2 text-base text-neutral-600">Şu an açık talep yok.</p>
      ) : (
        <ul className="mt-3 divide-y divide-neutral-100">
          {data.slice(0, 6).map((r) => (
            <li key={r.rfqId} className="flex items-start gap-4 py-3">
              <div className="min-w-0 flex-1">
                <p className="text-base font-medium">{cap(r.rfq.urun)}</p>
                <p className="text-sm text-neutral-600">{r.buyerLabel}</p>
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {rfqChips(r.rfq).filter(([k]) => k !== "Ürün").map(([k, v]) => (
                    <span key={k} className="rounded-full border border-neutral-200 px-2.5 py-0.5 text-sm">
                      <span className="text-neutral-500">{k}: </span>
                      {v}
                    </span>
                  ))}
                </div>
                {r.why && <p className="mt-1.5 text-sm text-neutral-700">Neden sen: {r.why}</p>}
              </div>
              <div className="shrink-0 text-right">
                <p className="text-2xl font-semibold tabular-nums">{r.score ?? "—"}</p>
                <p className="text-xs text-neutral-500">eşleşme</p>
                {r.myOffer ? (
                  <p className="mt-1 rounded-full bg-emerald-50 px-2 py-0.5 text-xs text-emerald-700">Teklif verildi · {tl(r.myOffer.unitPrice)}</p>
                ) : (
                  <Link href="/uretici/talepler" className="mt-1 inline-block rounded-full bg-orange-500 px-3 py-1 text-xs font-medium text-white">Teklif ver</Link>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

const PART_LABEL: Record<string, string> = { kimlik: "Kimlik", tutarlilik: "Belge-beyan tutarlılığı", sertifika: "Sertifika geçerliliği", doluluk: "Profil doluluk" };
const KIND: Record<string, string> = { puan: "", rozet: "rozet", gorunurluk: "görünürlük" };

export function ProfileHealthCard({ data }: { data: ProfileHealth }) {
  return (
    <section className="rounded-2xl border border-neutral-200 bg-white p-5">
      <h3 className="text-lg font-semibold">Profil ve güven</h3>
      <div className="mt-3 grid gap-4 sm:grid-cols-[220px_1fr]">
        <div className="rounded-xl bg-neutral-50 p-4 text-center">
          <p className="text-sm text-neutral-600">Güven skoru</p>
          <p className="text-5xl font-semibold tabular-nums">{data.trustScore}</p>
          {data.potential > data.trustScore && (
            <p className="mt-1 text-sm text-emerald-700">Önerilerle → <b>{data.potential}</b></p>
          )}
          <div className="mt-3 space-y-1.5 text-left">
            {Object.entries(data.parts).map(([k, v]) => (
              <div key={k}>
                <div className="flex justify-between text-xs text-neutral-600">
                  <span>{PART_LABEL[k] ?? k}</span>
                  <span>%{Math.round(v * 100)}</span>
                </div>
                <div className="h-1.5 rounded-full bg-neutral-200">
                  <div className="h-1.5 rounded-full bg-neutral-800" style={{ width: `${Math.round(v * 100)}%` }} />
                </div>
              </div>
            ))}
          </div>
        </div>
        <div>
          <p className="text-sm font-medium text-neutral-600">Yapılacaklar (en çok puan getiren önce)</p>
          {data.actions.length === 0 ? (
            <p className="mt-2 text-base text-emerald-700">Profilin tam; puan getiren eksik adım yok.</p>
          ) : (
            <ol className="mt-2 space-y-2">
              {data.actions.map((a) => (
                <li key={a.title} className="flex items-start gap-3 rounded-xl border border-neutral-100 p-3">
                  <span className={`shrink-0 rounded-full px-2.5 py-1 text-sm font-semibold tabular-nums ${a.gain > 0 ? "bg-emerald-50 text-emerald-700" : "bg-neutral-100 text-neutral-600"}`}>
                    {a.gain > 0 ? `+${a.gain}` : KIND[a.kind]}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="text-base font-medium">{a.title}</p>
                    <p className="text-sm text-neutral-600">{a.detail}</p>
                  </div>
                  <Link href={a.href} className="shrink-0 text-sm font-medium text-orange-700 hover:underline">Yap →</Link>
                </li>
              ))}
            </ol>
          )}
          <p className="mt-4 text-sm font-medium text-neutral-600">
            Son 30 gün: {data.recentRfqs.matched} talebe uygun bulundun, {data.recentRfqs.rejected} talepte elendin
          </p>
          {data.rejections.length > 0 && (
            <ul className="mt-1 space-y-0.5 text-sm">
              {data.rejections.map((r) => (
                <li key={r.reason} className="text-neutral-700">
                  <span className="text-red-700">{r.reason}</span> · {r.count} kez
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </section>
  );
}

export function OfferSuggestionCard({ data }: { data: OfferSuggestion }) {
  return (
    <section className="rounded-2xl border border-neutral-200 bg-white p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-lg font-semibold">Teklif önerisi · {cap(data.rfq.urun)}</h3>
        <span className="text-sm text-neutral-600">{data.buyerLabel}</span>
      </div>
      <div className="mt-2 flex flex-wrap gap-1.5">
        {rfqChips(data.rfq).filter(([k]) => k !== "Ürün").map(([k, v]) => (
          <span key={k} className="rounded-full border border-neutral-200 px-2.5 py-0.5 text-sm">
            <span className="text-neutral-500">{k}: </span>
            {v}
          </span>
        ))}
      </div>
      <div className="mt-4 grid gap-3 sm:grid-cols-3">
        <div className="rounded-xl bg-orange-50 p-4">
          <p className="text-sm text-orange-800">Önerilen birim fiyat</p>
          <p className="mt-1 text-3xl font-semibold tabular-nums text-orange-900">{data.suggested ? `${data.suggested.low}–${data.suggested.high} TL` : "—"}</p>
          {data.targetPrice != null && <p className="mt-1 text-sm text-orange-800">Alıcının hedefi: {tl(data.targetPrice)}</p>}
        </div>
        <div className="rounded-xl bg-neutral-50 p-4">
          <p className="text-sm text-neutral-600">Benzer işlerde (anonim)</p>
          <p className="mt-1 text-2xl font-semibold tabular-nums">{data.band ? `${data.band.min}–${data.band.max} TL` : "Veri yok"}</p>
          {data.band && <p className="mt-1 text-sm text-neutral-600">Ortanca {data.band.median} TL · {data.band.n} teklif</p>}
        </div>
        <div className="rounded-xl bg-neutral-50 p-4">
          <p className="text-sm text-neutral-600">Termin ve kapasite</p>
          <p className="mt-1 text-base">{data.leadNote}</p>
          <p className="mt-1 text-sm text-neutral-600">{data.capacityNote}</p>
        </div>
      </div>
      <div className="mt-4 rounded-xl border border-dashed border-neutral-300 p-4">
        <p className="text-sm font-medium text-neutral-600">Teklif notu taslağı</p>
        <p className="mt-1 text-base">{data.draftNote}</p>
      </div>
      <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-neutral-500">Aynı taleple yarışan diğer tekliflerin fiyatı gösterilmez (kapalı zarf).</p>
        {data.alreadyOffered ? (
          <span className="rounded-full bg-emerald-50 px-3 py-1 text-sm text-emerald-700">Verdiğin teklif: {tl(data.alreadyOffered.unitPrice)} · {data.alreadyOffered.leadTimeDays} gün</span>
        ) : (
          <Link href="/uretici/talepler" className="rounded-xl bg-orange-500 px-4 py-2 text-base font-medium text-white hover:bg-orange-600">Teklif formuna git →</Link>
        )}
      </div>
    </section>
  );
}
