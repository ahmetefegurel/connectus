"use client";

import { formatTL } from "@tedarikhub/shared";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useRef, useState } from "react";
import { Icon, SECTOR_ICON, type IconName } from "@/components/icons";
import { openOnboarding } from "@/components/onboarding";
import { ErrorBox, packLabel, SellerBadges, Thumb } from "@/components/ui";
import { BuyerTierBadge } from "@/components/membership";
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
  { k: "urun", label: "Ürün bul", placeholder: "Ürün, kategori, şehir veya satıcı: “sandalye İnegöl”, “sunta vidası”" },
  { k: "uretici", label: "Üretici bul", placeholder: "Doğrulanmış üreticilerde ara: “koltuk”, “yatak”, “menteşe”" },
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
                “{text.trim()}” için tüm sonuçları gör →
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
          <span className="eyebrow">Sık arananlar</span>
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

/* ───────────────────────── Ana sayfa blokları ───────────────────────── */

function CategoryPanel({ sectors, cats }: { sectors: { sector: string; count: number; cats: number }[]; cats: { slug: string; name: string; sector: string; productCount?: number }[] }) {
  const total = sectors.reduce((a, x) => a + x.count, 0);
  return (
    <div className="panel cat-panel">
      <h3>
        Tüm kategoriler <span className="subtle num">{total ? `${total} ürün` : ""}</span>
      </h3>
      <ul>
        {sectors.map(({ sector: sc, count: n, cats: k }) => (
          <li key={sc}>
            <Link href={`/?sector=${encodeURIComponent(sc)}#katalog`} title={`${k} kategori`} className="cat-sector">
              <Icon name={SECTOR_ICON[sc] ?? "box"} size={18} />
              <span>{sc}</span>
              {n ? <em className="num">{n}</em> : null}
            </Link>
            <ul className="cat-sub">
              {cats
                .filter((c) => c.sector === sc && (c.productCount ?? 0) > 0)
                .map((c) => (
                  <li key={c.slug}>
                    <Link href={`/?sector=${encodeURIComponent(sc)}&category=${c.slug}#katalog`}>
                      <span>{c.name}</span>
                      <em className="num">{c.productCount}</em>
                    </Link>
                  </li>
                ))}
            </ul>
          </li>
        ))}
      </ul>
    </div>
  );
}

const GROUPS: { title: string; tag: string; href: string; query: string }[] = [
  { title: "Nalbur rafı", tag: "Hırdavat", href: `/?sector=${encodeURIComponent("Hırdavat")}`, query: `sector=${encodeURIComponent("Hırdavat")}` },
  { title: "Tek adetten başla", tag: "Tek adet", href: "/?dropship=1", query: "dropship=1" },
  { title: "Numune iste, sonra al", tag: "Numune", href: "/?sample=1", query: "sample=1" },
  { title: "Fabrikadan direkt", tag: "Üretici", href: "/?manufacturerOnly=1", query: "manufacturerOnly=true" },
];

function DealsPanel() {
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
    <div className="panel deals">
      <div className="row-between">
        <h3 style={{ margin: 0 }}>
          Bu hafta <span className="serif" style={{ color: "var(--copper)" }}>öne çıkanlar</span>
        </h3>
        <Link href="#katalog" className="subtle">
          Tümü →
        </Link>
      </div>
      <div className="deal-grid">
        {GROUPS.map((g, gi) => (
          <div key={g.title} className="deal">
            <Link href={g.href} className="deal-head">
              <Icon name="bolt" size={14} style={{ color: "var(--copper)" }} />
              <strong>{g.title}</strong>
              <span className="badge badge-brand">{g.tag}</span>
            </Link>
            <div className="deal-items">
              {(groups?.[gi] ?? [null, null]).map((p, i) =>
                p ? (
                  <Link key={p.id} href={`/urun/${p.id}`} className="deal-item" title={p.title}>
                    <img src={p.images[0]} alt={p.title} loading="lazy" />
                    <span className="price-tag num">
                      {formatTL(p.minUnitPrice)}
                      <small>/{p.unit}</small>
                    </span>
                  </Link>
                ) : (
                  <span key={i} className="deal-item skeleton" />
                ),
              )}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function UserCard() {
  const { me } = useAuth();
  const { lines } = useCart();
  const [mounted, setMounted] = useState(false);
  const [stats, setStats] = useState<{ products: number; verifiedSellers: number } | null>(null);
  useEffect(() => {
    setMounted(true);
    api<{ products: number; verifiedSellers: number }>("/catalog/stats").then(setStats).catch(() => setStats(null));
  }, []);
  if (!mounted) return <div className="panel user-card" />;

  if (!me)
    return (
      <div className="panel user-card">
        <span className="eyebrow">Hoş geldiniz</span>
        <h3 style={{ margin: "6px 0 4px", fontSize: 20 }}>
          Toptan alım, <span className="serif">üreticiden</span>.
        </h3>
        <ul className="benefits">
          <li><Icon name="factory" size={16} /> {stats ? `${stats.verifiedSellers} doğrulanmış üretici ve toptancı` : "Doğrulanmış üretici ve toptancı"}</li>
          <li><Icon name="shield" size={16} /> Ödeme, teslim onayınızdan sonra satıcıya geçer</li>
          <li><Icon name="spark" size={16} /> AI ajan sepetini hazırlar</li>
        </ul>
        <Link href="/giris" className="btn btn-primary btn-block">
          Giriş yap
        </Link>
        <div className="row" style={{ gap: 8, marginTop: 8 }}>
          <Link href="/kayit" className="btn btn-sm" style={{ flex: 1, justifyContent: "center" }}>
            Hesap aç
          </Link>
          <button className="btn btn-sm btn-ghost" style={{ flex: 1 }} onClick={() => openOnboarding()}>
            Nasıl çalışır?
          </button>
        </div>
        <Link href="/uyelik" className="subtle" style={{ textAlign: "center", marginTop: 10, fontSize: 13 }}>
          Satıcı mısın? Paketleri gör →
        </Link>
      </div>
    );

  if (me.org.type === "SELLER")
    return (
      <div className="panel user-card">
        <span className="eyebrow">Satıcı görünümü</span>
        <h3 style={{ margin: "6px 0 10px", fontSize: 20 }}>{me.org.legalName}</h3>
        <p className="muted">Bu sayfa alıcıların gördüğü vitrin. Siparişler, ürünler ve finans Firmam’da; alıcı talepleri solda.</p>
        <Link href="/satici" className="btn btn-primary btn-block">
          Firmam’a git
        </Link>

      </div>
    );

  const first = (me.user?.fullName ?? me.org.legalName).split(" ")[0];
  const tier = me.org.membershipTier;
  const quick: { href: string; icon: IconName; label: string; n?: number }[] = [
    { href: "/hesabim/teklifler", icon: "quote", label: "Taleplerim" },
    { href: "/hesabim/siparisler", icon: "box", label: "Siparişlerim" },
    { href: "/hesabim/favoriler", icon: "heart", label: "Favoriler" },
    { href: "/sepet", icon: "cart", label: "Sepet", n: lines.length },
  ];
  return (
    <div className="panel user-card">
      <div className="row-between" style={{ gap: 6 }}>
        <span className="eyebrow">Alıcı hesabı</span>
        <BuyerTierBadge tier={tier} />
      </div>
      <h3 style={{ margin: "6px 0 12px", fontSize: 20 }}>
        İyi günler, <span className="serif">{first}</span>
      </h3>
      <div className="quick-grid">
        {quick.map((x) => (
          <Link key={x.href} href={x.href} className="quick">
            <Icon name={x.icon} size={20} />
            <span>{x.label}</span>
            {!!x.n && <em className="cart-pill num">{x.n}</em>}
          </Link>
        ))}
      </div>
      <Link href="/hesabim" className="btn btn-ghost btn-block btn-sm" style={{ marginTop: 10 }}>
        Firmam →
      </Link>
    </div>
  );
}

/** Keşfet: hızlı filtreler (basınca kataloğu süzer; açık olan işaretli görünür) */
const QUICK_FILTERS: { k: "sample" | "dropship" | "manufacturerOnly"; icon: IconName; title: string; text: string }[] = [
  { k: "sample", icon: "sample", title: "Numune istenebilirler", text: "Önce tek parça dene" },
  { k: "dropship", icon: "box", title: "Tek adetler", text: "Koli şartı olmadan al" },
  { k: "manufacturerOnly", icon: "factory", title: "Doğrulanmış üreticiler", text: "Saha ekibiyle kontrol edildi" },
];

function FilterStrip() {
  const params = useSearchParams();
  const router = useRouter();
  const toggle = (k: string) => {
    const sp = new URLSearchParams(params.toString());
    if (sp.get(k) === "1") sp.delete(k);
    else sp.set(k, "1");
    sp.delete("p");
    router.push(sp.size ? `/?${sp}#katalog` : "/");
  };
  return (
    <div className="quick-filters" role="group" aria-label="Hızlı filtreler">
      <div className="qf-label">
        <Icon name="sliders" size={18} />
        <span>
          <strong>Hızlı filtre</strong>
          <small>Bas, katalog süzülsün</small>
        </span>
      </div>
      {QUICK_FILTERS.map((f) => {
        const on = params.get(f.k) === "1";
        return (
          <button key={f.k} type="button" className={`qf${on ? " on" : ""}`} aria-pressed={on} onClick={() => toggle(f.k)}>
            <span className="qf-check" aria-hidden>{on ? <Icon name="check" size={14} /> : null}</span>
            <span className="service-icon"><Icon name={f.icon} size={20} /></span>
            <span>
              <strong>{f.title}</strong>
              <small>{f.text}</small>
            </span>
          </button>
        );
      })}
    </div>
  );
}

/** Teklif talebi: aradığını bulamayan alıcı için ana yol */
function RfqCta() {
  const { me } = useAuth();
  const href = me ? "/hesabim/teklifler" : "/giris";
  return (
    <Link href={href} className="copper rfq-cta">
      <span className="eyebrow">Teklif talebi</span>
      <strong>Aradığını bulamadın mı?</strong>
      <span>Miktarı ve hedef fiyatı yaz, satıcılar geri teklif versin.</span>
      <span className="rfq-cta-btn">
        Teklif talebi aç <Icon name="arrow" size={16} />
      </span>
    </Link>
  );
}

const EXAMPLES = [
  "Otel restoranı için 120 döşemeli ahşap sandalye, adet 1.900 TL altı",
  "Mağazam için 20 adet 160x200 yaylı yatak, Kayseri'den",
  "Atölyem için 10 kutu frenli menteşe ve 50 takım çekmece rayı",
  "Ofis kurulumu: 30 ergonomik ofis koltuğu, üretici olsun",
];

function AgentBanner() {
  const router = useRouter();
  return (
    <section className="copper agent-banner" id="odeme">
      <div>
        <div className="eyebrow">AI tedarik ajanı</div>
        <h2>
          İhtiyacını yaz, <span className="serif">sepetin</span> hazır gelsin.
        </h2>
        <p>Ajan kataloğu arar, kademe fiyatını ve minimumu fiyat motoruyla hesaplar, bütçene uyan sepeti önerir.</p>
        <div className="suggestions">
          {EXAMPLES.map((ex) => (
            <button key={ex} type="button" className="suggestion" onClick={() => router.push(`/ajan?q=${encodeURIComponent(ex)}`)}>
              {ex}
            </button>
          ))}
        </div>
      </div>
      <div className="hero-meta">
        <div><strong className="num">0 TL</strong>alıcıya hizmet bedeli, gizli kesinti yok</div>
        <div><strong className="num">48–72 sa</strong>teslim sonrası onay süresi</div>
        <div><strong className="num">12 taksit</strong>ticari kartla, vade farkı açık</div>
      </div>
    </section>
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
  const [menu, setMenu] = useState<"cat" | "filter" | null>(null);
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
    manufacturerOnly && { k: "manufacturerOnly", label: "Doğrulanmış üreticiler" },
    sample && { k: "sample", label: "Numune istenebilirler" },
    dropship && { k: "dropship", label: "Tek adetler" },
  ].filter(Boolean) as { k: string; label: string }[];

  return (
    <div className="stack-lg">
      <SearchBlock compact={filtered} />

      {!filtered && (
        <>
          <AgentBanner />
          <div className="home-top">
            <CategoryPanel sectors={sectorStats} cats={cats} />
            <DealsPanel />
            <div className="home-side">
              <UserCard />
              {me?.org.type !== "SELLER" && <RfqCta />}
            </div>
          </div>
          <FilterStrip />
        </>
      )}

      <div id="katalog">
        <div className="row-between" style={{ margin: "4px 0 14px", alignItems: "baseline" }}>
          <h2 style={{ margin: 0 }}>
            {filtered ? (
              <>
                Sonuçlar <span className="serif">{sector || (q ? `“${q}”` : "")}</span>
              </>
            ) : (
              <>
                Katalog <span className="serif">bu hafta</span>
              </>
            )}
          </h2>
          <span className="eyebrow num">{data ? `${data.total} ürün` : "Yükleniyor"}</span>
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
          <div className="dd">
            <button type="button" className={`dd-btn${menu === "filter" ? " open" : ""}`} onClick={() => setMenu(menu === "filter" ? null : "filter")} aria-expanded={menu === "filter"}>
              <Icon name="sliders" size={17} />
              <span>Filtre ekle</span>
              {[sample, dropship, manufacturerOnly].filter(Boolean).length > 0 && <span className="dd-count num">{[sample, dropship, manufacturerOnly].filter(Boolean).length}</span>}
              <Icon name="chevron" size={15} />
            </button>
            {menu === "filter" && (
              <div className="dd-panel dd-filters" role="menu">
                {QUICK_FILTERS.map((f) => {
                  const on = params.get(f.k) === "1";
                  return (
                    <button key={f.k} type="button" className={`dd-filter${on ? " on" : ""}`} onClick={() => nav({ [f.k]: on ? null : "1" })} aria-pressed={on}>
                      <span className="qf-check" aria-hidden>{on ? <Icon name="check" size={13} /> : null}</span>
                      <Icon name={f.icon} size={17} />
                      <span>
                        <strong>{f.title}</strong>
                        <small>{f.text}</small>
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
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

      <div className="product-grid">
        {data?.items.map((p) => (
          <Link key={p.id} href={`/urun/${p.id}`} className="product-card">
            <Thumb title={p.title} image={p.images[0]} kicker={p.category.sector} />
            <div>
              <div className="title">{p.title}</div>
              <div className="subtle" style={{ marginTop: 2 }}>
                {p.seller.legalName} · {p.seller.city}
              </div>
            </div>
            <div className="meta">
              <span>
                <span className="price num" style={{ fontSize: 19 }}>{formatTL(p.minUnitPrice)}</span>
                <span className="subtle"> /{p.unit} {p.vatIncluded ? "KDV dahil" : "+KDV"}</span>
              </span>
            </div>
            <div className="subtle mono" style={{ fontSize: 11.5 }}>
              {packLabel(p)} · min {p.moqPacks}
            </div>
            <div className="row" style={{ gap: 6, flexWrap: "wrap" }}>
              <SellerBadges seller={p.seller} />
              {p.sampleAvailable && <span className="badge">Numune</span>}
              {p.dropshipAvailable && <span className="badge">Tek adet</span>}
            </div>
          </Link>
        ))}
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
