// AI Mod · karşılaştırma: üreticiler sütunlarda, ölçütler satırlarda; tavsiye ve artı/eksi
import type { ComparisonResult } from "@/lib/aimode/compare";
import { CERT_TEXT, tl } from "@/lib/rfq/format";

function modelLabel(m: ComparisonResult["meta"]) {
  if (m.source !== "model") return "kural yedeği";
  return `${m.model.includes("muse") ? "Muse Glimmer" : "Claude"}${m.fallbackUsed ? " (yedek)" : ""}`;
}

export function ComparisonCard({ data }: { data: ComparisonResult }) {
  const { rows, report } = data;
  const best = report.oneri.id;
  const pros = new Map(report.tedarikciler.map((t) => [t.id, t]));
  const minLead = Math.min(...rows.map((r) => r.leadTimeDays ?? Infinity));
  const metric: [string, (r: (typeof rows)[number]) => React.ReactNode][] = [
    ["Eşleşme", (r) => <b className="tabular-nums">{r.score}</b>],
    ["Güven skoru", (r) => <span className="tabular-nums">{r.trustScore}</span>],
    ["Kimlik", (r) => (r.identityVerified ? <span className="text-emerald-700">Doğrulanmış</span> : <span className="text-amber-700">Doğrulanmamış</span>)],
    ["Aylık kapasite", (r) => (r.capacity != null ? `${r.capacity.toLocaleString("tr-TR")}${r.capacityRatio ? ` (${r.capacityRatio}×)` : ""}` : "—")],
    ["Kapasite raporu", (r) => (r.capacityDocumented ? <span className="text-emerald-700">✓ Var</span> : <span className="text-neutral-500">Yok</span>)],
    ["Min. sipariş", (r) => (r.moq != null ? r.moq.toLocaleString("tr-TR") : "—")],
    ["Termin", (r) => (r.leadTimeDays != null ? <span className={r.leadTimeDays === minLead ? "font-semibold text-emerald-700" : ""}>{r.leadTimeDays} gün</span> : "—")],
    ["Belgeli sertifika", (r) => (r.certsVerified.length ? <span className="text-emerald-700">✓ {r.certsVerified.map((c) => CERT_TEXT[c] ?? c).join(", ")}</span> : "—")],
    ["Yalnızca beyan", (r) => (r.certsDeclared.length ? <span className="text-amber-700">{r.certsDeclared.map((c) => CERT_TEXT[c] ?? c).join(", ")}</span> : "—")],
    ["İhracat", (r) => (r.exportCountries.length ? r.exportCountries.join(", ") : "—")],
    ["Teklif", (r) => (r.offer ? `${tl(r.offer.unitPrice)} · ${r.offer.leadTimeDays} gün` : <span className="text-neutral-500">Henüz yok</span>)],
  ];

  return (
    <section className="rounded-2xl border border-neutral-200 bg-white p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-lg font-semibold">Karşılaştırma</h3>
        <span className="rounded-full bg-orange-50 px-2.5 py-0.5 text-xs text-orange-700">Tavsiye: {modelLabel(data.meta)}</span>
      </div>
      <p className="mt-1 text-base text-neutral-800">{report.ozet}</p>

      <div className="mt-3 overflow-x-auto">
        <table className="w-full min-w-[680px] text-[15px]">
          <thead>
            <tr>
              <th className="w-36" />
              {rows.map((r) => (
                <th key={r.id} className={`px-3 pb-2 text-left align-bottom font-medium ${r.id === best ? "rounded-t-xl bg-orange-50" : ""}`}>
                  {r.id === best && <span className="mb-1 inline-block rounded-full bg-orange-500 px-2 py-0.5 text-[11px] text-white">Önerilen</span>}
                  <p className="leading-snug">{r.name}</p>
                  <p className="text-sm font-normal text-neutral-500">{r.city}</p>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {metric.map(([label, cell]) => (
              <tr key={label} className="border-t border-neutral-100">
                <td className="py-2.5 pr-3 text-sm text-neutral-600">{label}</td>
                {rows.map((r) => (
                  <td key={r.id} className={`px-3 py-2.5 ${r.id === best ? "bg-orange-50" : ""}`}>
                    {cell(r)}
                  </td>
                ))}
              </tr>
            ))}
            <tr className="border-t border-neutral-100 align-top">
              <td className="py-2.5 pr-3 text-sm text-neutral-600">Artı / eksi</td>
              {rows.map((r) => {
                const pe = pros.get(r.id);
                return (
                  <td key={r.id} className={`px-3 py-2.5 text-sm ${r.id === best ? "rounded-b-xl bg-orange-50" : ""}`}>
                    {pe?.artilar.map((a) => (
                      <p key={a} className="text-emerald-700">+ {a}</p>
                    ))}
                    {pe?.eksiler.map((a) => (
                      <p key={a} className="text-red-700">− {a}</p>
                    ))}
                  </td>
                );
              })}
            </tr>
          </tbody>
        </table>
      </div>

      <div className="mt-4 rounded-xl bg-neutral-50 p-4 text-[15px]">
        <p>
          <span className="font-medium">Neden önerilen: </span>
          {report.oneri.gerekce}
        </p>
        {report.sorulacaklar.length > 0 && (
          <>
            <p className="mt-2 font-medium">Üreticilere sorulacaklar</p>
            <ul className="mt-1 list-disc space-y-0.5 pl-5 text-neutral-700">
              {report.sorulacaklar.map((q) => (
                <li key={q}>{q}</li>
              ))}
            </ul>
          </>
        )}
      </div>
    </section>
  );
}
