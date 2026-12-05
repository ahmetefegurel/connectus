"use client";

import { Shell } from "@/components/shell";
import { useCallback, useEffect, useRef, useState } from "react";
import type { DiscoveryEvent } from "@/lib/ai/discovery-agent";
import type { HsPick } from "@/lib/ai/hs";
import { FIELD_LABEL, formatFieldValue, PROFILE_FIELDS, type ProfileField } from "@/lib/discovery/fields";
import type { ProducerProfile } from "@/lib/producer/profile";
import type { ProductSuggestion } from "@/lib/producer/products";

const DEMO_PRODUCTS = "Penye tişört, polo yaka ve sweatshirt üretiyoruz.";
const DEMO_ANSWERS = [
  "Ayda 15 bin adet çıkarıyoruz, en az 1.000 adet alıyoruz, termin genelde 30 gün.",
  "40 kişiyiz, 18 overlok 8 reçme makinemiz var, OEKO-TEX sertifikamız var.",
];

type ChatMsg = { role: "user" | "assistant"; text: string };
type ToolLog = { name: string; result: string };

export default function ProducerPage() {
  const [profile, setProfile] = useState<ProducerProfile | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [flash, setFlash] = useState<Set<string>>(new Set());
  const prev = useRef<ProducerProfile | null>(null);

  const applyProfile = useCallback((p: ProducerProfile) => {
    const old = prev.current;
    if (old) {
      const changed = PROFILE_FIELDS.filter((k) => JSON.stringify(old.fields[k]) !== JSON.stringify(p.fields[k]));
      if (old.trustScore !== p.trustScore) changed.push("trust" as ProfileField);
      if (changed.length) {
        setFlash(new Set(changed));
        setTimeout(() => setFlash(new Set()), 1600);
      }
    }
    prev.current = p;
    setProfile(p);
  }, []);

  useEffect(() => {
    fetch("/api/uretici/profil")
      .then((r) => r.json())
      .then((j) => (j.error ? setError(j.error) : applyProfile(j)))
      .catch(() => setError("Profil yüklenemedi"));
  }, [applyProfile]);

  return (
    <Shell wide who={`Ayşe · ${profile?.name ?? "üretici"} (üretici)`}>
      <h1 className="text-2xl font-semibold tracking-tight">Firmanı bir kez anlat</h1>
      <p className="mt-1 text-neutral-600">Ürünlerini yaz, birkaç soruya cevap ver; profilin kendiliğinden dolsun.</p>
      {error && <p className="mt-4 rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>}

      <div className="mt-6 grid gap-6 lg:grid-cols-[1fr_360px]">
        <div className="space-y-6">
          <ProductsStep onSaved={applyProfile} saved={profile?.products ?? []} />
          <DiscoveryChat onProfile={applyProfile} />
        </div>
        <aside className="lg:sticky lg:top-6 lg:self-start">{profile && <ProfileCard p={profile} flash={flash} />}</aside>
      </div>
    </Shell>
  );
}

function ProductsStep({ onSaved, saved }: { onSaved: (p: ProducerProfile) => void; saved: ProducerProfile["products"] }) {
  const [text, setText] = useState("");
  const [items, setItems] = useState<ProductSuggestion[] | null>(null);
  const [choice, setChoice] = useState<Record<number, string>>({});
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  async function suggest() {
    setBusy(true);
    setMsg(null);
    try {
      const r = await fetch("/api/uretici/urunler", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ text }) });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error);
      setItems(j.items);
      setChoice(Object.fromEntries((j.items as ProductSuggestion[]).map((it, i) => [i, it.picks[0]?.code ?? ""])));
    } catch (e) {
      setMsg((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function confirm() {
    if (!items) return;
    setBusy(true);
    const payload = items.map((it, i) => {
      const pick = it.picks.find((p) => p.code === choice[i]);
      return { description: it.description, hs6: pick?.code ?? null, confidence: pick?.confidence };
    });
    const r = await fetch("/api/uretici/urunler", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ items: payload }) });
    const j = await r.json();
    setBusy(false);
    if (r.ok) {
      onSaved(j);
      setItems(null);
      setMsg("Ürünler kaydedildi.");
    } else setMsg(j.error);
  }

  return (
    <section className="rounded-xl border border-neutral-200 bg-white p-4">
      <h2 className="font-semibold">1 · Ne üretiyorsunuz?</h2>
      {saved.length > 0 && !items && (
        <ul className="mt-2 flex flex-wrap gap-2">
          {saved.map((p) => (
            <li key={p.id} className="rounded-full bg-neutral-100 px-3 py-1 text-sm">
              {p.description} {p.hs6 && <span className="font-mono text-xs text-neutral-600">{p.hs6.slice(0, 4)}.{p.hs6.slice(4)}</span>}
            </li>
          ))}
        </ul>
      )}
      <div className="mt-3 flex gap-2">
        <input
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={DEMO_PRODUCTS}
          className="flex-1 rounded-lg border border-neutral-200 px-3 py-2 text-sm outline-none focus:border-neutral-900"
        />
        <button type="button" onClick={() => setText(DEMO_PRODUCTS)} className="text-sm text-neutral-600 hover:text-neutral-900">Örnek</button>
        <button
          type="button"
          onClick={suggest}
          disabled={busy || text.trim().length < 3}
          className="rounded-lg bg-neutral-900 px-3 py-2 text-sm font-medium text-white disabled:opacity-40"
        >
          {busy && !items ? "Aranıyor…" : "HS kodu öner"}
        </button>
      </div>
      {items && (
        <div className="mt-4 space-y-3">
          {items.map((it, i) => (
            <div key={i} className="rounded-lg border border-neutral-100 p-3">
              <p className="text-sm font-medium">{it.description}</p>
              <div className="mt-2 space-y-1">
                {it.picks.map((p: HsPick) => (
                  <label key={p.code} className="flex cursor-pointer items-start gap-2 text-sm">
                    <input type="radio" name={`hs-${i}`} checked={choice[i] === p.code} onChange={() => setChoice({ ...choice, [i]: p.code })} className="mt-1" />
                    <span className="font-mono">{p.code.slice(0, 4)}.{p.code.slice(4)}</span>
                    <span className="flex-1 text-neutral-700">{p.description}</span>
                    <span className="tabular-nums text-neutral-600">%{Math.round(p.confidence * 100)}</span>
                  </label>
                ))}
              </div>
              <p className="mt-1 text-xs text-neutral-500">{it.hsMeta.source === "model" ? `Seçim: ${it.hsMeta.model.includes("muse") ? "Muse Glimmer" : "Claude"}` : "Seçim: kural yedeği"}</p>
            </div>
          ))}
          <button type="button" onClick={confirm} disabled={busy} className="rounded-lg bg-neutral-900 px-3 py-2 text-sm font-medium text-white disabled:opacity-40">
            Kodları onayla
          </button>
        </div>
      )}
      {msg && <p className="mt-2 text-sm text-neutral-600">{msg}</p>}
    </section>
  );
}

function DiscoveryChat({ onProfile }: { onProfile: (p: ProducerProfile) => void }) {
  const [msgs, setMsgs] = useState<ChatMsg[]>([]);
  const [tools, setTools] = useState<ToolLog[]>([]);
  const [flags, setFlags] = useState<string[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const started = useRef(false);
  const endRef = useRef<HTMLDivElement>(null);

  const turn = useCallback(
    async (text: string) => {
      setBusy(true);
      if (text) setMsgs((m) => [...m, { role: "user", text }]);
      setMsgs((m) => [...m, { role: "assistant", text: "" }]);
      try {
        const r = await fetch("/api/uretici/kesif", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ text }) });
        if (!r.body) throw new Error("Akış açılamadı");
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
            const e = JSON.parse(line) as DiscoveryEvent;
            if (e.t === "text") setMsgs((m) => m.map((x, i) => (i === m.length - 1 ? { ...x, text: x.text + e.v } : x)));
            else if (e.t === "tool") setTools((t) => [...t, { name: e.name, result: e.result }]);
            else if (e.t === "flag") setFlags((f) => [...f, e.note]);
            else if (e.t === "profile") onProfile(e.profile);
            else if (e.t === "done") setStatus(e.mode === "model" ? `${e.model?.includes("claude") ? "Claude" : e.model} · ${e.latencyMs} ms${e.finished ? " · profil yayında" : ""}` : `kural yedeği${e.finished ? " · profil yayında" : ""}`);
            else if (e.t === "error") setStatus(`Hata: ${e.message}`);
          }
        }
      } catch (e) {
        setStatus(`Hata: ${(e as Error).message}`);
      } finally {
        setBusy(false);
      }
    },
    [onProfile],
  );

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    turn("");
  }, [turn]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }, [msgs]);

  function send(text = input) {
    if (!text.trim() || busy) return;
    setInput("");
    turn(text.trim());
  }

  return (
    <section className="rounded-xl border border-neutral-200 bg-white p-4">
      <div className="flex items-center justify-between">
        <h2 className="font-semibold">2 · Kısa bir sohbet</h2>
        {status && <span className="rounded-full bg-indigo-50 px-2.5 py-0.5 text-xs text-indigo-700">{status}</span>}
      </div>
      <div className="mt-3 max-h-96 space-y-3 overflow-y-auto pr-1">
        {msgs.map((m, i) => (
          <div key={i} className={m.role === "user" ? "flex justify-end" : "flex"}>
            <p className={`max-w-[85%] whitespace-pre-wrap rounded-2xl px-3 py-2 text-sm ${m.role === "user" ? "bg-neutral-900 text-white" : "bg-neutral-100 text-neutral-900"}`}>
              {m.text || <span className="inline-block h-2 w-2 animate-pulse rounded-full bg-neutral-400" />}
            </p>
          </div>
        ))}
        <div ref={endRef} />
      </div>
      {flags.map((f, i) => (
        <p key={i} className="mt-2 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800">Tutarsızlık: {f}</p>
      ))}
      <div className="mt-3 flex gap-2">
        <input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && send()}
          placeholder="Cevabınızı yazın…"
          className="flex-1 rounded-lg border border-neutral-200 px-3 py-2 text-sm outline-none focus:border-neutral-900"
        />
        <button type="button" onClick={() => send()} disabled={busy || !input.trim()} className="rounded-lg bg-neutral-900 px-3 py-2 text-sm font-medium text-white disabled:opacity-40">
          Gönder
        </button>
      </div>
      <div className="mt-2 flex flex-wrap gap-2">
        {DEMO_ANSWERS.map((a, i) => (
          <button key={i} type="button" onClick={() => setInput(a)} className="rounded-full border border-dashed border-neutral-300 px-3 py-1 text-xs text-neutral-600 hover:text-neutral-900">
            Hazır cevap {i + 1}
          </button>
        ))}
      </div>
      {tools.length > 0 && (
        <details className="mt-3 text-xs text-neutral-600" open>
          <summary className="cursor-pointer">Ajanın yaptıkları ({tools.length})</summary>
          <ul className="mt-1 space-y-0.5 font-mono">
            {tools.map((t, i) => (
              <li key={i}>
                <span className="text-indigo-700">{t.name}</span> → {t.result}
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}

function ProfileCard({ p, flash }: { p: ProducerProfile; flash: Set<string> }) {
  const parts: [string, number][] = [
    ["Kimlik", p.trustParts.kimlik],
    ["Belge-beyan tutarlılığı", p.trustParts.tutarlilik],
    ["Sertifika geçerliliği", p.trustParts.sertifika],
    ["Profil doluluk", p.trustParts.doluluk],
  ];
  return (
    <div className="rounded-xl border border-neutral-200 bg-white p-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-xs text-neutral-600">{p.city}{p.district ? ` / ${p.district}` : ""}</p>
          <h2 className="font-semibold leading-snug">{p.name}</h2>
        </div>
        <span className={`shrink-0 rounded-full px-2 py-0.5 text-xs ${p.published ? "bg-emerald-50 text-emerald-700" : "bg-neutral-100 text-neutral-600"}`}>
          {p.published ? "Yayında" : "Taslak"}
        </span>
      </div>

      <div className={`mt-4 rounded-lg p-3 transition-colors duration-700 ${flash.has("trust") ? "bg-emerald-50" : "bg-neutral-50"}`}>
        <div className="flex items-baseline justify-between">
          <span className="text-sm text-neutral-600">Güven skoru</span>
          <span className="text-3xl font-semibold tabular-nums">{p.trustScore}</span>
        </div>
        <div className="mt-2 space-y-1.5">
          {parts.map(([k, v]) => (
            <div key={k}>
              <div className="flex justify-between text-[11px] text-neutral-600">
                <span>{k}</span>
                <span>{Math.round(v * 100)}%</span>
              </div>
              <div className="h-1.5 rounded-full bg-neutral-200">
                <div className="h-1.5 rounded-full bg-neutral-800 transition-all duration-700" style={{ width: `${Math.round(v * 100)}%` }} />
              </div>
            </div>
          ))}
        </div>
      </div>

      <dl className="mt-4 space-y-1.5 text-sm">
        {PROFILE_FIELDS.map((k) => (
          <div key={k} className={`flex justify-between gap-3 rounded px-1.5 py-0.5 transition-colors duration-700 ${flash.has(k) ? "bg-amber-100" : ""}`}>
            <dt className="text-neutral-600">{FIELD_LABEL[k]}{p.missing.includes(k) ? " *" : ""}</dt>
            <dd className={`text-right ${p.fields[k] == null ? "text-neutral-300" : ""}`}>{formatFieldValue(k, p.fields[k])}</dd>
          </div>
        ))}
      </dl>
      {p.missing.length > 0 && <p className="mt-2 text-xs text-neutral-500">* zorunlu, henüz boş</p>}
      {p.narrative && <p className="mt-4 border-t border-neutral-100 pt-3 text-sm text-neutral-700">{p.narrative}</p>}
    </div>
  );
}
