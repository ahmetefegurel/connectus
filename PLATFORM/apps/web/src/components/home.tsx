"use client";

import { formatTL, packNoun } from "@tedarikhub/shared";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Icon, type IconName } from "@/components/icons";
import { PointCloud } from "@/components/point-cloud";
import { SearchBlock } from "@/components/search-block";
import { Tape, type Tier } from "@/components/tape";
import { api } from "@/lib/api";
import type { ModelName } from "@/lib/models";
import { useAuth } from "@/lib/store";

export type Side = "alici" | "satici";

/* ───────────── Açılış ───────────── */

/** Bugün açık olan iki sektör ve sıradakiler. Sıradakiler yalnızca niyet; ekranda da "sırada" diye yazar. */
const STAGE: { model: ModelName; name: string; sector: string; next?: boolean }[] = [
  { model: "koltuk", name: "Berjer", sector: "Mobilya" },
  { model: "civata", name: "Cıvata, somun", sector: "Hırdavat" },
  { model: "matkap", name: "Akülü matkap", sector: "El aletleri" },
  { model: "robot", name: "Robot kol", sector: "Makine", next: true },
  { model: "dikis", name: "Dikiş makinesi", sector: "Tekstil", next: true },
];
const STAGE_MODELS = STAGE.map((s) => s.model);

export function Hero({ side, setSide }: { side: Side; setSide: (s: Side) => void }) {
  const router = useRouter();
  const [at, setAt] = useState(0);
  const [auto, setAuto] = useState(true);
  const [q, setQ] = useState("");

  // Kendiliğinden sıradaki modele geçer; kullanıcı bir model seçince durur
  useEffect(() => {
    if (!auto || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const t = setInterval(() => !document.hidden && setAt((i) => (i + 1) % STAGE.length), 6500);
    return () => clearInterval(t);
  }, [auto]);

  const now = STAGE[at]!;
  return (
    <section className="stage bleed night">
      <div className="stage-in">
        <div className="stage-copy">
          <div className="side-switch" role="radiogroup" aria-label="Hangi taraftasın?">
            <span className={`side-thumb ${side}`} aria-hidden />
            {(["alici", "satici"] as const).map((s) => (
              <button key={s} type="button" role="radio" aria-checked={side === s} className={side === s ? "on" : ""} onClick={() => setSide(s)}>
                {s === "alici" ? "Alıcıyım" : "Satıcıyım"}
              </button>
            ))}
          </div>
          <h1 key={side}>{side === "alici" ? "Doğru satıcıyı bul." : "Doğru alıcıyı bul."}</h1>
          {side === "alici" ? (
            <>
              <p>
                Al Götür, toptan alım yapan işletmeyi doğrulanmış üretici ve toptancıyla eşleştirir. Ne lazım olduğunu yaz; AI sana uyan satıcıları nedenleriyle sıralasın.
              </p>
              <SearchBlock hero />
            </>
          ) : (
            <>
              <p>
                Al Götür, üretici ve toptancıyı gerçekten alım yapacak işletmeyle eşleştirir. AI, açık taleplerden kapasitene, belgene ve terminine uyanları önüne getirir.
              </p>
              <form
                className="home-search ask"
                role="search"
                onSubmit={(e) => {
                  e.preventDefault();
                  router.push(q.trim() ? `/satici/teklifler?q=${encodeURIComponent(q.trim())}` : "/satici/teklifler");
                }}
              >
                <div className="big-search">
                  <Icon name="search" size={20} style={{ color: "var(--ink-3)", flexShrink: 0 }} />
                  <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Ne üretiyorsun? Sandalye, menteşe, sünger" aria-label="Alıcı taleplerinde ara" />
                  <button className="btn btn-accent" type="submit">
                    Talepleri gör
                  </button>
                </div>
                <div className="stage-links">
                  <Link href="/satici/urun-ekle" className="btn">
                    <Icon name="upload" size={17} /> Kataloğunu aktar
                  </Link>
                  <Link href="/uyelik" className="btn">
                    Satıcı paketleri
                  </Link>
                </div>
              </form>
            </>
          )}
        </div>
        <div className="stage-model">
          <PointCloud models={STAGE_MODELS} active={at} count={15000} turn={-0.5} label={`Noktalardan oluşan 3B model: ${now.name}`} className="stage-canvas" />
          <div className="stage-picks" role="group" aria-label="Model seç">
            {STAGE.map((s, i) => (
              <button
                key={s.model}
                type="button"
                className={i === at ? "on" : ""}
                aria-pressed={i === at}
                title={s.name}
                onClick={() => {
                  setAuto(false);
                  setAt(i);
                }}
              >
                {s.sector}
                {s.next && <small>sırada</small>}
              </button>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}

/* ───────────── Sayfalara geçiş ───────────── */

interface Tile {
  href: string;
  icon: IconName;
  title: string;
  text: string;
  count?: string;
}

export function Dock({ side, products }: { side: Side; products: number }) {
  const { me } = useAuth();
  const [n, setN] = useState<{ rfq?: number; chat?: number }>({});
  const type = me?.org.type;
  useEffect(() => {
    if (!type || type === "PLATFORM") return setN({});
    api<unknown[]>("/conversations").then((x) => setN((v) => ({ ...v, chat: x.length }))).catch(() => null);
    if (type === "BUYER") api<unknown[]>("/rfqs/mine").then((x) => setN((v) => ({ ...v, rfq: x.length }))).catch(() => null);
  }, [type]);
  const chat = n.chat ? `${n.chat} sohbet` : undefined;
  const ai: Tile =
    side === "alici"
      ? { href: "/ajan", icon: "spark", title: "AI Asistan", text: "Satıcı bulur, sepet hazırlar, teklifleri karşılaştırır, pazarlık mesajını yazar." }
      : { href: "/satici/ai", icon: "spark", title: "AI Asistan", text: "Sana uyan talepleri bulur, teklif fiyatı önerir, güven skorunu nasıl artıracağını söyler." };
  const tiles: Tile[] =
    side === "alici"
      ? [
          { href: "/hesabim/teklifler", icon: "quote", title: "Taleplerim", text: "İhtiyacını ilan et, satıcılar teklif versin.", count: n.rfq ? `${n.rfq} talep` : undefined },
          { href: "/mesajlar", icon: "chat", title: "Mesajlar", text: "Satıcıyla yazış, sipariş riskini sohbette gör.", count: chat },
          { href: "/hesabim", icon: "store", title: "Firmam", text: "Siparişler, ödemeler, vadeler ve faturalar." },
          { href: "/?katalog=1", icon: "grid", title: "Katalog", text: "Ürünlere kendin göz at, kademe fiyatını gör.", count: products ? `${products} ürün` : undefined },
        ]
      : [
          { href: "/satici/teklifler", icon: "quote", title: "Alıcı talepleri", text: "Açık talepleri uyum puanıyla gör, teklif ver." },
          { href: "/mesajlar", icon: "chat", title: "Mesajlar", text: "Alıcıyla yazış, AI cevap önersin.", count: chat },
          { href: "/satici", icon: "store", title: "Firmam", text: "Siparişler, hakediş, kârlılık ve mağazan." },
          { href: "/satici/urun-ekle", icon: "upload", title: "Ürün ekle", text: "Fotoğraf, PDF, Excel ya da web sitenden aktar." },
        ];
  return (
    <nav className="dock" aria-label="Bölümler">
      <Link href={ai.href} className="dock-tile dock-ai">
        <Icon name={ai.icon} size={34} />
        <span>
          <strong>{ai.title}</strong>
          <span>{ai.text}</span>
        </span>
        <Icon name="arrow" size={24} className="dock-go" />
      </Link>
      {tiles.map((t) => (
        <Link key={t.href} href={t.href} className="dock-tile">
          <span className="dock-top">
            <Icon name={t.icon} size={24} />
            {t.count && <em className="num">{t.count}</em>}
          </span>
          <strong>{t.title}</strong>
          <span>{t.text}</span>
        </Link>
      ))}
    </nav>
  );
}

/* ───────────── Eşleştirme nasıl çalışır ───────────── */

/**
 * Eşleştirme motorunun (/karne/eslestir) demo verisindeki gerçek çıktısı, 24 Ara 2026.
 * Giriş yapmamış ziyaretçi motoru çağıramadığı için burada sabit durur; ekranda "örnek sonuç" yazar.
 */
const MATCHES: { say: string; got: string[]; looks: string; sellers: { name: string; city: string; score: number; why: string; risk?: string }[] }[] = [
  {
    say: "10.000 tane A kalite mobilya tekeri istiyorum, başım ağrımasın",
    got: ["Mobilya tekeri", "10.000 adet", "A kalite", "Sorunsuz teslim önemli"],
    looks: "Sorunsuz teslim, güven, termine uyum",
    sellers: [
      { name: "İnegöl Mobilya Hırdavat", city: "Bursa", score: 86, why: "Büyük siparişleri sorunsuz teslim etmiş" },
      { name: "Kayseri Teker ve Ayak", city: "Kayseri", score: 86, why: "İadesiz teslim %99, platform ortalaması %94" },
      { name: "Masko Mobilya Aksesuar", city: "İstanbul", score: 83, why: "Stok yetmeyince 27 kez çözüm üretmiş" },
    ],
  },
  {
    say: "Mutfak dolabı için 2.000 frenli menteşe, acil lazım",
    got: ["Menteşe", "2.000 adet", "Acil"],
    looks: "Termine uyum, yanıt hızı",
    sellers: [
      { name: "Masko Mobilya Aksesuar", city: "İstanbul", score: 80, why: "Genelde 22 dakika içinde dönüyor" },
      { name: "İnegöl Mobilya Hırdavat", city: "Bursa", score: 80, why: "Söz verdiği günde teslim %88, platform %83" },
      { name: "Modoko Aksesuar Market", city: "İstanbul", score: 77, why: "24 dakikada dönüyor, termine uyumu %88" },
    ],
  },
  {
    say: "Ucuz kulp arıyorum, 5 bin adet, bütçe sıkı",
    got: ["Kulp", "5.000 adet", "Uygun fiyat"],
    looks: "Fiyat avantajı, pazarlığa açıklık",
    sellers: [
      { name: "Antep Zamak Kulp", city: "Gaziantep", score: 73, why: "Fiyatı ortalamanın altında, karşı teklife açık", risk: "Gecikmeli teslim %40. Termini siparişe yazdır." },
      { name: "İkitelli Ekonomik Hırdavat", city: "İstanbul", score: 73, why: "En ucuz, büyük siparişleri teslim etmiş", risk: "Alıcıyı platform dışı ödemeye yönlendirmiş." },
      { name: "Kaya Mobilya Aksesuar", city: "İstanbul", score: 67, why: "Fiyatı uygun", risk: "Geçmişi az, puanı kesin değil." },
    ],
  },
];

const PAIR: ModelName[] = ["ayri", "bir"];

export function MatchDemo() {
  const [i, setI] = useState(0);
  const [joined, setJoined] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    const io = new IntersectionObserver(([e]) => e?.isIntersecting && setSeen(true), { threshold: 0.35 });
    if (box.current) io.observe(box.current);
    return () => io.disconnect();
  }, []);
  // Her istekte parçalar ayrılır, sonra birbirine geçer; sonuçlar birleşince belirir
  useEffect(() => {
    if (!seen) return;
    setJoined(false);
    const t = setTimeout(() => setJoined(true), 650);
    return () => clearTimeout(t);
  }, [i, seen]);
  const m = MATCHES[i]!;
  return (
    <section className="match" ref={box}>
      <div className="match-head">
        <h2>İstediğini anlar, satıcıları nedenleriyle sıralar.</h2>
        <p>Normal arama ürün adına bakar. Eşleştirme, satıcının eski siparişlerde nasıl davrandığına da bakar: sözünde durmuş mu, iade çıkmış mı, pazarlık yapmış mı.</p>
      </div>
      <div className="match-grid">
        <div className="match-say">
          <h3>Sen yazarsın</h3>
          <div role="group" aria-label="Örnek istek seç">
            {MATCHES.map((x, k) => (
              <button key={x.say} type="button" className={k === i ? "on" : ""} aria-pressed={k === i} onClick={() => setI(k)}>
                {x.say}
              </button>
            ))}
          </div>
        </div>
        <div className="match-mid night">
          <PointCloud models={PAIR} active={joined ? 1 : 0} count={9000} turn={-0.42} scale={0.78} label="Alıcı ve satıcı parçalarının birbirine geçişi" className="match-canvas" />
          <div className="match-got">
            <h3>AI anlar</h3>
            <p>
              {m.got.map((g) => (
                <span key={g}>{g}</span>
              ))}
            </p>
            <small>Baktığı şey: {m.looks}</small>
          </div>
        </div>
        <div className="match-out" data-on={joined || undefined}>
          <h3>Satıcılar sıralanır</h3>
          <ol key={i}>
            {m.sellers.map((s) => (
              <li key={s.name}>
                <b className="num">{s.score}</b>
                <span>
                  <strong>
                    {s.name}, {s.city}
                  </strong>
                  <span>{s.why}</span>
                  {s.risk && <span className="match-risk">{s.risk}</span>}
                </span>
              </li>
            ))}
          </ol>
        </div>
      </div>
      <div className="match-foot">
        <Link href={`/eslestir?q=${encodeURIComponent(m.say)}`} className="btn btn-primary btn-lg">
          Bu istekle eşleştir
        </Link>
        <span>Örnek sonuç, demo verisiyle hesaplandı. Kendi isteğini yazınca canlı çalışır.</span>
      </div>
    </section>
  );
}

/* ───────────── AI Asistan ───────────── */

const AI_JOBS: Record<Side, { href: string; icon: IconName; title: string; text: string }[]> = {
  alici: [
    { href: "/eslestir", icon: "spark", title: "Satıcı eşleştirir", text: "İşine ve önceliğine uyan satıcıları puanı ve nedeniyle sıralar." },
    { href: "/ajan", icon: "cart", title: "Sepet hazırlar", text: "Bütçeni yaz; kademe fiyatı hesaplanmış, sipariş edilebilir sepet gelsin." },
    { href: "/ajan?mod=karsilastir", icon: "table", title: "Teklifleri karşılaştırır", text: "Gelen teklifleri yan yana koyar, hangisini neden önerdiğini söyler." },
    { href: "/ajan?mod=denetim", icon: "shield", title: "Tedarikçiyi denetler", text: "Belgelerini ve geçmişini inceler, bulduğu riskleri yazar." },
    { href: "/ajan?mod=pazarlik", icon: "chat", title: "Pazarlık mesajı yazar", text: "Karşı teklifi ve gerekçesini hazırlar. Göndermek sana kalır." },
  ],
  satici: [
    { href: "/satici/ai", icon: "search", title: "Fırsat bulur", text: "Şartlarına uyduğun açık talepleri ve neden uyduğunu gösterir." },
    { href: "/satici/ai", icon: "wallet", title: "Teklif önerir", text: "Fiyat aralığı, termin ve teklif notunu hazırlar." },
    { href: "/satici/urun-ekle", icon: "upload", title: "Kataloğunu aktarır", text: "PDF, Excel ya da web sitendeki ürünleri mağazana taşır." },
    { href: "/satici/profil-ai", icon: "shield", title: "Güven skorunu yükseltir", text: "Hangi belge eksik, hangisi puan kazandırır söyler." },
    { href: "/mesajlar", icon: "chat", title: "Cevap önerir", text: "Alıcı mesajına uygun cevabı yazar, sen düzenleyip gönderirsin." },
  ],
};

export function AiDesk({ side }: { side: Side }) {
  return (
    <section className="desk bleed">
      <div className="desk-in">
        <div className="desk-copy">
          <h2>AI Asistan beş işi senin yerine yapar.</h2>
          <p>Fiyatı ve puanı model uydurmaz, hesaplar koddan gelir. AI anlar, arar, yazar; kararı sen verirsin.</p>
          <Link href={side === "alici" ? "/ajan" : "/satici/ai"} className="btn btn-primary btn-lg">
            AI Asistan’ı aç
          </Link>
        </div>
        <ul>
          {AI_JOBS[side].map((j) => (
            <li key={j.title}>
              <Link href={j.href}>
                <Icon name={j.icon} size={26} />
                <span>
                  <strong>{j.title}</strong>
                  <span>{j.text}</span>
                </span>
                <Icon name="arrow" size={22} className="desk-go" />
              </Link>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

/* ───────────── Ne değişir ───────────── */

const GAINS: Record<Side, { before: string; after: string; href: string; go: string }[]> = {
  alici: [
    { before: "Satıcıyı tanıdığa sorarsın.", after: "Teslim ve iade geçmişine göre sıralanmış satıcı görürsün.", href: "/eslestir", go: "Eşleştir" },
    { before: "Fiyat için tek tek ararsın.", after: "Kademe fiyatı açık yazar, miktarı seçince toplam çıkar.", href: "/?katalog=1", go: "Kataloğa bak" },
    { before: "Parayı önden gönderip beklersin.", after: "Para, malı teslim alana kadar ödeme kuruluşunda bekler.", href: "#odeme", go: "Nasıl işler" },
    { before: "Nakit sıkışınca alımı ertelersin.", after: "Uygun siparişi vadeli alır, limitini ve nedenini görürsün.", href: "/hesabim/vadeler", go: "Vadeli alım" },
    { before: "Sorunu mal gelince fark edersin.", after: "Gecikme ve iade riskini sipariş vermeden görürsün.", href: "/mesajlar", go: "Mesajlar" },
  ],
  satici: [
    { before: "Müşteriyi kapı kapı ararsın.", after: "Sana uyan alıcı talepleri uyum puanıyla önüne gelir.", href: "/satici/teklifler", go: "Taleplere bak" },
    { before: "Ürünleri tek tek elle girersin.", after: "PDF, Excel ya da web siten yeter; katalog aktarılır.", href: "/satici/urun-ekle", go: "Katalog aktar" },
    { before: "Tahsilatın peşinden koşarsın.", after: "Alıcı baştan öder, teslim onayıyla hakedişin geçer.", href: "#odeme", go: "Nasıl işler" },
    { before: "Kârını ay sonunda anlarsın.", after: "Net kârın ve vergi tahminin her an hazırdır.", href: "/satici/finans/karlilik", go: "Kârlılık" },
    { before: "İyi iş yaptığını anlatman gerekir.", after: "Teslim geçmişin ve belgelerin güven puanına dönüşür.", href: "/satici/profil-ai", go: "Güven puanı" },
  ],
};

export function Gains({ side, setSide }: { side: Side; setSide: (s: Side) => void }) {
  return (
    <section className="gains">
      <div className="gains-head">
        <h2>{side === "alici" ? "Alım yaparken ne değişir?" : "Satış yaparken ne değişir?"}</h2>
        <button type="button" className="btn" onClick={() => setSide(side === "alici" ? "satici" : "alici")}>
          <Icon name="swap" size={17} /> {side === "alici" ? "Satıcı gözünden bak" : "Alıcı gözünden bak"}
        </button>
      </div>
      <table>
        <thead>
          <tr>
            <th>Bugün</th>
            <th>Al Götür’de</th>
            <th>
              <span className="sr-only">İlgili sayfa</span>
            </th>
          </tr>
        </thead>
        <tbody key={side}>
          {GAINS[side].map((g) => (
            <tr key={g.after}>
              <td>{g.before}</td>
              <td>{g.after}</td>
              <td>
                <Link href={g.href} className="btn btn-sm">
                  {g.go}
                </Link>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

/* ───────────── Kademe fiyatı: şerit metre ───────────── */

interface TapeProduct {
  id: string;
  title: string;
  unit: string;
  packType: string;
  packName: string | null;
  piecesPerPack: number;
  vatIncluded: boolean;
  images: string[];
  tiers: Tier[];
}
const TAPE_QUERIES = ["berjer", "döner tablalı mobilya tekeri", "ahşap kafe sandalyesi", "kurbağacık anahtar"];

export function PriceTape() {
  const [items, setItems] = useState<TapeProduct[]>([]);
  const [sel, setSel] = useState(0);
  const [packs, setPacks] = useState(0);
  useEffect(() => {
    let live = true;
    Promise.all(
      TAPE_QUERIES.map((q) =>
        api<{ items: { id: string }[] }>(`/products?pageSize=1&q=${encodeURIComponent(q)}`)
          .then((r) => (r.items[0] ? api<TapeProduct>(`/products/${r.items[0].id}`) : null))
          .catch(() => null),
      ),
    ).then((list) => live && setItems(list.filter((p): p is TapeProduct => !!p && p.images.length > 0 && p.tiers.length > 1)));
    return () => {
      live = false;
    };
  }, []);
  const p = items[sel];
  const tiers = p ? [...p.tiers].sort((a, b) => a.minPacks - b.minPacks) : [];
  useEffect(() => {
    if (tiers.length) setPacks(tiers[1]!.minPacks);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [p?.id]);
  const pack = p ? packNoun(p) : "koli";
  const now = tiers.length ? ([...tiers].reverse().find((t) => packs >= t.minPacks) ?? tiers[0]!) : null;
  const off = now && tiers[0] ? Math.round((1 - now.unitPrice / tiers[0].unitPrice) * 100) : 0;
  if (items.length === 0) return null;
  return (
    <section className="price-tape">
      <div className="price-tape-head">
        <h2>Çok al, ucuza götür.</h2>
        <p>Her ürünün kademe fiyatı açık. Metreyi çek, koli arttıkça birim fiyatın nasıl düştüğünü gör.</p>
      </div>
      <div className="hero-tape">
        <div className="hero-read">
          {p && now && (
            <>
              <div className="hero-read-price">
                <strong className="num">{formatTL(now.unitPrice)}</strong>
                <span>
                  {p.unit} fiyatı {p.vatIncluded ? "KDV dahil" : "+ KDV"}
                </span>
              </div>
              <div className="hero-read-what">
                <Link href={`/urun/${p.id}`}>{p.title}</Link>
                <span className="num">
                  {packs} {pack} alırsan{off > 0 ? `, ilk kademeye göre %${off} ucuz` : ""}
                </span>
              </div>
            </>
          )}
        </div>
        <div>
          {p && <Tape key={p.id} tiers={tiers} value={packs} pack={pack} label={`${p.title}: ${pack} sayısı`} onChange={setPacks} />}
          <div className="hero-picks" role="group" aria-label="Metredeki ürün">
            {items.map((x, i) => (
              <button key={x.id} type="button" className={i === sel ? "on" : ""} aria-pressed={i === sel} aria-label={x.title} onClick={() => setSel(i)}>
                <img src={x.images[0]} alt="" />
              </button>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
