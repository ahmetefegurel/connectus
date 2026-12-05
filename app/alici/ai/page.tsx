"use client";

import { useEffect, useRef, useState } from "react";
import { ComparisonCard } from "@/components/aimode/comparison-card";
import { MatchesCard } from "@/components/aimode/matches-card";
import { StepList, type StepState } from "@/components/aimode/steps";
import { Shell } from "@/components/shell";
import type { AiModeEvent, AiModeTab } from "@/lib/aimode/agent";

const NAV = [
  { href: "/alici/ai", label: "AI Mod" },
  { href: "/alici", label: "Hızlı arama" },
  { href: "/alici/teklifler", label: "Teklifler" },
];

const TABS: { id: AiModeTab; label: string; soon?: boolean }[] = [
  { id: "auto", label: "Öne çıkanlar" },
  { id: "kaynak", label: "Kaynak bulma ve karşılaştırma" },
  { id: "denetim", label: "Tedarikçi denetimi", soon: true },
  { id: "pazarlik", label: "AI pazarlık", soon: true },
];

const EXAMPLES: Record<AiModeTab, string[]> = {
  auto: [
    "Ayda 5.000 adet %100 pamuk baskılı basic tişört, OEKO-TEX sertifikalı, teslim İstanbul, 6 hafta. En iyi 3 üreticiyi karşılaştır.",
    "Bursa Limonlu Örme ihtiyacımı karşılar mı? Belgelerini ve risklerini incele.",
    "İlk 3 üreticiye hedef 85 TL ve 35 gün termin ile teklif iste.",
  ],
  kaynak: [
    "Ayda 5.000 adet %100 pamuk baskılı basic tişört, OEKO-TEX sertifikalı, teslim İstanbul, 6 hafta. En iyi 3 üreticiyi karşılaştır.",
    "10 bin adet pamuklu polo yaka tişört, 45 gün içinde İstanbul'a teslim. Üreticileri karşılaştır.",
    "Otel için 2.000 takım pamuklu nevresim, Antalya teslim, 30 gün.",
  ],
  denetim: [
    "Bursa Limonlu Örme ihtiyacımı karşılar mı? Belgelerini ve risklerini incele.",
    "Önerilen üreticiyi denetle: kapasite beyanı belgeyle uyumlu mu?",
  ],
  pazarlik: [
    "İlk 3 üreticiye hedef 85 TL ve 35 gün termin ile teklif iste.",
    "Limonlu Örme ile 88 TL'ye pazarlık yap, termin 30 gün kalsın.",
  ],
};

type Card = Extract<AiModeEvent, { t: "card" }>;
type Turn = { id: number; text: string; tab: AiModeTab; steps: StepState[]; reply: string; cards: Card[]; status?: string; error?: string; busy: boolean };

export default function AiModePage() {
  const [tab, setTab] = useState<AiModeTab>("auto");
  const [input, setInput] = useState("");
  const [turns, setTurns] = useState<Turn[]>([]);
  const [rfqId, setRfqId] = useState<string | null>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const busy = turns.some((t) => t.busy);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [turns]);

  function patch(id: number, f: (t: Turn) => Turn) {
    setTurns((all) => all.map((t) => (t.id === id ? f(t) : t)));
  }

  async function ask(text = input) {
    const q = text.trim();
    if (q.length < 3 || busy) return;
    setInput("");
    const id = Date.now();
    setTurns((all) => [...all, { id, text: q, tab, steps: [], reply: "", cards: [], busy: true }]);
    try {
      const r = await fetch("/api/ai-mod", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ text: q, tab, rfqId }) });
      if (!r.ok || !r.body) throw new Error((await r.json().catch(() => ({}))).error ?? "İstek başarısız");
      const reader = r.body.getReader();
      const dec = new TextDecoder();
      let buf = "";
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        let nl;
        while ((nl = buf.indexOf("\n")) >= 0) {
          const line = buf.slice(0, nl).trim();
          buf = buf.slice(nl + 1);
          if (!line) continue;
          const e = JSON.parse(line) as AiModeEvent;
          if (e.t === "step")
            patch(id, (t) => {
              const i = t.steps.findIndex((s) => s.id === e.id);
              const s = { id: e.id, label: e.label, status: e.status, detail: e.detail };
              return { ...t, steps: i < 0 ? [...t.steps, s] : t.steps.map((x, j) => (j === i ? s : x)) };
            });
          else if (e.t === "text") patch(id, (t) => ({ ...t, reply: t.reply + e.v }));
          else if (e.t === "card") patch(id, (t) => ({ ...t, cards: [...t.cards, e] }));
          else if (e.t === "context") setRfqId(e.rfqId);
          else if (e.t === "error") patch(id, (t) => ({ ...t, error: e.message }));
          else if (e.t === "done")
            patch(id, (t) => ({
              ...t,
              status: e.mode === "model" ? `${e.model?.includes("muse") ? "Muse Glimmer" : "Claude"} · ${(e.latencyMs / 1000).toFixed(1)} sn` : `kural yolu · ${(e.latencyMs / 1000).toFixed(1)} sn`,
            }));
        }
      }
    } catch (e) {
      patch(id, (t) => ({ ...t, error: (e as Error).message }));
    } finally {
      patch(id, (t) => ({ ...t, busy: false }));
    }
  }

  const empty = turns.length === 0;

  return (
    <Shell who="Kerem · Kuzey Basic Giyim (alıcı)" nav={NAV}>
      {empty && (
        <div className="pt-6 text-center">
          <p className="text-sm font-medium text-orange-600">✦ ConnectUs AI Mod · Muse Glimmer ile</p>
          <h1 className="mt-2 text-3xl font-semibold tracking-tight">Tek soruda tedarik</h1>
          <p className="mt-2 text-neutral-600">Üretici bul, karşılaştır, denetle ve teklif iste. Hepsini tek cümleyle.</p>
        </div>
      )}

      {!empty && (
        <div className="space-y-8">
          {turns.map((t) => (
            <div key={t.id} className="space-y-3">
              <div className="flex justify-end">
                <p className="max-w-[80%] rounded-2xl bg-neutral-900 px-4 py-2 text-sm text-white">{t.text}</p>
              </div>
              <StepList steps={t.steps} />
              {t.cards.map((c, i) =>
                c.kind === "matches" ? <MatchesCard key={i} data={c.data} /> : c.kind === "comparison" ? <ComparisonCard key={i} data={c.data} /> : null,
              )}
              {(t.reply || t.busy) && (
                <div className="flex gap-3">
                  <span className="mt-0.5 grid h-7 w-7 shrink-0 place-items-center rounded-full bg-orange-500 text-xs font-bold text-white">✦</span>
                  <p className="whitespace-pre-wrap text-sm leading-relaxed text-neutral-800">
                    {t.reply || <span className="inline-block h-2 w-2 animate-pulse rounded-full bg-neutral-400" />}
                  </p>
                </div>
              )}
              {t.error && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{t.error}</p>}
              {t.status && <p className="text-right text-xs text-neutral-500">{t.status}</p>}
            </div>
          ))}
          <div ref={endRef} />
        </div>
      )}

      <div className={empty ? "mx-auto mt-8 max-w-3xl" : "sticky bottom-4 mt-8"}>
        <div className="rounded-2xl border border-orange-200 bg-white p-3 shadow-[0_4px_24px_rgba(249,115,22,0.12)] focus-within:border-orange-400">
          <textarea
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                ask();
              }
            }}
            rows={empty ? 3 : 2}
            placeholder={rfqId ? "Devam et: “ilk ikisini karşılaştır”, “önerileni denetle”…" : "Ne üretilmesini istiyorsun? Ürün, miktar, sertifika, teslim yeri ve süre…"}
            className="w-full resize-none bg-transparent text-base outline-none placeholder:text-neutral-400"
          />
          <div className="flex items-center justify-between">
            <span className="text-xs text-neutral-500">{rfqId ? "Son talep bağlamda" : "Enter ile gönder · Shift+Enter yeni satır"}</span>
            <button type="button" onClick={() => ask()} disabled={busy || input.trim().length < 3} className="rounded-xl bg-orange-500 px-4 py-2 text-sm font-medium text-white hover:bg-orange-600 disabled:opacity-40">
              {busy ? "Çalışıyor…" : "Gönder"}
            </button>
          </div>
        </div>

        {empty && (
          <div className="mt-6">
            <div className="flex flex-wrap justify-center gap-2">
              {TABS.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setTab(t.id)}
                  className={`rounded-full px-3.5 py-1.5 text-sm ${tab === t.id ? "bg-neutral-900 text-white" : "bg-white text-neutral-700 ring-1 ring-neutral-200 hover:ring-neutral-400"}`}
                >
                  {t.label}
                  {t.soon && <span className="ml-1.5 text-[10px] opacity-70">yakında</span>}
                </button>
              ))}
            </div>
            <ul className="mt-4 divide-y divide-neutral-100 rounded-2xl border border-neutral-200 bg-white">
              {EXAMPLES[tab].map((ex) => (
                <li key={ex}>
                  <button type="button" onClick={() => setInput(ex)} className="w-full px-4 py-3 text-left text-sm text-neutral-700 hover:bg-orange-50/50">
                    {ex}
                  </button>
                </li>
              ))}
            </ul>
            <p className="mt-3 text-center text-xs text-neutral-500">AI tarafından üretilir. Önemli bilgileri kontrol edin.</p>
          </div>
        )}
      </div>
    </Shell>
  );
}
