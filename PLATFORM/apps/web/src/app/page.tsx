"use client";

import { formatTL } from "@tedarikhub/shared";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useRef, useState } from "react";
import { Icon, SECTOR_ICON, type IconName } from "@/components/icons";
import { openOnboarding } from "@/components/onboarding";
import { downscaleImage, ErrorBox, packLabel, SellerBadges, Thumb } from "@/components/ui";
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

type Mode = "urun" | "uretici" | "ajan";
const MODES: { k: Mode; label: string; placeholder: string }[] = [
  { k: "urun", label: "Ürün bul", placeholder: "Ürün, kategori, şehir veya satıcı: “sandalye İnegöl”, “sunta vidası”" },
  { k: "uretici", label: "Üretici bul", placeholder: "Doğrulanmış üreticilerde ara: “koltuk”, “yatak”, “menteşe”" },
  { k: "ajan", label: "AI ile sor", placeholder: "İhtiyacını yaz: “Kafem için 40 istiflenebilir sandalye, adet 800 TL altı”" },
];

function SearchBlock({ compact }: { compact: boolean }) {
  const router = useRouter();
  const params = useSearchParams();
  const [mode, setMode] = useState<Mode>(params.get("manufacturerOnly") === "1" ? "uretici" : "urun");
  const [text, setText] = useState(params.get("q") ?? "");
  const [busy, setBusy] = useState(false);
  const [sug, setSug] = useState<Suggest | null>(null);
  const [open, setOpen] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  useEffect(() => setText(params.get("q") ?? ""), [params]);
  // Yazarken öneri (150 ms gecikmeli)
  useEffect(() => {
    if (mode === "ajan" || text.trim().length < 2) return setSug(null);
    const t = setTimeout(() => {
      api<Suggest>(`/search/suggest?q=${encodeURIComponent(text)}`).then(setSug).catch(() => setSug(null));
    }, 150);
    return () => clearTimeout(t);
  }, [text, mode]);

  const go = (t: string) => {
    const v = t.trim();
    setOpen(false);
    if (mode === "ajan") return v && router.push(`/ajan?q=${encodeURIComponent(v)}`);
    const sp = new URLSearchParams();
    if (v) sp.set("q", v);
    if (mode === "uretici") sp.set("manufacturerOnly", "1");
    router.push(sp.size ? `/?${sp}` : "/");
  };

  const photo = async (f: File) => {
    setBusy(true);
    try {
      sessionStorage.setItem("th_agent_photo", await downscaleImage(f, 1280, 0.82));
      router.push(`/ajan?foto=1&q=${encodeURIComponent("Bu fotoğraftaki ürünü ya da benzerini toptan bulmak istiyorum")}`);
    } finally {
      setBusy(false);
    }
  };

  const m = MODES.find((x) => x.k === mode)!;
  return (
    <section className={`home-search${compact ? " compact" : ""}`}>
      <div className="search-tabs" role="tablist">
        {MODES.map((x) => (
          <button key={x.k} role="tab" aria-selected={mode === x.k} className={mode === x.k ? "active" : ""} onClick={() => setMode(x.k)}>
            {x.k === "ajan" && <Icon name="spark" size={15} />}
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
            {mode === "ajan" ? "Sepeti hazırla" : "Ara"}
          </button>
        </form>
        <button className="photo-search" onClick={() => file.current?.click()} disabled={busy} title="Fotoğrafı yükle, ajan benzer ürünleri bulsun">
          <Icon name="camera" size={20} />
          <span>{busy ? "Hazırlanıyor…" : "Fotoğrafla ara"}</span>
        </button>
        <input ref={file} type="file" accept="image/*" hidden onChange={(e) => e.target.files?.[0] && photo(e.target.files[0])} />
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

function CategoryPanel({ sectors }: { sectors: { sector: string; count: number; cats: number }[] }) {
  const total = sectors.reduce((a, x) => a + x.count, 0);
  return (
    <div className="panel cat-panel">
      <h3>
        Tüm kategoriler <span className="subtle num">{total ? `${total} ürün` : ""}</span>
      </h3>
      <ul>
        {sectors.map(({ sector: sc, count: n, cats }) => (
          <li key={sc}>
            <Link href={`/?sector=${encodeURIComponent(sc)}#katalog`} title={`${cats} kategori`}>
              <Icon name={SECTOR_ICON[sc] ?? "box"} size={18} />
              <span>{sc}</span>
              {n ? <em className="num">{n}</em> : null}
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}

const GROUPS: { title: string; tag: string; href: string; query: string }[] = [
  { title: "Nalbur rafı", tag: "Hırdavat", href: `/?sector=${encodeURIComponent("Hırdavat")}`, query: `sector=${encodeURIComponent("Hırdavat")}` },
  { title: "Tek adetten başla", tag: "Dropshipping", href: "/?dropship=1", query: "dropship=1" },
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
          Toptan alım, <span className="serif">güvenceli</span>.
        </h3>
        <ul className="benefits">
          <li><Icon name="factory" size={16} /> {stats ? `${stats.verifiedSellers} doğrulanmış üretici ve toptancı` : "Doğrulanmış üretici ve toptancı"}</li>
          <li><Icon name="shield" size={16} /> Teslim alana kadar ödeme güvencede</li>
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
        <p className="muted">Bu sayfa alıcıların gördüğü vitrin. Siparişler, talepler ve finans Satıcı Merkezi’nde.</p>
        <Link href="/satici" className="btn btn-primary btn-block">
          Satıcı Merkezi’ne git
        </Link>
        <Link href="/satici/teklifler" className="btn btn-block" style={{ marginTop: 8 }}>
          Alıcı taleplerini gör
        </Link>
      </div>
    );

  const first = (me.user?.fullName ?? me.org.legalName).split(" ")[0];
  const quick: { href: string; icon: IconName; label: string; n?: number }[] = [
    { href: "/sepet", icon: "cart", label: "Sepet", n: lines.length },
    { href: "/hesabim/siparisler", icon: "box", label: "Siparişler" },
    { href: "/hesabim/favoriler", icon: "heart", label: "Favoriler" },
    { href: "/hesabim/teklifler", icon: "quote", label: "Teklif iste" },
  ];
  return (
    <div className="panel user-card">
      <span className="eyebrow">Alıcı hesabı</span>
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
      <Link href="/ajan" className="btn btn-primary btn-block" style={{ marginTop: 12 }}>
        <Icon name="spark" size={16} /> Ajana ihtiyacını yaz
      </Link>
      <Link href="/hesabim" className="btn btn-ghost btn-block btn-sm" style={{ marginTop: 4 }}>
        Hesabım →
      </Link>
    </div>
  );
}

const SERVICES: { icon: IconName; title: string; text: string; href: string }[] = [
  { icon: "sample", title: "Numune iste", text: "Önce tek parça dene", href: "/?sample=1" },
  { icon: "truck", title: "Tek adet / dropshipping", text: "Stok tutmadan sat", href: "/?dropship=1" },
  { icon: "factory", title: "Doğrulanmış üretici", text: "Saha ekibiyle kontrol", href: "/?manufacturerOnly=1" },
  { icon: "quote", title: "Teklif talebi", text: "Yaz, satıcılar yarışsın", href: "/hesabim/teklifler" },
  { icon: "shield", title: "Ödeme güvencesi", text: "Onaylayana kadar bloke", href: "#guvence" },
];

function ServiceStrip() {
  return (
    <div className="services">
      {SERVICES.map((s) => (
        <Link key={s.title} href={s.href} className="service">
          <span className="service-icon">
            <Icon name={s.icon} size={20} />
          </span>
          <span>
            <strong>{s.title}</strong>
            <small>{s.text}</small>
          </span>
        </Link>
      ))}
    </div>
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
    <section className="copper agent-banner" id="guvence">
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
        <div><strong className="num">%3</strong>platform ücreti, gizli kesinti yok</div>
        <div><strong className="num">48–72 sa</strong>teslim sonrası onay süresi</div>
        <div><strong className="num">12 taksit</strong>ticari kartla, vade farkı açık</div>
      </div>
    </section>
  );
}

/* ───────────────────────── Katalog ───────────────────────── */

function Catalog() {
  const params = useSearchParams();
  const router = useRouter();
  const q = params.get("q") ?? "";
  const category = params.get("category") ?? "";
  const sector = params.get("sector") ?? "";
  const manufacturerOnly = params.get("manufacturerOnly") === "1";
  const sample = params.get("sample") === "1";
  const dropship = params.get("dropship") === "1";
  const filtered = !!(q || category || sector || manufacturerOnly || sample || dropship);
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
    sp.set("pageSize", "60");
    setData(null);
    api<ListResult>(`/products?${sp}`)
      .then((d) => {
        setData(d);
        setError(null);
      })
      .catch((e) => setError(errMsg(e)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q, category, sector, manufacturerOnly, sample, dropship]);

  const sectorStats = [...new Set(cats.map((c) => c.sector))]
    .map((sc) => ({ sector: sc, count: cats.filter((c) => c.sector === sc).reduce((a, c) => a + (c.productCount ?? 0), 0), cats: cats.filter((c) => c.sector === sc).length }))
    .filter((x) => x.count > 0)
    .sort((a, b) => b.count - a.count);
  const sectors = sectorStats.map((x) => x.sector);
  const nav = (patch: Record<string, string | null>) => {
    const sp = new URLSearchParams(params.toString());
    for (const [k, v] of Object.entries(patch)) (v ? sp.set(k, v) : sp.delete(k));
    router.push(sp.size ? `/?${sp}` : "/");
  };
  const activeFilters = [
    q && { k: "q", label: `“${q}”` },
    manufacturerOnly && { k: "manufacturerOnly", label: "Sadece üreticiler" },
    sample && { k: "sample", label: "Numune alınabilir" },
    dropship && { k: "dropship", label: "Tek adet / dropshipping" },
  ].filter(Boolean) as { k: string; label: string }[];

  return (
    <div className="stack-lg">
      <SearchBlock compact={filtered} />

      {!filtered && (
        <>
          <div className="home-top">
            <CategoryPanel sectors={sectorStats} />
            <DealsPanel />
            <UserCard />
          </div>
          <ServiceStrip />
          <AgentBanner />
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
        <div className="chips sector-chips">
          <button className={`chip ${!sector ? "active" : ""}`} onClick={() => nav({ sector: null, category: null })}>
            Tüm sektörler
          </button>
          {sectors.map((sc) => (
            <button key={sc} className={`chip ${sector === sc ? "active" : ""}`} onClick={() => nav({ sector: sc, category: null })}>
              {sc}
            </button>
          ))}
        </div>
        {sector && (
          <div className="chips" style={{ marginTop: 10 }}>
            {cats
              .filter((c) => c.sector === sector)
              .map((c) => (
                <button
                  key={c.slug}
                  className={`chip ${category === c.slug ? "active" : ""}`}
                  style={{ fontSize: 12, padding: "5px 12px" }}
                  onClick={() => nav({ category: category === c.slug ? null : c.slug })}
                >
                  {c.name}
                </button>
              ))}
          </div>
        )}
        <div className="row-between" style={{ margin: "14px 0 6px", flexWrap: "wrap", gap: 10 }}>
          <div className="row" style={{ gap: 6, flexWrap: "wrap" }}>
            {activeFilters.map((f) => (
              <button key={f.k} className="chip active" onClick={() => nav({ [f.k]: null })} aria-label={`${f.label} filtresini kaldır`}>
                {f.label} ×
              </button>
            ))}
            {!activeFilters.length && <span className="subtle">Fiyatlar birim başı (adet, kg, litre), en yüksek kademeden itibaren</span>}
          </div>
          <div className="row" style={{ gap: 14 }}>
            <label className="toggle">
              <input type="checkbox" checked={sample} onChange={(e) => nav({ sample: e.target.checked ? "1" : null })} />
              Numune
            </label>
            <label className="toggle">
              <input type="checkbox" checked={dropship} onChange={(e) => nav({ dropship: e.target.checked ? "1" : null })} />
              Tek adet
            </label>
            <label className="toggle">
              <input type="checkbox" checked={manufacturerOnly} onChange={(e) => nav({ manufacturerOnly: e.target.checked ? "1" : null })} />
              Sadece üreticiler
            </label>
          </div>
        </div>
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
