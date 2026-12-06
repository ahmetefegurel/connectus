"use client";

import { formatTL, tlToKurus } from "@tedarikhub/shared";
import Link from "next/link";
import { useEffect, useMemo, useState, type FormEvent } from "react";
import { fmtDate, PageHead, useLoad } from "@/components/dashboard";
import { SourceTag } from "@/components/connectus";
import { Icon, type IconName } from "@/components/icons";
import { aiErrorText, ErrorBox, RequireRole } from "@/components/ui";
import { api, errMsg } from "@/lib/api";
import { RFQ_STATUS, RFQ_UNITS, type Category, type MyRfq } from "./shared";

interface Parsed {
  source: string;
  form: {
    title: string;
    categoryId: string | null;
    quantity: number | null;
    unit: (typeof RFQ_UNITS)[number];
    targetUnitPriceTl: number | null;
    deliveryCity: string | null;
    neededBy: string | null;
    description: string;
    hs6: string | null;
    specs: Record<string, unknown>;
  };
  hs: { picks: { code: string; title: string; confidence: number; reason: string }[] };
  missing: string[];
  question: string | null;
}

const AI_EXAMPLES: { icon: IconName; tag: string; text: string }[] = [
  { icon: "sofa", tag: "Otel · restoran", text: "Otel restoranı için 200 adet döşemeli ahşap sandalye, E1 belgeli, 30 gün içinde Ankara'ya, adet 1.900 TL altı" },
  { icon: "tool", tag: "Atölye", text: "Atölyemiz için ayda 100.000 adet 4x40 sunta vidası, İstanbul'a" },
  { icon: "factory", tag: "Ofis", text: "Ofis kurulumu: 40 ergonomik ofis koltuğu, ISO 9001'li üretici, 3 hafta içinde İzmir" },
];

/** ConnectUs: talebi düz yazıyla anlat → AI formu doldursun (HS kodu, belgeler, termin). */
function AiRfqBox({ onParsed }: { onParsed: (p: Parsed) => void }) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [last, setLast] = useState<Parsed | null>(null);
  const run = async (t: string) => {
    setBusy(true);
    setError(null);
    try {
      const r = await api<Parsed>("/ai/rfq-parse", { body: { text: t } });
      setLast(r);
      onParsed(r);
    } catch (e) {
      setError(aiErrorText(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className="copper rfq-ai">
      <div className="row-between" style={{ flexWrap: "wrap", alignItems: "flex-start", gap: 10 }}>
        <div>
          <div className="eyebrow">AI ile yaz · en hızlı yol</div>
          <h2>
            Talebini tek cümleyle yaz, <span className="serif">form dolsun.</span>
          </h2>
          <p className="agent-lead">Ürün, miktar, şehir, termin, bütçe ve belge (E1, FSC, TSE…) yakalanır; HS kodu tablodan seçilir. Sonra aşağıdaki formdan kontrol edip yayınlarsın.</p>
        </div>
        {last && <SourceTag source={last.source} what="Ayrıştırma" />}
      </div>
      {/* Dış form (yeni talep) içinde olduğu için form değil: Enter ve buton kendi çalışır */}
      <div className="composer composer-hero rfq-ai-input">
        <span className="composer-ico" aria-hidden>
          <Icon name="spark" size={22} />
        </span>
        <textarea
          rows={2}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              if (!busy && text.trim().length >= 3) void run(text.trim());
            }
          }}
          placeholder="Örn. Otel restoranı için 200 adet döşemeli ahşap sandalye, E1 belgeli, 30 gün içinde Ankara'ya"
          aria-label="Talebini yaz"
        />
        <button type="button" className="btn btn-accent btn-lg" disabled={busy || text.trim().length < 3} onClick={() => run(text.trim())}>
          {busy ? "Dolduruluyor…" : <>AI ile doldur <Icon name="arrow" size={17} /></>}
        </button>
      </div>
      <div className="rfq-ai-ex">
        {AI_EXAMPLES.map((x) => (
          <button
            key={x.text}
            type="button"
            className="rfq-ai-chip"
            disabled={busy}
            onClick={() => {
              setText(x.text);
              void run(x.text);
            }}
          >
            <Icon name={x.icon} size={15} />
            <span>
              <b>{x.tag}</b> {x.text}
            </span>
          </button>
        ))}
      </div>
      {last?.question && <div className="alert alert-warn">{last.question}</div>}
      <ErrorBox error={error} />
    </section>
  );
}

function RfqForm({ onCreated }: { onCreated: () => void }) {
  const { data: cats } = useLoad<Category[]>("/categories");
  const [title, setTitle] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [quantity, setQuantity] = useState("");
  const [unit, setUnit] = useState<(typeof RFQ_UNITS)[number]>("adet");
  const [target, setTarget] = useState("");
  const [city, setCity] = useState("");
  const [neededBy, setNeededBy] = useState("");
  const [description, setDescription] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [hs, setHs] = useState<Parsed["hs"]["picks"]>([]);
  const [hs6, setHs6] = useState<string | null>(null);
  const [specs, setSpecs] = useState<Record<string, unknown> | null>(null);
  const [createdId, setCreatedId] = useState<string | null>(null);

  const applyAi = (p: Parsed) => {
    const f = p.form;
    if (f.title) setTitle(f.title.slice(0, 140));
    if (f.categoryId) setCategoryId(f.categoryId);
    if (f.quantity) setQuantity(String(f.quantity));
    if (f.unit && (RFQ_UNITS as readonly string[]).includes(f.unit)) setUnit(f.unit);
    if (f.targetUnitPriceTl) setTarget(String(f.targetUnitPriceTl).replace(".", ","));
    if (f.deliveryCity) setCity(f.deliveryCity);
    if (f.neededBy) setNeededBy(f.neededBy);
    if (f.description) setDescription(f.description);
    setHs(p.hs.picks);
    setHs6(f.hs6);
    setSpecs(f.specs);
    setDone(false);
  };

  // Ürün sayfasından "Teklif iste" ile gelindiyse başlık ve kategori dolu gelir
  useEffect(() => {
    const sp = new URLSearchParams(window.location.search);
    const t = sp.get("baslik");
    if (t) setTitle(t.slice(0, 140));
  }, []);
  useEffect(() => {
    const slug = new URLSearchParams(window.location.search).get("kategori");
    const c = slug && cats?.find((x) => x.slug === slug);
    if (c) setCategoryId(c.id);
  }, [cats]);

  const groups = useMemo(() => {
    const m = new Map<string, Category[]>();
    for (const c of cats ?? []) m.set(c.sector, [...(m.get(c.sector) ?? []), c]);
    return [...m.entries()].sort((a, b) => a[0].localeCompare(b[0], "tr"));
  }, [cats]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setDone(false);
    const qty = Number(quantity);
    if (title.trim().length < 5) return setError("Başlık en az 5 karakter olmalı.");
    if (!Number.isInteger(qty) || qty <= 0) return setError("Miktar pozitif bir tam sayı olmalı.");
    const targetNum = target.trim() ? Number(target.replace(",", ".")) : null;
    if (targetNum !== null && (!Number.isFinite(targetNum) || targetNum <= 0)) return setError("Hedef fiyat geçersiz.");
    setBusy(true);
    try {
      const created = await api<{ id: string }>("/rfqs", {
        body: {
          title: title.trim(),
          description: description.trim() || undefined,
          categoryId: categoryId || undefined,
          quantity: qty,
          unit,
          targetUnitPrice: targetNum !== null ? tlToKurus(targetNum) : undefined,
          deliveryCity: city.trim() || undefined,
          neededBy: neededBy || undefined,
          hs6: hs6 ?? undefined,
          specs: specs ?? undefined,
        },
      });
      setTitle("");
      setCategoryId("");
      setQuantity("");
      setTarget("");
      setCity("");
      setNeededBy("");
      setDescription("");
      setHs([]);
      setHs6(null);
      setSpecs(null);
      setCreatedId(created.id);
      setDone(true);
      onCreated();
    } catch (err) {
      setError(errMsg(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form className="card stack" onSubmit={submit}>
      <h3 style={{ margin: 0 }}>Yeni talep</h3>
      <AiRfqBox onParsed={applyAi} />
      <div className="or-divider"><span>ya da formu kendin doldur</span></div>
      <div className="field">
        <label htmlFor="rfq-title">Ürün / başlık</label>
        <input id="rfq-title" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={140} placeholder="Örn. Döşemeli ahşap sandalye, ceviz tonu" required />
      </div>
      <div className="grid-2">
        <div className="field">
          <label htmlFor="rfq-cat">Kategori</label>
          <select id="rfq-cat" value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
            <option value="">Kategori seçin (isteğe bağlı)</option>
            {groups.map(([sector, list]) => (
              <optgroup key={sector} label={sector}>
                {list.map((c) => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
              </optgroup>
            ))}
          </select>
        </div>
        <div className="row" style={{ gap: 10, alignItems: "flex-start" }}>
          <div className="field" style={{ flex: 2 }}>
            <label htmlFor="rfq-qty">Miktar</label>
            <input id="rfq-qty" type="number" min={1} step={1} value={quantity} onChange={(e) => setQuantity(e.target.value)} required />
          </div>
          <div className="field" style={{ flex: 1 }}>
            <label htmlFor="rfq-unit">Birim</label>
            <select id="rfq-unit" value={unit} onChange={(e) => setUnit(e.target.value as typeof unit)}>
              {RFQ_UNITS.map((u) => (
                <option key={u} value={u}>{u}</option>
              ))}
            </select>
          </div>
        </div>
      </div>
      <div className="grid-2">
        <div className="field">
          <label htmlFor="rfq-target">Hedef birim fiyat (TL, KDV hariç)</label>
          <input id="rfq-target" inputMode="decimal" value={target} onChange={(e) => setTarget(e.target.value)} placeholder="İsteğe bağlı" />
        </div>
        <div className="field">
          <label htmlFor="rfq-city">Teslim şehri</label>
          <input id="rfq-city" value={city} onChange={(e) => setCity(e.target.value)} placeholder="Örn. İzmir" />
        </div>
      </div>
      <div className="grid-2">
        <div className="field">
          <label htmlFor="rfq-date">Termin tarihi</label>
          <input id="rfq-date" type="date" value={neededBy} onChange={(e) => setNeededBy(e.target.value)} />
        </div>
      </div>
      {hs.length > 0 && (
        <div className="field">
          <label>Gümrük kodu (HS) — eşleştirmede ürün grubunu belirler</label>
          <div className="chips">
            {hs.map((h) => (
              <button key={h.code} type="button" className={`chip${hs6 === h.code ? " active" : ""}`} title={h.reason} onClick={() => setHs6(h.code)}>
                {h.code.slice(0, 4)}.{h.code.slice(4)} · {h.title.length > 48 ? `${h.title.slice(0, 46)}…` : h.title}
              </button>
            ))}
            <button type="button" className={`chip${hs6 === null ? " active" : ""}`} onClick={() => setHs6(null)}>Kod yok (kategoriye göre eşleştir)</button>
          </div>
        </div>
      )}
      <div className="field">
        <label htmlFor="rfq-desc">Açıklama</label>
        <textarea id="rfq-desc" rows={3} value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Malzeme, gramaj, renk, baskı, paketleme gibi detaylar" />
      </div>
      <ErrorBox error={error} />
      {done && (
        <div className="alert alert-ok">
          Talebiniz yayınlandı. AI uygun üreticileri sıraladı; satıcılar teklif verdikçe aşağıda göreceksiniz.{" "}
          {createdId && <Link href={`/hesabim/teklifler/${createdId}`} style={{ fontWeight: 650, textDecoration: "underline" }}>Eşleşen üreticileri gör →</Link>}
        </div>
      )}
      <div>
        <button className="btn btn-primary" disabled={busy}>{busy ? "Gönderiliyor…" : "Talebi yayınla"}</button>
      </div>
    </form>
  );
}

function BuyerRfqs() {
  const { data, error, reload } = useLoad<MyRfq[]>("/rfqs/mine");
  return (
    <div className="stack">
      <PageHead eyebrow="Taleplerim" title="Teklif" accent="talepleri" />
      <p className="subtle">Bir kez yaz, ilgili satıcılar teklif versin. AI talebini yapılandırır, uygun üreticileri skorlar ve elenenlerin nedenini gösterir; teklifleri yan yana karşılaştırıp en uygununu seçin.</p>
      <RfqForm onCreated={reload} />
      <ErrorBox error={error} />
      <h3 style={{ margin: "8px 0 0" }}>Taleplerim</h3>
      {!data && !error && <div className="empty">Yükleniyor…</div>}
      {data && data.length === 0 && <div className="card empty">Henüz talep oluşturmadınız.</div>}
      {data && data.length > 0 && (
        <div className="card" style={{ overflowX: "auto" }}>
          <table>
            <thead>
              <tr>
                <th>Talep</th>
                <th>Durum</th>
                <th className="r">Miktar</th>
                <th className="r">Teklif</th>
                <th className="r">En iyi fiyat</th>
                <th>Tarih</th>
              </tr>
            </thead>
            <tbody>
              {data.map((r) => (
                <tr key={r.id}>
                  <td>
                    <Link href={`/hesabim/teklifler/${r.id}`} style={{ fontWeight: 600 }}>{r.title}</Link>
                    {r.category && <div className="subtle">{r.category.name}</div>}
                  </td>
                  <td><span className={`badge ${RFQ_STATUS[r.status].tone}`}>{RFQ_STATUS[r.status].label}</span></td>
                  <td className="r num">{r.quantity.toLocaleString("tr-TR")} {r.unit}</td>
                  <td className="r num">{r.quoteCount}</td>
                  <td className="r num">{r.bestUnitPrice !== null ? formatTL(r.bestUnitPrice) : "—"}</td>
                  <td className="subtle">{fmtDate(r.createdAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

export default function Page() {
  return (
    <RequireRole roles={["BUYER"]}>
      <BuyerRfqs />
    </RequireRole>
  );
}
