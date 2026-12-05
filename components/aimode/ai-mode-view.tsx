"use client";

// AI Mod ekranı (ortak): alıcı ve üretici sayfaları içerik verir, bu bileşen kutuyu, sekmeleri, örnekleri,
// "ne yapar / nasıl çalışır" bölümlerini ve sohbet akışını (adımlar + kartlar) çizer.
import { useEffect, useRef, useState } from "react";
import type { AiCard, AiEvent } from "@/lib/aimode/types";
import { ComparisonCard } from "./comparison-card";
import { MatchesCard } from "./matches-card";
import { OfferSuggestionCard, ProducerRfqsCard, ProfileHealthCard } from "./producer-cards";
import { StepList, type StepState } from "./steps";

export type AiTab = { id: string; label: string; soon?: boolean };
export type AiCapability = { tab: string; icon: string; title: string; text: string; example: string; soon?: boolean };
export type AiHowStep = { title: string; text: string };

export type AiModeViewProps = {
  endpoint: string;
  badge: string;
  title: string;
  subtitle: string;
  placeholder: string;
  followPlaceholder: string;
  tabs: AiTab[];
  examples: Record<string, string[]>;
  capabilities: AiCapability[];
  how: AiHowStep[];
  avatar?: string;
};

type Turn = { id: number; text: string; steps: StepState[]; reply: string; cards: AiCard[]; status?: string; error?: string; busy: boolean };

export function CardView({ card }: { card: AiCard }) {
  switch (card.kind) {
    case "matches":
      return <MatchesCard data={card.data} />;
    case "comparison":
      return <ComparisonCard data={card.data} />;
    case "producer_rfqs":
      return <ProducerRfqsCard data={card.data} />;
    case "profile_health":
      return <ProfileHealthCard data={card.data} />;
    case "offer_suggestion":
      return <OfferSuggestionCard data={card.data} />;
  }
}

export function AiModeView(props: AiModeViewProps) {
  const [tab, setTab] = useState(props.tabs[0]?.id ?? "auto");
  const [input, setInput] = useState("");
  const [turns, setTurns] = useState<Turn[]>([]);
  const [rfqId, setRfqId] = useState<string | null>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const busy = turns.some((t) => t.busy);
  const empty = turns.length === 0;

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
    setTurns((all) => [...all, { id, text: q, steps: [], reply: "", cards: [], busy: true }]);
    try {
      const r = await fetch(props.endpoint, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ text: q, tab, rfqId }) });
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
          const e = JSON.parse(line) as AiEvent;
          if (e.t === "step")
            patch(id, (t) => {
              const i = t.steps.findIndex((s) => s.id === e.id);
              const s = { id: e.id, label: e.label, status: e.status, detail: e.detail };
              return { ...t, steps: i < 0 ? [...t.steps, s] : t.steps.map((x, j) => (j === i ? s : x)) };
            });
          else if (e.t === "text") patch(id, (t) => ({ ...t, reply: t.reply + e.v }));
          else if (e.t === "card") {
            const { t: _t, ...card } = e;
            void _t;
            patch(id, (t) => ({ ...t, cards: [...t.cards, card as AiCard] }));
          } else if (e.t === "context") setRfqId(e.rfqId);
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

  return (
    <>
      {empty && (
        <div className="pt-4 text-center">
          <p className="inline-flex items-center gap-2 rounded-full bg-orange-50 px-4 py-1.5 text-sm font-medium text-orange-700">{props.badge}</p>
          <h1 className="mt-5 text-4xl font-semibold tracking-tight sm:text-5xl">{props.title}</h1>
          <p className="mx-auto mt-4 max-w-2xl text-lg leading-relaxed text-neutral-700">{props.subtitle}</p>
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
              {t.cards.map((c, i) => (
                <CardView key={i} card={c} />
              ))}
              {(t.reply || t.busy) && (
                <div className="flex gap-3">
                  <span className="mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-full bg-orange-500 text-sm font-bold text-white">{props.avatar ?? "✦"}</span>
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
            placeholder={rfqId || !empty ? props.followPlaceholder : props.placeholder}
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
              {props.tabs.map((t) => (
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
              {(props.examples[tab] ?? []).map((ex) => (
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
              {props.capabilities.map((c) => (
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
              {props.how.map((h, i) => (
                <li key={h.title} className="flex gap-4 rounded-2xl bg-white p-5 ring-1 ring-neutral-200">
                  <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-neutral-900 text-base font-semibold text-white">{i + 1}</span>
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
    </>
  );
}
