"use client";

import { Shell } from "@/components/shell";
import Link from "next/link";
import { useState } from "react";
import type { StepMeta } from "@/lib/ai/rfq";
import type { RfqPipelineResult } from "@/lib/rfq/pipeline";

const DEMO = "Ayda 5.000 adet %100 pamuk baskılı basic tişört, OEKO-TEX sertifikalı, teslim İstanbul, 6 hafta.";
const CERT: Record<string, string> = { OEKO_TEX: "OEKO-TEX", GOTS: "GOTS", ISO_9001: "ISO 9001", BCI: "BCI", GRS: "GRS", SEDEX: "SEDEX", DIGER: "Diğer" };
const PERIOD: Record<string, string> = { aylik: "/ay", yillik: "/yıl", tek_seferlik: "" };
const nf = new Intl.NumberFormat("tr-TR");

export default function BuyerPage() {
  const [text, setText] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [res, setRes] = useState<RfqPipelineResult | null>(null);

  async function submit() {
    if (text.trim().length < 5) return;
    setLoading(true);
    setError(null);
    try {
      const r = await fetch("/api/rfq", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ text }) });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error ?? "Bir hata oluştu");
      setRes(j);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <Shell who="Kerem · Kuzey Basic Giyim (alıcı)" nav={[{ href: "/alici/ai", label: "AI Mod" }, { href: "/alici", label: "Hızlı arama" }, { href: "/alici/teklifler", label: "Teklifler" }]}>
      <h1 className="text-2xl font-semibold tracking-tight">Ne üretilmesini istiyorsun?</h1>
      <p className="mt-1 text-neutral-600">Tek cümleyle yaz: ürün, miktar, sertifika, teslim yeri ve süre.</p>

      <div className="mt-4 rounded-xl border border-neutral-200 bg-white p-3 focus-within:border-neutral-900">
        <textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) submit();
          }}
          rows={3}
          placeholder={DEMO}
          className="w-full resize-none bg-transparent text-base outline-none placeholder:text-neutral-500"
        />
        <div className="flex items-center justify-between gap-2 pt-2">
          <button type="button" onClick={() => setText(DEMO)} className="text-sm text-neutral-600 hover:text-neutral-900">
            Örnek talebi doldur
          </button>
          <button
            type="button"
            onClick={submit}
            disabled={loading || text.trim().length < 5}
            className="rounded-lg bg-neutral-900 px-4 py-2 text-sm font-medium text-white disabled:opacity-40"
          >
            {loading ? "Aranıyor…" : "Üretici bul"}
          </button>
        </div>
      </div>

      {error && <p className="mt-4 rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>}
      {loading && <LoadingState />}
      {res && !loading && <Results res={res} />}
    </Shell>
  );
}

function LoadingState() {
  return (
    <div className="mt-8 space-y-3" aria-busy>
      {["Talep yapılandırılıyor", "HS kodu aranıyor", "Üreticiler filtreleniyor ve puanlanıyor"].map((s) => (
        <div key={s} className="flex items-center gap-3 text-sm text-neutral-600">
          <span className="h-2 w-2 animate-pulse rounded-full bg-neutral-400" />
          {s}
        </div>
      ))}
    </div>
  );
}

function Results({ res }: { res: RfqPipelineResult }) {
  const r = res.rfq;
  const chips: [string, string | null][] = [
    ["Ürün", [r.urun.charAt(0).toLocaleUpperCase("tr-TR") + r.urun.slice(1), r.urunDetay].filter(Boolean).join(" · ")],
    ["Miktar", r.miktar != null ? `${nf.format(r.miktar)} ${r.birim}${PERIOD[r.periyot]}` : null],
    ["Sertifika", r.sertifikalar.length ? r.sertifikalar.map((c) => CERT[c] ?? c).join(", ") : null],
    ["Teslim", r.teslimSehri],
    ["Termin", r.terminGun != null ? `${r.terminGun} gün` : null],
    ["Hedef fiyat", r.hedefBirimFiyatTl != null ? `${nf.format(r.hedefBirimFiyatTl)} TL` : null],
  ];

  return (
    <div className="mt-8 space-y-8">
      <section>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-medium uppercase tracking-wide text-neutral-600">Talep</h2>
          <StepBadge label="Ayrıştırma" meta={res.steps.rfq} />
        </div>
        <div className="mt-3 flex flex-wrap gap-2">
          {chips.filter(([, v]) => v).map(([k, v]) => (
            <span key={k} className="rounded-full border border-neutral-200 bg-white px-3 py-1 text-sm">
              <span className="text-neutral-600">{k}: </span>
              {v}
            </span>
          ))}
        </div>
        {r.netlestirmeSorusu && (
          <p className="mt-3 rounded-lg bg-amber-50 px-4 py-2 text-sm text-amber-800">{r.netlestirmeSorusu}</p>
        )}
      </section>

      <section>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-medium uppercase tracking-wide text-neutral-600">HS kodu önerisi</h2>
          <StepBadge label={`HS seçimi · arama: ${res.hs.retrieval === "vektor" ? "vektör" : "kelime"}`} meta={res.steps.hs} />
        </div>
        <ul className="mt-3 divide-y divide-neutral-100 rounded-xl border border-neutral-200 bg-white">
          {res.hs.picks.map((p, i) => (
            <li key={p.code} className="flex items-start gap-4 px-4 py-3">
              <span className={`font-mono text-sm ${i === 0 ? "font-semibold" : "text-neutral-600"}`}>
                {p.code.slice(0, 4)}.{p.code.slice(4)}
              </span>
              <div className="flex-1">
                <p className="text-sm">{p.description}</p>
                <p className="text-xs text-neutral-600">{p.reason}</p>
              </div>
              <span className="text-sm tabular-nums text-neutral-600">%{Math.round(p.confidence * 100)}</span>
            </li>
          ))}
        </ul>
      </section>

      <section>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-medium uppercase tracking-wide text-neutral-600">
            Uygun üreticiler ({res.matches.length})
          </h2>
          <StepBadge label="Gerekçeler" meta={res.steps.explain} />
        </div>
        {res.matches.length === 0 ? (
          <p className="mt-3 rounded-xl border border-dashed border-neutral-300 px-4 py-6 text-center text-sm text-neutral-600">
            Bu talebe uyan üretici yok. Elenenlerin nedenlerine bakıp miktarı, termini ya da sertifika şartını gevşetebilirsin.
          </p>
        ) : (
          <div className="mt-3 grid gap-3">
            {res.matches.map((m, i) => (
              <article key={m.orgId} className="rounded-xl border border-neutral-200 bg-white p-4">
                <div className="flex items-start justify-between gap-4">
                  <div>
                    <p className="text-xs text-neutral-600">#{i + 1} · {m.city}{m.district ? ` / ${m.district}` : ""}</p>
                    <h3 className="font-semibold">{m.name}</h3>
                  </div>
                  <div className="text-right">
                    <p className="text-2xl font-semibold tabular-nums">{m.score}</p>
                    <p className="text-xs text-neutral-600">eşleşme</p>
                  </div>
                </div>
                <p className="mt-2 text-sm text-neutral-800">{m.why}</p>
                <div className="mt-3 flex flex-wrap items-center gap-2 text-xs">
                  <span className={`rounded-full px-2 py-0.5 ${m.trustScore >= 80 ? "bg-emerald-50 text-emerald-700" : m.trustScore >= 60 ? "bg-amber-50 text-amber-700" : "bg-neutral-100 text-neutral-600"}`}>
                    Güven {m.trustScore}
                  </span>
                  {m.identityVerified && <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-emerald-700">Kimlik doğrulandı</span>}
                  {m.certifications.map((c) =>
                    m.verifiedDocs.includes(c) ? (
                      <span key={c} className="rounded-full bg-emerald-50 px-2 py-0.5 text-emerald-700" title="Belge AI kontrolünden geçti, operatör onayı bekliyor">
                        ✓ {CERT[c] ?? c} · AI kontrolünden geçti
                      </span>
                    ) : (
                      <span key={c} className="rounded-full bg-neutral-100 px-2 py-0.5 text-neutral-700">{CERT[c] ?? c} (beyan)</span>
                    ),
                  )}
                  {m.verifiedDocs.includes("KAPASITE_RAPORU") && (
                    <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-emerald-700">✓ Kapasite belgeli</span>
                  )}
                </div>
                <ScoreBars c={m.components} />
              </article>
            ))}
          </div>
        )}
      </section>

      {res.rejected.length > 0 && (
        <details className="rounded-xl border border-neutral-200 bg-white">
          <summary className="cursor-pointer px-4 py-3 text-sm font-medium">
            Elenenler ({res.rejected.length}) — neden uygun değiller
          </summary>
          <ul className="divide-y divide-neutral-100 border-t border-neutral-100">
            {res.rejected.map((x) => (
              <li key={x.orgId} className="px-4 py-2 text-sm">
                <span className="font-medium">{x.name}</span>
                <span className="text-neutral-600"> · {x.city}</span>
                <p className="text-red-700">{x.reasons.join(" · ")}</p>
              </li>
            ))}
          </ul>
        </details>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-neutral-500">Toplam {res.totalMs} ms · talep no {res.rfqId.slice(0, 8)}</p>
        <Link href="/alici/teklifler" className="rounded-lg bg-neutral-900 px-4 py-2 text-sm font-medium text-white">
          Teklifleri gör →
        </Link>
      </div>
    </div>
  );
}

function ScoreBars({ c }: { c: { urun: number; kapasite: number; guven: number; anlamsal: number } }) {
  const rows: [string, number][] = [
    ["Ürün", c.urun],
    ["Kapasite", c.kapasite],
    ["Güven", c.guven],
    ["Anlamsal", c.anlamsal],
  ];
  return (
    <div className="mt-3 grid grid-cols-4 gap-3">
      {rows.map(([k, v]) => (
        <div key={k}>
          <div className="h-1.5 rounded-full bg-neutral-100">
            <div className="h-1.5 rounded-full bg-neutral-800" style={{ width: `${Math.round(v * 100)}%` }} />
          </div>
          <p className="mt-1 text-[11px] text-neutral-600">{k}</p>
        </div>
      ))}
    </div>
  );
}

function shortModel(id: string) {
  if (id.includes("muse")) return "Muse Glimmer";
  if (id.includes("claude")) return "Claude";
  return id;
}

function StepBadge({ label, meta }: { label: string; meta: StepMeta }) {
  if (meta.source === "model") {
    return (
      <span className="rounded-full bg-indigo-50 px-2.5 py-0.5 text-xs text-indigo-700">
        {label}: {shortModel(meta.model)}
        {meta.fallbackUsed ? " (yedek)" : ""} · {meta.latencyMs} ms
      </span>
    );
  }
  return (
    <span title={meta.error} className="rounded-full bg-neutral-100 px-2.5 py-0.5 text-xs text-neutral-600">
      {label}: kural yedeği
    </span>
  );
}
