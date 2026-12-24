"use client";

import { formatTL } from "@tedarikhub/shared";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState, type FormEvent } from "react";
import { Icon, type IconName } from "@/components/icons";
import { RiskInputs, RiskValidationPanel, RiskView, toInt, type RiskInput, type RiskResult } from "@/components/risk";
import { ErrorBox, RequireBuyer } from "@/components/ui";
import { AiModeNav } from "../ajan/modes";
import { api, errMsg } from "@/lib/api";

type Metric = "kapanis" | "sorunsuz" | "termin" | "hiz" | "esneklik" | "yaraticilik" | "cesitlilik" | "buyukSiparis" | "guven" | "fiyat";
interface Ranked {
  offer: { sellerOrgId: string; sellerName: string; city: string; district: string | null; manufacturer: boolean; productId: string; productTitle: string; unitPrice: number; stockPieces: number; image: string | null };
  score: number;
  fit: { ok: boolean; factor: number; text: string | null };
  reasons: { metric: Metric; title: string; value: number; avg: number; text: string }[];
  risks: { level: "yuksek" | "orta" | "bilgi"; text: string }[];
  metrics: Record<Metric, { value: number; n: number; avg: number }>;
  newSeller: boolean;
  evidence: { conversations: number; orders: number };
  opening: string;
}
interface MatchResponse {
  intent: { family: string | null; familyLabel: string | null; quantity: number | null; quality: string | null; priorityLabels: string[]; parsedBy: string; topWeights: { metric: Metric; title: string; weight: number }[] };
  results: Ranked[];
  baseline: { rank: number; sellerName: string; routerRank: number }[];
  tips: string[];
  data: { conversations: number; synthetic: number; sellers: number };
  disclosure: string;
}
interface Score {
  hit1: number;
  hit3: number;
  ndcg3: number;
  badPick: number;
}
interface Evaluation {
  queries: number;
  sellersPerQuery: number;
  router: Score;
  baseline: Score;
  random: Score;
  note: string;
}
interface Validation {
  holdout: {
    trainConversations: number;
    testConversations: number;
    targets: { key: string; label: string; cases: number; eventRate: number; brierKarne: number; brierBaseline: number; skill: number; auc: number; spearman: number | null; sellersCompared: number }[];
  };
  prior: { strength: number; skillAvg: number; skillByTarget: Record<string, number>; hit1: number; ndcg3: number; top1Agreement: number }[];
  perturb: {
    trials: number;
    truthShift: { hit1Min: number; hit1Avg: number; ndcg3Min: number; ndcg3Avg: number; baselineHit1Avg: number; beatsBaseline: number };
    routerShift: { top1AgreementMin: number; top1AgreementAvg: number; hit1Min: number; hit1Avg: number };
  };
  note: string;
}

interface SellerEvidence {
  outcomes: Record<string, number>;
  labels: Record<Metric, { title: string; explain: string }>;
  families: { family: string; label: string; conversations: number; orders: number; maxDelivered: number }[];
  examples: { outcome: string; productTitle: string; quantity: number; excerpt: { from: string; text: string }[] }[];
}

const EXAMPLES: { icon: IconName; tag: string; text: string }[] = [
  { icon: "shield", tag: "Sorunsuz iş", text: "10000 tane A kalite mobilya tekeri istiyorum, başım ağrımasın, satıcıyla anlaşabileyim" },
  { icon: "clock", tag: "Acil", text: "Mutfak dolabı için 2000 frenli menteşe, acil lazım" },
  { icon: "wallet", tag: "Bütçe sıkı", text: "Ucuz kulp arıyorum 5 bin adet, bütçe sıkı" },
  { icon: "box", tag: "Muadil olur", text: "Sünger 500 paket, stok yoksa muadil de olur" },
  { icon: "tool", tag: "Tek yerden", text: "Teker, menteşe, ray hepsini tek yerden almak istiyorum" },
  { icon: "factory", tag: "Büyük sipariş", text: "Otel projesi için 3000 adet çekmece rayı, üreticiden, termin önemli" },
];
const METRIC_ORDER: Metric[] = ["sorunsuz", "termin", "guven", "kapanis", "hiz", "esneklik", "yaraticilik", "fiyat", "buyukSiparis", "cesitlilik"];
const SHORT: Record<Metric, string> = {
  kapanis: "Anlaşma",
  sorunsuz: "Sorunsuz",
  termin: "Termin",
  hiz: "Hız",
  esneklik: "Pazarlık",
  yaraticilik: "Çözüm",
  cesitlilik: "Çeşit",
  buyukSiparis: "Büyük sip.",
  guven: "Güven",
  fiyat: "Fiyat",
};
const OUTCOME: Record<string, string> = { COMPLETED: "Tamamlandı", RETURNED: "İade/itiraz", NO_DEAL: "Anlaşma olmadı" };
const pct = (x: number) => `%${Math.round(x * 100)}`;

function Bars({ r, important }: { r: Ranked; important: Set<Metric> }) {
  return (
    <div className="mt-bars">
      {METRIC_ORDER.map((m) => {
        const v = r.metrics[m];
        const tone = v.value >= v.avg + 0.04 ? "up" : v.value <= v.avg - 0.04 ? "down" : "";
        return (
          <div key={m} className={`mt-bar ${important.has(m) ? "imp" : ""}`} title={`${SHORT[m]}: ${pct(v.value)} · platform ${pct(v.avg)} · ${v.n} gözlem`}>
            <span className="mt-bar-label">{SHORT[m]}</span>
            <span className="mt-bar-track">
              <span className={`mt-bar-fill ${tone}`} style={{ width: `${Math.round(v.value * 100)}%` }} />
              <span className="mt-bar-avg" style={{ left: `${Math.round(v.avg * 100)}%` }} />
            </span>
          </div>
        );
      })}
    </div>
  );
}

function Evidence({ sellerId }: { sellerId: string }) {
  const [d, setD] = useState<SellerEvidence | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    api<SellerEvidence>(`/karne/satici/${sellerId}`).then(setD).catch((e) => setErr(errMsg(e)));
  }, [sellerId]);
  if (err) return <ErrorBox error={err} />;
  if (!d) return <div className="subtle">Yükleniyor…</div>;
  return (
    <div className="mt-evidence">
      <div className="mt-ev-row">
        {Object.entries(OUTCOME).map(([k, label]) => (
          <span key={k} className="badge">
            {label}: <span className="num">{d.outcomes[k] ?? 0}</span>
          </span>
        ))}
      </div>
      <div className="subtle" style={{ marginTop: 6 }}>
        Satış yaptığı aileler: {d.families.filter((f) => f.orders > 0).map((f) => `${f.label} (${f.orders} sipariş, en büyük ${f.maxDelivered.toLocaleString("tr-TR")})`).join(" · ") || "—"}
      </div>
      {d.examples.map((ex) => (
        <div key={ex.outcome} className="mt-excerpt">
          <div className="eyebrow">
            {OUTCOME[ex.outcome]} · {ex.quantity.toLocaleString("tr-TR")} adet {ex.productTitle}
          </div>
          {ex.excerpt.map((m, i) => (
            <div key={i} className={`mt-msg ${m.from}`}>
              <b>{m.from === "buyer" ? "Alıcı" : "Satıcı"}:</b> {m.text}
            </div>
          ))}
        </div>
      ))}
      <p className="subtle" style={{ marginTop: 8 }}>
        Alıcı kimlikleri gizlidir. Örnekler, işin bağlandığı ya da koptuğu anı gösterir.
      </p>
    </div>
  );
}

/** Bu satıcıdan bu adetle sipariş verilirse risk: sohbet başlamadan, yalnızca satıcının geçmişi, adet, fiyat ve terminle */
function useSellerRisk(r: Ranked, quantity: number | null) {
  const [input, setInput] = useState<RiskInput>({ adet: quantity ? String(quantity) : "", fiyat: "", termin: "" });
  const [d, setD] = useState<RiskResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = async (v: RiskInput) => {
    const adet = toInt(v.adet);
    if (!adet) return;
    setBusy(true);
    setError(null);
    try {
      setD(
        await api<RiskResult>("/risk/siparis", {
          body: { sellerOrgId: r.offer.sellerOrgId, productTitle: r.offer.productTitle, quantity: adet, unitPrice: r.offer.unitPrice, promisedDays: toInt(v.termin) ?? undefined },
        }),
      );
    } catch (e) {
      setError(errMsg(e));
    } finally {
      setBusy(false);
    }
  };
  useEffect(() => {
    if (quantity) void run({ adet: String(quantity), fiyat: "", termin: "" });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [r.offer.sellerOrgId, quantity]);
  return { d, busy, error, input, setInput, run };
}

function SellerCard({ r, rank, important, quantity }: { r: Ranked; rank: number; important: Set<Metric>; quantity: number | null }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [riskOpen, setRiskOpen] = useState(false);
  const risk = useSellerRisk(r, quantity);
  const [writing, setWriting] = useState(false);
  const [draft, setDraft] = useState(r.opening);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const high = r.risks.filter((k) => k.level === "yuksek").length;

  const send = async () => {
    setBusy(true);
    setError(null);
    try {
      const conv = await api<{ id: string }>("/conversations", { body: { sellerOrgId: r.offer.sellerOrgId, productId: r.offer.productId } });
      await api(`/conversations/${conv.id}/messages`, { body: { body: draft.trim() } });
      router.push(`/mesajlar/${conv.id}`);
    } catch (e) {
      setError(errMsg(e));
      setBusy(false);
    }
  };

  return (
    <article className={`card mt-card ${high ? "risky" : ""}`}>
      <div className="mt-head">
        <span className="mt-rank num">{rank}</span>
        {r.offer.image && <img className="mt-img" src={r.offer.image} alt="" />}
        <div className="mt-who">
          <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
            <Link href={`/magaza/${r.offer.sellerOrgId}`} className="mt-name">
              {r.offer.sellerName}
            </Link>
            {r.offer.manufacturer && <span className="badge badge-info">Üretici</span>}
            {r.newSeller && <span className="badge badge-warn">Yeni satıcı · az veri</span>}
            {high > 0 && <span className="badge badge-danger">{high} yüksek risk</span>}
            {risk.d && (
              <button type="button" className={`badge ${risk.d.level === "yuksek" ? "badge-danger" : risk.d.level === "orta" ? "badge-warn" : "badge-ok"}`} onClick={() => setRiskOpen(true)} title="Sipariş riskinin nedenlerini gör">
                Sipariş riski {risk.d.levelLabel.toLocaleLowerCase("tr-TR")} · %{Math.round(risk.d.probability * 100)}
              </button>
            )}
          </div>
          <div className="subtle">
            {r.offer.city}
            {r.offer.district ? ` / ${r.offer.district}` : ""} · {r.evidence.conversations} geçmiş sohbet, {r.evidence.orders} sipariş
          </div>
          <Link href={`/urun/${r.offer.productId}`} className="subtle mt-product">
            {r.offer.productTitle} · <span className="num">{formatTL(r.offer.unitPrice)}</span>/adet + KDV
          </Link>
        </div>
        <div className="mt-score">
          <span className="num">{Math.round(r.score * 100)}</span>
          <span className="subtle">uygunluk</span>
        </div>
      </div>

      {r.reasons.length > 0 && (
        <ul className="mt-reasons">
          {r.reasons.map((x) => (
            <li key={x.metric}>
              <span className="mt-ok">✓</span> {x.text}
            </li>
          ))}
          {r.fit.ok && r.fit.text && (
            <li>
              <span className="mt-ok">✓</span> {r.fit.text}
            </li>
          )}
        </ul>
      )}
      {r.risks.length > 0 && (
        <ul className="mt-risks">
          {r.risks.map((k, i) => (
            <li key={i} className={k.level}>
              <span className="mt-dot" /> {k.text}
            </li>
          ))}
        </ul>
      )}

      <Bars r={r} important={important} />

      <div className="row" style={{ gap: 8, marginTop: 14, flexWrap: "wrap" }}>
        <button className="btn btn-primary btn-sm" onClick={() => setWriting((v) => !v)}>
          Satıcıya yaz
        </button>
        <button className="btn btn-ghost btn-sm" onClick={() => setOpen((v) => !v)}>
          {open ? "Kanıtı gizle" : "Neden? Kanıtı gör"}
        </button>
        <button className="btn btn-ghost btn-sm" onClick={() => setRiskOpen((v) => !v)}>
          {riskOpen ? "Sipariş riskini gizle" : "Sipariş riski"}
        </button>
      </div>
      {riskOpen && (
        <div className="risk-wrap">
          {risk.d ? (
            <RiskView d={risk.d} note={`Bu satıcıdan ${toInt(risk.input.adet)?.toLocaleString("tr-TR") ?? "?"} adet, ${formatTL(r.offer.unitPrice)}/adet fiyatla sipariş verilirse. Satıcıyla yazışmaya başlayınca skor sohbet sayfasında sohbete göre güncellenir.`} />
          ) : (
            !risk.busy && <p className="subtle" style={{ marginTop: 12 }}>Kaç adet alacağınızı yazın, bu satıcıdan sipariş riskini hesaplayalım.</p>
          )}
          <div style={{ marginTop: 10 }}>
            <RiskInputs value={risk.input} onChange={risk.setInput} onSubmit={() => risk.run(risk.input)} busy={risk.busy} withPrice={false} />
          </div>
          <ErrorBox error={risk.error} />
        </div>
      )}
      {writing && (
        <div className="mt-write">
          <div className="eyebrow">Hazır ilk mesaj (düzenleyebilirsiniz)</div>
          <textarea value={draft} onChange={(e) => setDraft(e.target.value)} rows={4} />
          <ErrorBox error={error} />
          <button className="btn btn-accent btn-sm" disabled={busy || draft.trim().length < 3} onClick={send}>
            {busy ? "Gönderiliyor…" : "Gönder ve sohbete geç"}
          </button>
        </div>
      )}
      {open && <Evidence sellerId={r.offer.sellerOrgId} />}
    </article>
  );
}

function EvaluationPanel() {
  const [e, setE] = useState<Evaluation | null>(null);
  useEffect(() => {
    api<Evaluation>("/karne/degerlendirme").then(setE).catch(() => null);
  }, []);
  if (!e) return null;
  const rows: [string, keyof Score, boolean][] = [
    ["İlk öneri gerçekten en uygun", "hit1", true],
    ["En uygun satıcı ilk 3'te", "hit3", true],
    ["Sıralama kalitesi (NDCG@3)", "ndcg3", true],
    ["Kötü satıcıya yönlendirme", "badPick", false],
  ];
  return (
    <div className="card card-flat mt-eval">
      <div className="eyebrow">İç tutarlılık · {e.queries} test isteği, istek başına ~{e.sellersPerQuery} aday</div>
      <table className="mt-eval-table">
        <thead>
          <tr>
            <th />
            <th>Akıllı eşleştirme</th>
            <th>Klasik arama</th>
            <th>Rastgele</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(([label, k, higher]) => (
            <tr key={k}>
              <td>{label}</td>
              <td className={`num ${(higher ? e.router[k] >= e.baseline[k] : e.router[k] <= e.baseline[k]) ? "win" : ""}`}>{pct(e.router[k])}</td>
              <td className="num">{pct(e.baseline[k])}</td>
              <td className="num">{pct(e.random[k])}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="subtle" style={{ marginTop: 8 }}>
        {e.note}
      </p>
    </div>
  );
}

const signed = (x: number) => `${x > 0 ? "+" : x < 0 ? "−" : ""}%${Math.abs(Math.round(x * 100))}`;
const range = (xs: number[]) => {
  const lo = pct(Math.min(...xs));
  const hi = pct(Math.max(...xs));
  return lo === hi ? lo : `${lo}–${hi}`;
};

function ValidationPanel() {
  const [v, setV] = useState<Validation | null>(null);
  useEffect(() => {
    api<Validation>("/karne/dogrulama").then(setV).catch(() => null);
  }, []);
  if (!v) return null;
  const { truthShift: t, routerShift: r } = v.perturb;
  const weak = v.holdout.targets.filter((x) => x.skill <= 0);
  const fixFor = (key: string) => [...v.prior].sort((a, b) => (b.skillByTarget[key] ?? 0) - (a.skillByTarget[key] ?? 0))[0]!;
  return (
    <div className="card card-flat mt-eval">
      <div className="eyebrow">Geleceği tahmin · eski sohbetlerden kurulan karne, yeni {v.holdout.testConversations.toLocaleString("tr-TR")} sohbette</div>
      <table className="mt-eval-table">
        <thead>
          <tr>
            <th />
            <th title="Rastgele bir 'oldu' vakasına 'olmadı' vakasından yüksek olasılık verme şansı; %50 = yazı tura">Ayırt etme</th>
            <th title="Herkese platform ortalamasını söylemeye göre tahmin hatasındaki düşüş (Brier)">Ortalamaya göre</th>
          </tr>
        </thead>
        <tbody>
          {v.holdout.targets.map((x) => (
            <tr key={x.key}>
              <td>
                {x.label} <span className="subtle">({x.cases} vaka, %{Math.round(x.eventRate * 100)})</span>
              </td>
              <td className={`num ${x.auc > 0.55 ? "win" : ""}`}>{pct(x.auc)}</td>
              <td className={`num ${x.skill > 0 ? "win" : ""}`}>{signed(x.skill)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="subtle" style={{ marginTop: 8 }}>
        Karne gizli karakteri görmeden, yalnızca satıcının eski pazarlıklarından kuruldu; tahminler yeni dönemde gerçekte ne olduğuyla karşılaştırıldı.
        {weak.map((x) => {
          const f = fixFor(x.key);
          const fixed = (f.skillByTarget[x.key] ?? 0) > 0;
          return ` "${x.label}" sorusunda karne ortalamadan iyi değil; bu olayda veri az (${x.cases} vaka).${fixed ? ` Az verili satıcıyı ortalamaya daha güçlü çekince (${f.strength} gözlem) ${signed(f.skillByTarget[x.key]!)} oluyor.` : ""}`;
        })}
      </p>
      <div className="eyebrow" style={{ marginTop: 14 }}>
        Duyarlılık · elle seçilen sayılar değişirse
      </div>
      <ul className="mt-tips">
        <li>
          Alıcının gerçek öncelikleri bizim anladığımızdan ±%50 farklıysa ({v.perturb.trials} deneme): ilk öneri isabeti ortalama {pct(t.hit1Avg)}, en kötü {pct(t.hit1Min)}. Klasik arama{" "}
          {pct(t.baselineHit1Avg)}. {t.beatsBaseline}/{v.perturb.trials} denemede eşleştirme daha iyi.
        </li>
        <li>
          Motorun ağırlıkları ±%50 farklı seçilseydi ilk önerilen satıcı ortalama {pct(r.top1AgreementAvg)} aynı kalırdı (en kötü {pct(r.top1AgreementMin)}).
        </li>
        <li>
          Az verili satıcıyı ortalamaya çekme gücü {v.prior.map((p) => p.strength).join(" / ")} gözlem: isabet {range(v.prior.map((p) => p.hit1))}, sıralama kalitesi {range(v.prior.map((p) => p.ndcg3))}.
        </li>
      </ul>
      <p className="subtle" style={{ marginTop: 8 }}>
        {v.note}
      </p>
    </div>
  );
}

function Match() {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [res, setRes] = useState<MatchResponse | null>(null);

  const run = async (q: string) => {
    setText(q);
    setBusy(true);
    setError(null);
    try {
      setRes(await api<MatchResponse>("/karne/eslestir", { body: { text: q } }));
    } catch (e) {
      setError(errMsg(e));
    } finally {
      setBusy(false);
    }
  };
  // Ana sayfadan gelen istek: ?q= varsa eşleştirme kendiliğinden başlar
  const asked = useSearchParams().get("q")?.trim() ?? "";
  useEffect(() => {
    if (asked.length >= 3) void run(asked.slice(0, 500));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [asked]);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (text.trim().length >= 3) void run(text.trim());
  };
  const important = new Set((res?.intent.topWeights ?? []).map((w) => w.metric));

  return (
    <div className="mt-page stack">
      <AiModeNav current="eslestir" />
      <section className={`copper agent-head${res || busy ? " slim" : ""}`}>
        <div className="eyebrow">Mobilya hırdavatı · Akıllı satıcı eşleştirme</div>
        <h1>
          Nasıl bir satıcı <span className="serif">istiyorsun?</span>
        </h1>
        {!res && !busy && (
          <p className="agent-lead">
            Kendi dilinle yaz. Sistem geçmiş pazarlıklardan her satıcının gerçekte nasıl çalıştığını çıkarır: sözünde duruyor mu, iade çıkıyor mu, pazarlığa açık mı. İsteğine en uygun
            satıcıları nedeniyle sıralar.
          </p>
        )}
        <form className="composer composer-hero" onSubmit={submit}>
          <span className="composer-ico" aria-hidden>
            <Icon name="spark" size={22} />
          </span>
          <input type="text" value={text} onChange={(e) => setText(e.target.value)} placeholder="Örn. 10 bin adet A kalite mobilya tekeri, başım ağrımasın" maxLength={500} aria-label="Ne lazım" autoFocus />
          <button className="btn btn-accent btn-lg" disabled={busy || text.trim().length < 3}>
            {busy ? "Eşleştiriliyor…" : <>Satıcı bul <Icon name="arrow" size={17} /></>}
          </button>
        </form>
      </section>

      {!res && !busy && (
        <div className="agent-examples">
          <div className="agent-examples-head">
            <span className="eyebrow">Örnek istekler</span>
            <span className="subtle">Birine bas, eşleştirme hemen başlasın</span>
          </div>
          <div className="agent-ex-grid">
            {EXAMPLES.map((x) => (
              <button key={x.text} type="button" className="agent-ex" onClick={() => run(x.text)} disabled={busy}>
                <span className="agent-ex-ico">
                  <Icon name={x.icon} size={17} />
                </span>
                <span>
                  <span className="agent-ex-tag">{x.tag}</span>
                  <span className="agent-ex-text">{x.text}</span>
                </span>
                <Icon name="arrow" size={15} />
              </button>
            ))}
          </div>
        </div>
      )}
      <ErrorBox error={error} />

      {res && (
        <div className="mt-layout">
          <section>
            <div className="mt-intent">
              <span className="subtle">Anladığım:</span>
              {res.intent.familyLabel ? <span className="badge badge-brand">{res.intent.familyLabel}</span> : <span className="badge">Ürün ailesi belirsiz</span>}
              {res.intent.quantity && <span className="badge num">{res.intent.quantity.toLocaleString("tr-TR")} adet</span>}
              {res.intent.priorityLabels.map((p) => (
                <span key={p} className="badge badge-info">
                  {p}
                </span>
              ))}
              <span className="subtle">→ öne çıkan: {res.intent.topWeights.map((w) => w.title).join(", ")}</span>
            </div>
            {res.results.length === 0 ? (
              <div className="empty">Bu istek için satıcı bulunamadı. Ürünü daha açık yazmayı deneyin (teker, menteşe, ray, kulp, sünger…).</div>
            ) : (
              res.results.map((r, i) => <SellerCard key={r.offer.sellerOrgId} r={r} rank={i + 1} important={important} quantity={res.intent.quantity} />)
            )}
            <p className="subtle mt-disclosure">{res.disclosure}</p>
          </section>

          <aside className="mt-side">
            {res.tips.length > 0 && (
              <div className="card card-flat">
                <div className="eyebrow">Veriden ipuçları</div>
                <ul className="mt-tips">
                  {res.tips.map((t) => (
                    <li key={t}>{t}</li>
                  ))}
                </ul>
              </div>
            )}
            <div className="card card-flat">
              <div className="eyebrow">Klasik arama aynı isteğe ne derdi?</div>
              <ol className="mt-baseline">
                {res.baseline.map((b) => (
                  <li key={b.rank}>
                    {b.sellerName} <span className="subtle">(eşleştirmede {b.routerRank || "—"}.)</span>
                  </li>
                ))}
              </ol>
              <p className="subtle">Anahtar kelime araması ürün metnine bakar; satıcının pazarlıkta ve teslimde nasıl davrandığını bilmez.</p>
            </div>
            <ValidationPanel />
            <RiskValidationPanel />
            <EvaluationPanel />
            <p className="subtle">
              Veri: {res.data.conversations.toLocaleString("tr-TR")} geçmiş sohbet, {res.data.sellers} satıcı
              {res.data.synthetic ? ` (${res.data.synthetic.toLocaleString("tr-TR")} sohbet demo için simüle edildi)` : ""}.
            </p>
          </aside>
        </div>
      )}
    </div>
  );
}

export default function MatchPage() {
  return (
    <RequireBuyer>
      <Suspense>
        <Match />
      </Suspense>
    </RequireBuyer>
  );
}
