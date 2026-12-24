"use client";

import { formatTL, packNoun } from "@tedarikhub/shared";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useRef, useState } from "react";
import { Icon, SECTOR_ICON, type IconName } from "@/components/icons";
import { openOnboarding } from "@/components/onboarding";
import { BuyerTierBadge, TierBadge } from "@/components/membership";
import { Tape, type Tier } from "@/components/tape";
import { ErrorBox, packLabel, Thumb } from "@/components/ui";
import { api, errMsg } from "@/lib/api";
import { useAuth, useCart } from "@/lib/store";

interface ListItem {
  id: string;
  title: string;
  packType: string;
  piecesPerPack: number;
  assortment: Record<string, number> | null;
  moqPacks: number;
  images: string[];
  vatIncluded: boolean;
  minUnitPrice: number;
  unit: string;
  packName: string | null;
  sampleAvailable?: boolean;
  dropshipAvailable?: boolean;
  category: { name: string; sector: string };
  seller: { id: string; legalName: string; city: string; sellerKind: string | null; manufacturerBadge: boolean; membershipTier?: string };
}
interface ListResult {
  items: ListItem[];
  total: number;
  matchMode?: "all" | "any" | null;
  corrections?: Record<string, string>;
  concepts?: string[];
}
interface Suggest {
  products: { id: string; title: string; image: string | null; category: string }[];
  categories: { slug: string; name: string; sector: string }[];
  corrections?: Record<string, string>;
}

const HOT = ["ahşap sandalye", "ofis koltuğu", "yaylı yatak", "menteşe", "sunta vidası", "kapı kilidi", "akülü matkap", "silikon"];

/* ───────────────────────── Arama bloğu (1688 tarzı sekmeli) ───────────────────────── */

type Mode = "urun" | "uretici";
const MODES: { k: Mode; label: string; placeholder: string }[] = [
  { k: "urun", label: "Ürün bul", placeholder: "Ürün, kategori, şehir veya satıcı ara" },
  { k: "uretici", label: "Üretici bul", placeholder: "Doğrulanmış üreticilerde ara" },
];

function SearchBlock({ compact }: { compact: boolean }) {
  const router = useRouter();
  const params = useSearchParams();
  const [mode, setMode] = useState<Mode>(params.get("manufacturerOnly") === "1" ? "uretici" : "urun");
  const [text, setText] = useState(params.get("q") ?? "");
  const [sug, setSug] = useState<Suggest | null>(null);
  const [open, setOpen] = useState(false);
  useEffect(() => setText(params.get("q") ?? ""), [params]);
  // Yazarken öneri (150 ms gecikmeli)
  useEffect(() => {
    if (text.trim().length < 2) return setSug(null);
    const t = setTimeout(() => {
      api<Suggest>(`/search/suggest?q=${encodeURIComponent(text)}`).then(setSug).catch(() => setSug(null));
    }, 150);
    return () => clearTimeout(t);
  }, [text, mode]);

  const go = (t: string) => {
    const v = t.trim();
    setOpen(false);
    const sp = new URLSearchParams();
    if (v) sp.set("q", v);
    if (mode === "uretici") sp.set("manufacturerOnly", "1");
    router.push(sp.size ? `/?${sp}` : "/");
  };

  const m = MODES.find((x) => x.k === mode)!;
  return (
    <section className={`home-search${compact ? " compact" : ""}`}>
      <div className="search-tabs" role="tablist">
        {MODES.map((x) => (
          <button key={x.k} role="tab" aria-selected={mode === x.k} className={mode === x.k ? "active" : ""} onClick={() => setMode(x.k)}>
            {x.label}
          </button>
        ))}
      </div>
      <div className="search-row">
        <form
          className="big-search"
          role="search"
          onSubmit={(e) => {
            e.preventDefault();
            go(text);
          }}
        >
          <Icon name="search" size={20} style={{ color: "var(--ink-3)", flexShrink: 0 }} />
          <input
            value={text}
            onChange={(e) => {
              setText(e.target.value);
              setOpen(true);
            }}
            onFocus={() => setOpen(true)}
            onBlur={() => setTimeout(() => setOpen(false), 150)}
            onKeyDown={(e) => e.key === "Escape" && setOpen(false)}
            placeholder={m.placeholder}
            aria-label={m.label}
            autoComplete="off"
          />
          {open && sug && (sug.products.length > 0 || sug.categories.length > 0) && (
            <div className="suggest" role="listbox">
              {sug.corrections && Object.keys(sug.corrections).length > 0 && (
                <div className="suggest-note">
                  Bunu mu demek istediniz: <strong>{Object.values(sug.corrections).join(" ")}</strong>
                </div>
              )}
              {sug.categories.map((c) => (
                <Link key={c.slug} href={`/?sector=${encodeURIComponent(c.sector)}&category=${c.slug}`} className="suggest-row" onClick={() => setOpen(false)}>
                  <span className="suggest-ico">
                    <Icon name={SECTOR_ICON[c.sector] ?? "box"} size={16} />
                  </span>
                  <span>
                    <strong>{c.name}</strong> <small>kategorisi · {c.sector}</small>
                  </span>
                </Link>
              ))}
              {sug.products.map((p) => (
                <Link key={p.id} href={`/urun/${p.id}`} className="suggest-row" onClick={() => setOpen(false)}>
                  {p.image ? <img src={p.image} alt="" /> : <span className="suggest-ico"><Icon name="box" size={16} /></span>}
                  <span>
                    {p.title} <small>{p.category}</small>
                  </span>
                </Link>
              ))}
              <button type="submit" className="suggest-all">
                “{text.trim()}” için tüm sonuçları gör
              </button>
            </div>
          )}
          <button className="btn btn-primary" type="submit">
            Ara
          </button>
        </form>
        <Link href="/ajan" className="ai-cta" title="İhtiyacını yaz; AI ürünleri, satıcıları ve sepeti hazırlasın">
          <Icon name="spark" size={20} />
          <span>AI Asistan</span>
        </Link>
      </div>
      {!compact && (
        <div className="hot-words">
          <span>Sık arananlar</span>
          {HOT.map((h) => (
            <button key={h} onClick={() => router.push(`/?q=${encodeURIComponent(h)}`)}>
              {h}
            </button>
          ))}
        </div>
      )}
    </section>
  );
}

/* ───────────────────────── Açılış: çek, ucuzlasın ───────────────────────── */

interface HeroProduct {
  id: string;
  title: string;
  unit: string;
  packType: string;
  packName: string | null;
  piecesPerPack: number;
  vatIncluded: boolean;
  images: string[];
  tiers: Tier[];
  seller: { legalName: string; city: string };
}
const HERO_QUERIES = ["berjer", "döner tablalı mobilya tekeri", "ahşap kafe sandalyesi", "kurbağacık anahtar"];

function Hero() {
  const [items, setItems] = useState<HeroProduct[]>([]);
  const [sel, setSel] = useState(0);
  const [packs, setPacks] = useState(0);
  const touched = useRef(false);

  useEffect(() => {
    let live = true;
    Promise.all(
      HERO_QUERIES.map((q) =>
        api<ListResult>(`/products?pageSize=1&q=${encodeURIComponent(q)}`)
          .then((r) => (r.items[0] ? api<HeroProduct>(`/products/${r.items[0].id}`) : null))
          .catch(() => null),
      ),
    ).then((list) => live && setItems(list.filter((p): p is HeroProduct => !!p && p.images.length > 0 && p.tiers.length > 1)));
    return () => {
      live = false;
    };
  }, []);

  const p = items[sel];
  const tiers = p ? [...p.tiers].sort((a, b) => a.minPacks - b.minPacks) : [];
  // Ürün gelince metre bir kez ikinci kademeye kadar çekilir
  useEffect(() => {
    if (!tiers.length) return;
    if (touched.current) return setPacks(tiers[1]!.minPacks);
    setPacks(tiers[0]!.minPacks);
    const t = setTimeout(() => !touched.current && setPacks(tiers[1]!.minPacks), 700);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [p?.id]);

  const pack = p ? packNoun(p) : "koli";
  const now = tiers.length ? [...tiers].reverse().find((t) => packs >= t.minPacks) ?? tiers[0]! : null;
  const off = now && tiers[0] ? Math.round((1 - now.unitPrice / tiers[0].unitPrice) * 100) : 0;

  return (
    <section className="hero-shelf bleed">
      <div className="hero-in">
        <div className="hero-copy">
          <h1>Çok al, ucuza götür.</h1>
          <p>Mobilya ve hırdavatı doğrulanmış üretici ve toptancıdan koliyle al. Miktar arttıkça birim fiyat düşer.</p>
          <SearchBlock compact={false} />
        </div>
        <div className="hero-photo">
          {p ? <img key={p.id} src={p.images[0]} alt={p.title} /> : <span className="skeleton" />}
          <div className="hero-picks" role="group" aria-label="Metredeki ürün">
            {items.map((x, i) => (
              <button
                key={x.id}
                type="button"
                className={i === sel ? "on" : ""}
                aria-pressed={i === sel}
                aria-label={x.title}
                onClick={() => {
                  touched.current = true;
                  setSel(i);
                }}
              >
                <img src={x.images[0]} alt="" />
              </button>
            ))}
          </div>
        </div>
      </div>
      <div className="hero-tape">
        <div className="hero-read">
          {p && now ? (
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
          ) : (
            <span className="skeleton hero-read-wait" />
          )}
        </div>
        {p && (
          <Tape
            key={p.id}
            tiers={tiers}
            value={packs}
            pack={pack}
            label={`${p.title}: ${pack} sayısı`}
            onChange={(n) => {
              touched.current = true;
              setPacks(n);
            }}
          />
        )}
      </div>
    </section>
  );
}

/* ───────────────────────── Ana sayfa blokları ───────────────────────── */

type Cat = { slug: string; name: string; sector: string; productCount?: number };

function CategoryWall({ sectors, cats }: { sectors: { sector: string; count: number }[]; cats: Cat[] }) {
  const [photos, setPhotos] = useState<Record<string, string>>({});
  const names = sectors.map((s) => `${s.sector}:${Math.ceil(s.count / 60)}`).join("|");
  // Her kategoriye kendi ürünlerinden bir fotoğraf
  useEffect(() => {
    if (!names) return;
    const pages = names.split("|").flatMap((n) => {
      const [sector, count] = n.split(":");
      return Array.from({ length: Number(count) }, (_, i) => `/products?pageSize=60&page=${i + 1}&sector=${encodeURIComponent(sector!)}`);
    });
    Promise.all(pages.map((u) => api<ListResult>(u).catch(() => ({ items: [] as ListItem[], total: 0 })))).then((lists) => {
      const map: Record<string, string> = {};
      for (const i of lists.flatMap((l) => l.items)) if (i.images[0] && !Object.values(map).includes(i.images[0])) map[i.category.name] ??= i.images[0];
      setPhotos(map);
    });
  }, [names]);
  return (
    <section className="wall">
      {sectors.map((s) => (
        <div key={s.sector} className="wall-row">
          <div className="wall-head">
            <h2>
              <Link href={`/?sector=${encodeURIComponent(s.sector)}#katalog`}>{s.sector}</Link>
            </h2>
            <span className="num">{s.count} ürün</span>
          </div>
          <ul className="wall-list">
            {cats
              .filter((c) => c.sector === s.sector && (c.productCount ?? 0) > 0)
              .map((c) => (
                <li key={c.slug}>
                  <Link href={`/?sector=${encodeURIComponent(s.sector)}&category=${c.slug}#katalog`}>
                    <span className="wall-photo">{photos[c.name] && <img src={photos[c.name]} alt="" loading="lazy" />}</span>
                    <span className="wall-name">{c.name}</span>
                    <span className="wall-n num">{c.productCount}</span>
                  </Link>
                </li>
              ))}
          </ul>
        </div>
      ))}
    </section>
  );
}

const GROUPS: { title: string; note: string; href: string; query: string }[] = [
  { title: "Nalbur rafı", note: "Hırdavat", href: `/?sector=${encodeURIComponent("Hırdavat")}`, query: `sector=${encodeURIComponent("Hırdavat")}` },
  { title: "Tek adetten başla", note: "Koli şartı yok", href: "/?dropship=1", query: "dropship=1" },
  { title: "Numune iste, sonra al", note: "Önce tek parça dene", href: "/?sample=1", query: "sample=1" },
  { title: "Fabrikadan direkt", note: "Üreticinin kendisi", href: "/?manufacturerOnly=1", query: "manufacturerOnly=true" },
];

function WeekShelf() {
  const [groups, setGroups] = useState<ListItem[][] | null>(null);
  useEffect(() => {
    // Her kutu farklı ürün ve mümkünse farklı kategori göstersin; seçim güne göre döner
    const day = Math.floor(Date.now() / 86_400_000);
    Promise.all(GROUPS.map((g) => api<ListResult>(`/products?pageSize=60&${g.query}`).then((r) => r.items.filter((i) => i.images[0]))))
      .then((lists) => {
        const used = new Set<string>();
        const usedCats = new Set<string>();
        setGroups(
          lists.map((list, gi) => {
            const rot = list.length ? (day * 7 + gi * 13) % list.length : 0;
            const ordered = [...list.slice(rot), ...list.slice(0, rot)].filter((i) => !used.has(i.id));
            const pick: ListItem[] = [];
            for (const i of ordered) if (pick.length < 2 && !usedCats.has(i.category.name)) pick.push(i), usedCats.add(i.category.name);
            for (const i of ordered) if (pick.length < 2 && !pick.includes(i)) pick.push(i);
            pick.forEach((i) => used.add(i.id));
            return pick;
          }),
        );
      })
      .catch(() => setGroups([]));
  }, []);
  return (
    <section>
      <div className="sec-head">
        <h2>Bu hafta öne çıkanlar</h2>
        <Link href="#katalog">Tüm katalog</Link>
      </div>
      <div className="week">
        {GROUPS.map((g, gi) => (
          <div key={g.title} className="week-bay">
            <Link href={g.href} className="week-head">
              <strong>{g.title}</strong>
              <span>{g.note}</span>
            </Link>
            <div className="week-items">
              {(groups ? (groups[gi] ?? []) : [null, null]).map((p, i) =>
                p ? (
                  <Link key={p.id} href={`/urun/${p.id}`} title={p.title}>
                    <span className="shelf-photo">
                      <img src={p.images[0]} alt={p.title} loading="lazy" />
                    </span>
                    <span className="shelf-rail" aria-hidden />
                    <span className="price-plate num">
                      {formatTL(p.minUnitPrice)}
                      <small>/{p.unit}</small>
                    </span>
                  </Link>
                ) : (
                  <span key={i} className="skeleton" />
                ),
              )}
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}

function UserStrip() {
  const { me } = useAuth();
  const { lines } = useCart();
  const [mounted, setMounted] = useState(false);
  const [stats, setStats] = useState<{ products: number; verifiedSellers: number } | null>(null);
  useEffect(() => {
    setMounted(true);
    api<{ products: number; verifiedSellers: number }>("/catalog/stats").then(setStats).catch(() => setStats(null));
  }, []);
  if (!mounted) return <div className="ustrip" />;

  if (!me)
    return (
      <div className="ustrip">
        <p>
          <strong>{stats ? `${stats.verifiedSellers} doğrulanmış satıcı, ${stats.products} ürün.` : "Doğrulanmış üretici ve toptancılar."}</strong> Sipariş vermek için ücretsiz hesap aç.
        </p>
        <div className="ustrip-links">
          <Link href="/giris" className="btn btn-primary btn-sm">Giriş yap</Link>
          <Link href="/kayit" className="btn btn-sm">Hesap aç</Link>
          <button className="btn btn-ghost btn-sm" onClick={() => openOnboarding()}>Nasıl çalışır?</button>
          <Link href="/uyelik" className="btn btn-ghost btn-sm">Satıcı paketleri</Link>
        </div>
      </div>
    );

  if (me.org.type === "SELLER")
    return (
      <div className="ustrip">
        <p>
          <strong>Burası alıcıların gördüğü vitrin.</strong> Siparişler, ürünler ve finans Firmam sayfasında.
        </p>
        <div className="ustrip-links">
          <Link href="/satici" className="btn btn-primary btn-sm">Firmam’a git</Link>
        </div>
      </div>
    );

  const first = (me.user?.fullName ?? me.org.legalName).split(" ")[0];
  const quick: { href: string; icon: IconName; label: string; n?: number }[] = [
    { href: "/hesabim/teklifler", icon: "quote", label: "Taleplerim" },
    { href: "/hesabim/siparisler", icon: "box", label: "Siparişlerim" },
    { href: "/hesabim/favoriler", icon: "heart", label: "Favoriler" },
    { href: "/sepet", icon: "cart", label: "Sepet", n: lines.length },
    { href: "/hesabim", icon: "store", label: "Firmam" },
  ];
  return (
    <div className="ustrip">
      <p>
        <strong>İyi günler, {first}.</strong> <BuyerTierBadge tier={me.org.membershipTier} />
      </p>
      <nav className="ustrip-links" aria-label="Kısayollar">
        {quick.map((x) => (
          <Link key={x.href} href={x.href} className="ustrip-link">
            <Icon name={x.icon} size={18} />
            {x.label}
            {!!x.n && <em className="cart-pill num">{x.n}</em>}
          </Link>
        ))}
      </nav>
    </div>
  );
}

/** Keşfet: hızlı filtreler (basınca kataloğu süzer; açık olan işaretli görünür) */
const QUICK_FILTERS: { k: "sample" | "dropship" | "manufacturerOnly"; icon: IconName; title: string; text: string }[] = [
  { k: "sample", icon: "sample", title: "Numune istenebilirler", text: "Önce tek parça dene" },
  { k: "dropship", icon: "box", title: "Tek adetler", text: "Koli şartı olmadan al" },
  { k: "manufacturerOnly", icon: "factory", title: "Doğrulanmış üreticiler", text: "Saha ekibiyle kontrol edildi" },
];

/** Teklif talebi: aradığını bulamayan alıcı için ana yol */
function RfqBand() {
  const { me } = useAuth();
  const href = me ? "/hesabim/teklifler" : "/giris";
  return (
    <section className="rfq-band">
      <h2>Aradığını bulamadın mı?</h2>
      <p>Miktarı ve hedef fiyatı yaz, satıcılar sana teklif versin. Fiyat ve süreye göre karşılaştırıp seç.</p>
      <Link href={href} className="btn btn-primary btn-lg">
        Teklif talebi aç
      </Link>
    </section>
  );
}

const EXAMPLES = [
  "Otel restoranı için 120 döşemeli ahşap sandalye, adet 1.900 TL altı",
  "Mağazam için 20 adet 160x200 yaylı yatak, Kayseri'den",
  "Atölyem için 10 kutu frenli menteşe ve 50 takım çekmece rayı",
  "Ofis kurulumu: 30 ergonomik ofis koltuğu, üretici olsun",
];

function AgentBoard() {
  const router = useRouter();
  const [text, setText] = useState("");
  const ask = (t: string) => router.push(t.trim() ? `/ajan?q=${encodeURIComponent(t.trim())}` : "/ajan");
  return (
    <section className="peg bleed">
      <div className="peg-in">
        <div className="peg-copy">
          <h2>İhtiyacını yaz, sepeti ajan hazırlasın.</h2>
          <p>Kataloğu tarar, kademe fiyatını ve en az siparişi hesaplar, bütçene uyan sepeti önerir. Son kararı sen verirsin.</p>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              ask(text);
            }}
          >
            <input value={text} onChange={(e) => setText(e.target.value)} placeholder="Ne lazım, kaç tane, bütçen ne?" aria-label="Ajana ihtiyacını yaz" />
            <button className="btn btn-accent" type="submit">
              Ajana sor
            </button>
          </form>
        </div>
        <ul className="slips" aria-label="Örnek istekler">
          {EXAMPLES.map((ex) => (
            <li key={ex}>
              <button type="button" onClick={() => ask(ex)}>
                {ex}
              </button>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

const PAY_STEPS: { icon: IconName; title: string; text: string }[] = [
  { icon: "card", title: "Öde", text: "Kartla ya da havaleyle. Tüm bedeller ödemeden önce açıkça görünür." },
  { icon: "lock", title: "Para bekler", text: "Tutar lisanslı ödeme kuruluşunda bloke durur, satıcıya geçmez." },
  { icon: "truck", title: "Mal gelir", text: "Satıcı kargolar. Teslim sonrası kontrol için 48–72 saatin olur." },
  { icon: "check", title: "Onayla", text: "“Teslim aldım” dersin, para satıcıya geçer. Sorun varsa itiraz edersin." },
];

function PaySteps() {
  return (
    <section id="odeme" className="paysteps">
      <h2>Paran, malı teslim alana kadar bekler.</h2>
      <ol>
        {PAY_STEPS.map((s) => (
          <li key={s.title}>
            <Icon name={s.icon} size={24} />
            <strong>{s.title}</strong>
            <span>{s.text}</span>
          </li>
        ))}
      </ol>
    </section>
  );
}

/** Raftaki ürün: fotoğraf rafta durur, altında fiyat etiketi */
function ShelfCard({ p }: { p: ListItem }) {
  return (
    <Link href={`/urun/${p.id}`} className="shelf-card">
      <span className="shelf-photo">
        <Thumb title={p.title} image={p.images[0]} kicker={p.category.sector} />
      </span>
      <span className="shelf-rail" aria-hidden />
      <span className="shelf-label">
        <span className="shelf-price">
          <strong className="num">{formatTL(p.minUnitPrice)}</strong>
          <small>
            /{p.unit} {p.vatIncluded ? "KDV dahil" : "+ KDV"}
          </small>
        </span>
        <span className="shelf-title">{p.title}</span>
        <span className="shelf-pack num">
          {packLabel(p)}, en az {p.moqPacks}
        </span>
        <span className="shelf-seller">
          <Icon name="shield" size={14} />
          <span>
            {p.seller.legalName}, {p.seller.city}
          </span>
        </span>
        <span className="shelf-tags">
          <TierBadge tier={p.seller.membershipTier} />
          {(p.seller.manufacturerBadge || p.seller.sellerKind === "MANUFACTURER") && <span className="badge">Üretici</span>}
          {p.sampleAvailable && <span className="badge">Numune</span>}
          {p.dropshipAvailable && <span className="badge">Tek adet</span>}
        </span>
      </span>
    </Link>
  );
}

/* ───────────────────────── Katalog ───────────────────────── */

const PAGE_SIZE = 24;

function Catalog() {
  const params = useSearchParams();
  const router = useRouter();
  const q = params.get("q") ?? "";
  const category = params.get("category") ?? "";
  const sector = params.get("sector") ?? "";
  const manufacturerOnly = params.get("manufacturerOnly") === "1";
  const sample = params.get("sample") === "1";
  const dropship = params.get("dropship") === "1";
  const page = Math.max(1, Number(params.get("p") ?? 1) || 1);
  const filtered = !!(q || category || sector || manufacturerOnly || sample || dropship);
  const [menu, setMenu] = useState<"cat" | null>(null);
  const { me } = useAuth();
  const [cats, setCats] = useState<{ slug: string; name: string; sector: string; productCount?: number }[]>([]);
  const [data, setData] = useState<ListResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api("/categories").then(setCats).catch(() => setCats([]));
  }, []);

  useEffect(() => {
    const sp = new URLSearchParams();
    if (q) sp.set("q", q);
    if (category) sp.set("category", category);
    if (sector) sp.set("sector", sector);
    if (manufacturerOnly) sp.set("manufacturerOnly", "true");
    if (sample) sp.set("sample", "true");
    if (dropship) sp.set("dropship", "true");
    sp.set("pageSize", String(PAGE_SIZE));
    sp.set("page", String(page));
    setData(null);
    api<ListResult>(`/products?${sp}`)
      .then((d) => {
        setData(d);
        setError(null);
      })
      .catch((e) => setError(errMsg(e)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q, category, sector, manufacturerOnly, sample, dropship, page]);

  const sectorStats = [...new Set(cats.map((c) => c.sector))]
    .map((sc) => ({ sector: sc, count: cats.filter((c) => c.sector === sc).reduce((a, c) => a + (c.productCount ?? 0), 0), cats: cats.filter((c) => c.sector === sc).length }))
    .filter((x) => x.count > 0)
    .sort((a, b) => b.count - a.count);
  const sectors = sectorStats.map((x) => x.sector);
  const nav = (patch: Record<string, string | null>) => {
    const sp = new URLSearchParams(params.toString());
    for (const [k, v] of Object.entries(patch)) (v ? sp.set(k, v) : sp.delete(k));
    if (!("p" in patch)) sp.delete("p");
    setMenu(null);
    router.push(sp.size ? `/?${sp}#katalog` : "/#katalog");
  };
  const pages = data ? Math.max(1, Math.ceil(data.total / PAGE_SIZE)) : 1;
  const catName = cats.find((c) => c.slug === category)?.name;
  const activeFilters = [
    q && { k: "q", label: `“${q}”` },
    sector && { k: "sector", label: catName ? `${sector} › ${catName}` : sector },
  ].filter(Boolean) as { k: string; label: string }[];

  return (
    <div className={filtered ? "stack-lg" : "home"}>
      {filtered ? (
        <SearchBlock compact />
      ) : (
        <>
          <Hero />
          <UserStrip />
          <CategoryWall sectors={sectorStats} cats={cats} />
          <WeekShelf />
          <AgentBoard />
          <PaySteps />
          {me?.org.type !== "SELLER" && <RfqBand />}
        </>
      )}

      <div id="katalog">
        <div className="row-between" style={{ margin: "4px 0 14px", alignItems: "baseline" }}>
          <h2 style={{ margin: 0 }}>
            {!filtered ? "Katalog" : q ? `“${q}” için sonuçlar` : (catName ?? (sector || "Sonuçlar"))}
          </h2>
          <span className="subtle num">{data ? `${data.total} ürün` : "Yükleniyor"}</span>
        </div>
        <div className="cat-toolbar">
          <div className="dd">
            <button type="button" className={`dd-btn primary${menu === "cat" ? " open" : ""}`} onClick={() => setMenu(menu === "cat" ? null : "cat")} aria-expanded={menu === "cat"}>
              <Icon name="grid" size={17} />
              <span>{catName ?? (sector || "Kategori seç")}</span>
              <Icon name="chevron" size={15} />
            </button>
            {menu === "cat" && (
              <div className="dd-panel dd-cats" role="menu">
                <button type="button" className={`dd-all${!sector ? " on" : ""}`} onClick={() => nav({ sector: null, category: null })}>
                  Tüm kategoriler <span className="num">{sectorStats.reduce((a, x) => a + x.count, 0)}</span>
                </button>
                <div className="dd-cols">
                  {sectors.map((sc) => (
                    <div key={sc} className="dd-col">
                      <button type="button" className={`dd-sector${sector === sc && !category ? " on" : ""}`} onClick={() => nav({ sector: sc, category: null })}>
                        <Icon name={SECTOR_ICON[sc] ?? "box"} size={16} /> {sc}
                      </button>
                      {cats
                        .filter((c) => c.sector === sc)
                        .map((c) => (
                          <button key={c.slug} type="button" className={`dd-item${category === c.slug ? " on" : ""}`} onClick={() => nav({ sector: sc, category: c.slug })}>
                            <span>{c.name}</span>
                            {c.productCount ? <em className="num">{c.productCount}</em> : null}
                          </button>
                        ))}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
          <div className="qf-set" role="group" aria-label="Hızlı filtreler">
            {QUICK_FILTERS.map((f) => {
              const on = params.get(f.k) === "1";
              return (
                <button key={f.k} type="button" className={`qf${on ? " on" : ""}`} onClick={() => nav({ [f.k]: on ? null : "1" })} aria-pressed={on} title={f.text}>
                  <Icon name={on ? "check" : f.icon} size={17} />
                  {f.title}
                </button>
              );
            })}
          </div>
          <div className="row" style={{ gap: 6, flexWrap: "wrap" }}>
            {activeFilters.map((f) => (
              <button key={f.k} className="chip active" onClick={() => nav(f.k === "sector" ? { sector: null, category: null } : { [f.k]: null })} aria-label={`${f.label} filtresini kaldır`}>
                {f.label} ×
              </button>
            ))}
          </div>
          {!activeFilters.length && <span className="subtle cat-note">Fiyatlar birim başı (adet, kg, litre), en yüksek kademeden itibaren</span>}
        </div>
        {menu && <div className="dd-shade" onClick={() => setMenu(null)} />}
      </div>

      <ErrorBox error={error} />
      {data?.corrections && Object.keys(data.corrections).length > 0 && data.items.length > 0 && (
        <div className="alert alert-info">
          <strong>{Object.values(data.corrections).join(", ")}</strong> için sonuçlar gösteriliyor
          <span className="subtle"> (aranan: {Object.keys(data.corrections).join(", ")})</span>
        </div>
      )}
      {data?.matchMode === "any" && data.items.length > 0 && (
        <div className="alert alert-info">
          Tüm kelimeleri birlikte içeren ürün bulunamadı; kelimelerden <strong>en az birini</strong> içerenler gösteriliyor.
        </div>
      )}
      {data && data.items.length === 0 && (
        <div className="card empty stack" style={{ alignItems: "center" }}>
          <h3 style={{ margin: 0 }}>“{q || "Bu filtre"}” için ürün bulunamadı</h3>
          <p className="muted" style={{ maxWidth: 460 }}>
            Farklı bir kelime dene, ya da ihtiyacını ajana yaz veya satıcılardan teklif iste: aradığın ürün katalogda olmasa bile satıcılar teklif verebilir.
          </p>
          <div className="row" style={{ gap: 8 }}>
            <Link className="btn btn-primary" href={`/ajan?q=${encodeURIComponent(q || "")}`}>
              Ajana sor
            </Link>
            <Link className="btn" href="/hesabim/teklifler">
              Teklif talebi aç
            </Link>
            <button className="btn btn-ghost" onClick={() => router.push("/")}>
              Filtreleri temizle
            </button>
          </div>
        </div>
      )}

      <div className="shelf-grid">
        {!data && !error && Array.from({ length: 8 }, (_, i) => <span key={i} className="skeleton shelf-wait" />)}
        {data?.items.map((p) => <ShelfCard key={p.id} p={p} />)}
      </div>
      {data && pages > 1 && (
        <nav className="pager" aria-label="Sayfalar">
          <button className="btn" disabled={page <= 1} onClick={() => nav({ p: page > 2 ? String(page - 1) : null })}>
            ‹ Önceki
          </button>
          <div className="pager-nums">
            {Array.from({ length: pages }, (_, i) => i + 1)
              .filter((n) => n === 1 || n === pages || Math.abs(n - page) <= 1)
              .map((n, i, arr) => (
                <span key={n} className="row" style={{ gap: 6 }}>
                  {i > 0 && n - arr[i - 1]! > 1 && <span className="subtle">…</span>}
                  <button className={`pager-n${n === page ? " on" : ""}`} onClick={() => nav({ p: n > 1 ? String(n) : null })} aria-current={n === page ? "page" : undefined}>
                    {n}
                  </button>
                </span>
              ))}
          </div>
          <span className="subtle num pager-info">
            {(page - 1) * PAGE_SIZE + 1}–{Math.min(page * PAGE_SIZE, data.total)} / {data.total} ürün
          </span>
          <button className="btn" disabled={page >= pages} onClick={() => nav({ p: String(page + 1) })}>
            Sonraki ›
          </button>
        </nav>
      )}
    </div>
  );
}

export default function Home() {
  return (
    <Suspense fallback={<div className="empty">Yükleniyor…</div>}>
      <Catalog />
    </Suspense>
  );
}
