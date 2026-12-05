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

const CAPABILITIES: { tab: AiModeTab; icon: string; title: string; text: string; example: string; soon?: boolean }[] = [
  {
    tab: "kaynak",
    icon: "🔍",
    title: "Üretici bul ve karşılaştır",
    text: "Ne istediğini yaz; AI 25 doğrulanmış üreticiyi tarar, uymayanları nedeniyle eler, en iyileri yan yana koyar ve birini önerir.",
    example: "“Ayda 5.000 pamuklu tişört, OEKO-TEX, İstanbul teslim”",
  },
  {
    tab: "denetim",
    icon: "🛡️",
    title: "Tedarikçiyi denetle",
    text: "Bir üreticinin belgelerini, beyan-belge tutarlılığını ve güven skorunu inceler; uygun mu, riskli mi söyler.",
    example: "“Limonlu Örme ihtiyacımı karşılar mı?”",
    soon: true,
  },
  {
    tab: "pazarlik",
    icon: "🤝",
    title: "AI ile pazarlık",
    text: "Hedef fiyat ve termini ver; AI üreticilere talep mesajı yazar, cevapları ve karşı teklifleri tek yerde toplar.",
    example: "“İlk 3 üreticiden 85 TL hedefle teklif iste”",
    soon: true,
  },
];

const HOW = [
  { n: "1", title: "Tek cümle yaz", text: "Ürün, miktar, sertifika, teslim yeri ve süre. Form yok." },
  { n: "2", title: "AI işi yapar", text: "Talebi yapılandırır, HS kodunu bulur, üreticileri filtreler, puanlar ve karşılaştırır." },
  { n: "3", title: "Kararı sen ver", text: "Gerekçeleri gör, denetle, teklif iste. Her AI adımı sağ üstteki “AI paneli”nde açık." },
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
    <Shell wide who="Kerem · Kuzey Basic Giyim (alıcı)" nav={NAV}>
      {empty && (
        <div className="pt-4 text-center">
          <p className="inline-flex items-center gap-2 rounded-full bg-orange-50 px-4 py-1.5 text-sm font-medium text-orange-700">
            ✦ ConnectUs AI Mod · Meta Muse Glimmer ile çalışır
          </p>
          <h1 className="mt-5 text-4xl font-semibold tracking-tight sm:text-5xl">Tek soruda tedarik</h1>
          <p className="mx-auto mt-4 max-w-2xl text-lg leading-relaxed text-neutral-700">
            Türkiye&apos;deki doğrulanmış tekstil üreticilerini bulmak, karşılaştırmak ve teklif almak için
            form doldurma. Ne istediğini bir cümleyle yaz, gerisini AI yapsın.
          </p>
        </div>
      )}

      {!empty && (
        <div className="space-y-8">
          {turns.map((t) => (
            <div key={t.id} className="space-y-3">
              <div className="flex justify-end">
                <p className="max-w-[80%] rounded-2xl bg-neutral-900 px-5 py-3 text-base text-white">{t.text}</p>
              </div>
              <StepList steps={t.steps} />
              {t.cards.map((c, i) =>
                c.kind === "matches" ? <MatchesCard key={i} data={c.data} /> : c.kind === "comparison" ? <ComparisonCard key={i} data={c.data} /> : null,
              )}
              {(t.reply || t.busy) && (
                <div className="flex gap-3">
                  <span className="mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-full bg-orange-500 text-sm font-bold text-white">✦</span>
                  <p className="whitespace-pre-wrap text-base leading-relaxed text-neutral-900">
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

      <div className={empty ? "mx-auto mt-10 max-w-3xl" : "sticky bottom-4 mt-8"}>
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
            className="w-full resize-none bg-transparent text-lg outline-none placeholder:text-neutral-400"
          />
          <div className="flex items-center justify-between">
            <span className="text-xs text-neutral-500">{rfqId ? "Son talep bağlamda" : "Enter ile gönder · Shift+Enter yeni satır"}</span>
            <button type="button" onClick={() => ask()} disabled={busy || input.trim().length < 3} className="rounded-xl bg-orange-500 px-5 py-2.5 text-base font-medium text-white hover:bg-orange-600 disabled:opacity-40">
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
                  className={`rounded-full px-4 py-2 text-[15px] ${tab === t.id ? "bg-neutral-900 text-white" : "bg-white text-neutral-700 ring-1 ring-neutral-200 hover:ring-neutral-400"}`}
                >
                  {t.label}
                  {t.soon && <span className="ml-1.5 text-[10px] opacity-70">yakında</span>}
                </button>
              ))}
            </div>
            <ul className="mt-4 divide-y divide-neutral-100 rounded-2xl border border-neutral-200 bg-white">
              {EXAMPLES[tab].map((ex) => (
                <li key={ex}>
                  <button type="button" onClick={() => setInput(ex)} className="group flex w-full items-center gap-3 px-5 py-4 text-left text-base text-neutral-800 hover:bg-orange-50/60">
                    <span className="flex-1">{ex}</span>
                    <span className="shrink-0 text-sm font-medium text-orange-600 opacity-60 group-hover:opacity-100">Dene →</span>
                  </button>
                </li>
              ))}
            </ul>
            <p className="mt-3 text-center text-xs text-neutral-500">AI tarafından üretilir. Önemli bilgileri kontrol edin.</p>

            <h2 className="mt-14 text-center text-sm font-semibold uppercase tracking-wider text-neutral-500">AI Mod ne yapar?</h2>
            <div className="mt-4 grid gap-4 sm:grid-cols-3">
              {CAPABILITIES.map((c) => (
                <button
                  key={c.tab}
                  type="button"
                  onClick={() => setTab(c.tab)}
                  className={`rounded-2xl border bg-white p-5 text-left transition hover:border-orange-300 hover:shadow-sm ${tab === c.tab ? "border-orange-400" : "border-neutral-200"}`}
                >
                  <span className="text-3xl">{c.icon}</span>
                  <h3 className="mt-3 text-lg font-semibold">
                    {c.title}
                    {c.soon && <span className="ml-2 align-middle text-xs font-normal text-neutral-500">yakında</span>}
                  </h3>
                  <p className="mt-2 text-[15px] leading-relaxed text-neutral-700">{c.text}</p>
                  <p className="mt-3 text-sm text-orange-700">{c.example}</p>
                </button>
              ))}
            </div>

            <h2 className="mt-14 text-center text-sm font-semibold uppercase tracking-wider text-neutral-500">Nasıl çalışır?</h2>
            <ol className="mt-4 grid gap-4 sm:grid-cols-3">
              {HOW.map((h) => (
                <li key={h.n} className="flex gap-4 rounded-2xl bg-white p-5 ring-1 ring-neutral-200">
                  <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-neutral-900 text-base font-semibold text-white">{h.n}</span>
                  <div>
                    <p className="text-base font-semibold">{h.title}</p>
                    <p className="mt-1 text-[15px] leading-relaxed text-neutral-700">{h.text}</p>
                  </div>
                </li>
              ))}
            </ol>
          </div>
        )}
      </div>
    </Shell>
  );
}
