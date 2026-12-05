// AI Mod · kaynak bulma sonucu: talep çipleri, HS, uygun üreticiler, elenenler
import type { MatchesCard as Data } from "@/lib/aimode/agent";
import { CERT_TEXT, rfqChips } from "@/lib/rfq/format";

export function MatchesCard({ data }: { data: Data }) {
  return (
    <section className="rounded-2xl border border-neutral-200 bg-white p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-lg font-semibold">Uygun üreticiler ({data.matches.length})</h3>
        {data.hs[0] && (
          <span className="rounded-full bg-neutral-100 px-2.5 py-0.5 font-mono text-xs text-neutral-700">
            HS {data.hs[0].code.slice(0, 4)}.{data.hs[0].code.slice(4)}
          </span>
        )}
      </div>
      <div className="mt-2 flex flex-wrap gap-1.5">
        {rfqChips(data.rfq).map(([k, v]) => (
          <span key={k} className="rounded-full border border-neutral-200 px-3 py-1 text-sm">
            <span className="text-neutral-500">{k}: </span>
            {v}
          </span>
        ))}
      </div>
      <ul className="mt-3 divide-y divide-neutral-100">
        {data.matches.map((m, i) => (
          <li key={m.orgId} className="flex items-start gap-3 py-2.5">
            <span className="mt-0.5 w-6 text-base text-neutral-400">{i + 1}</span>
            <div className="min-w-0 flex-1">
              <p className="text-base font-medium">
                {m.name} <span className="font-normal text-neutral-500">· {m.city}</span>
              </p>
              <p className="mt-0.5 text-sm text-neutral-700">{m.why}</p>
              {m.verifiedDocs.length > 0 && (
                <div className="mt-1 flex flex-wrap gap-1">
                  {m.verifiedDocs.map((d) => (
                    <span key={d} className="rounded-full bg-emerald-50 px-2 py-0.5 text-xs text-emerald-700">
                      ✓ {d === "KAPASITE_RAPORU" ? "Kapasite belgeli" : (CERT_TEXT[d] ?? d)}
                    </span>
                  ))}
                </div>
              )}
            </div>
            <div className="text-right">
              <p className="text-2xl font-semibold tabular-nums">{m.score}</p>
              <p className="text-xs text-neutral-500">güven {m.trustScore}</p>
            </div>
          </li>
        ))}
      </ul>
      {data.rejectedCount > 0 && (
        <details className="mt-2 text-sm">
          <summary className="cursor-pointer text-neutral-600">{data.rejectedCount} üretici elendi — örnek nedenler</summary>
          <ul className="mt-1 space-y-0.5 text-sm">
            {data.rejectedTop.map((r) => (
              <li key={r.name}>
                <span className="font-medium">{r.name}:</span> <span className="text-red-700">{r.reasons.join(" · ")}</span>
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}
