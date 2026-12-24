"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Icon, SECTOR_ICON } from "@/components/icons";
import { api } from "@/lib/api";

interface Suggest {
  products: { id: string; title: string; image: string | null; category: string }[];
  categories: { slug: string; name: string; sector: string }[];
  corrections?: Record<string, string>;
}

type Mode = "eslestir" | "sepet" | "urun" | "uretici";
interface ModeDef {
  k: Mode;
  label: string;
  placeholder: string;
  go: string;
  ideas: string[];
}
const ASK: ModeDef[] = [
  {
    k: "eslestir",
    label: "Satıcı bul",
    placeholder: "10 bin mobilya tekeri lazım, başım ağrımasın",
    go: "Eşleştir",
    ideas: ["10000 tane A kalite mobilya tekeri istiyorum, başım ağrımasın", "Mutfak dolabı için 2000 frenli menteşe, acil lazım", "Ucuz kulp arıyorum 5 bin adet, bütçe sıkı"],
  },
  {
    k: "sepet",
    label: "Sepet hazırlat",
    placeholder: "Kafeme 30 metal sandalye ve 8 masa",
    go: "Hazırla",
    ideas: ["Otel restoranı için 120 döşemeli ahşap sandalye, adet 1.900 TL altı", "Atölyem için 10 kutu frenli menteşe ve 50 takım çekmece rayı", "Ofis kurulumu: 30 ergonomik ofis koltuğu, üretici olsun"],
  },
];
const FIND: ModeDef[] = [
  { k: "urun", label: "Ürün ara", placeholder: "Ürün, kategori, şehir veya satıcı ara", go: "Ara", ideas: ["ahşap sandalye", "ofis koltuğu", "yaylı yatak", "menteşe", "sunta vidası", "kapı kilidi", "akülü matkap"] },
  { k: "uretici", label: "Üretici ara", placeholder: "Doğrulanmış üreticilerde ara", go: "Ara", ideas: ["koltuk", "yatak", "menteşe", "çekmece rayı"] },
];

/**
 * Tek kutu, dört iş. İlk ikisi AI'ya gider (eşleştirme, sepet), son ikisi katalogda arar.
 * hero: ana sayfa (AI işleri önde). Değilse katalog sayfasının üstündeki arama.
 */
export function SearchBlock({ hero = false }: { hero?: boolean }) {
  const router = useRouter();
  const params = useSearchParams();
  const modes = hero ? [...ASK, ...FIND] : FIND;
  const [mode, setMode] = useState<Mode>(hero ? "eslestir" : params.get("manufacturerOnly") === "1" ? "uretici" : "urun");
  const [text, setText] = useState(params.get("q") ?? "");
  const [sug, setSug] = useState<Suggest | null>(null);
  const [open, setOpen] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const m = modes.find((x) => x.k === mode)!;
  const ai = m.k === "eslestir" || m.k === "sepet";
  useEffect(() => setText(params.get("q") ?? ""), [params]);
  // Katalog aramasında yazarken öneri (150 ms gecikmeli)
  useEffect(() => {
    if (ai || text.trim().length < 2) return setSug(null);
    const t = setTimeout(() => {
      api<Suggest>(`/search/suggest?q=${encodeURIComponent(text)}`).then(setSug).catch(() => setSug(null));
    }, 150);
    return () => clearTimeout(t);
  }, [text, mode, ai]);

  const go = (t: string) => {
    const v = t.trim();
    setOpen(false);
    if (ai) {
      const page = mode === "eslestir" ? "/eslestir" : "/ajan";
      return router.push(v ? `${page}?q=${encodeURIComponent(v)}` : page);
    }
    const sp = new URLSearchParams();
    if (v) sp.set("q", v);
    if (mode === "uretici") sp.set("manufacturerOnly", "1");
    router.push(sp.size ? `/?${sp}` : "/?katalog=1");
  };

  return (
    <section className={`home-search${hero ? " ask" : " compact"}`}>
      <div className="search-tabs" role="tablist" aria-label="Ne yapmak istiyorsun?">
        {modes.map((x) => (
          <button
            key={x.k}
            role="tab"
            aria-selected={mode === x.k}
            className={mode === x.k ? "active" : ""}
            onClick={() => {
              setMode(x.k);
              input.current?.focus({ preventScroll: true });
            }}
          >
            {(x.k === "eslestir" || x.k === "sepet") && <Icon name="spark" size={16} />}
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
          <Icon name={ai ? "spark" : "search"} size={20} style={{ color: "var(--ink-3)", flexShrink: 0 }} />
          <input
            ref={input}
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
            maxLength={500}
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
                    <strong>{c.name}</strong> <small>{c.sector} kategorisi</small>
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
          <button className={`btn ${hero ? "btn-accent" : "btn-primary"}`} type="submit">
            {m.go}
          </button>
        </form>
        {!hero && (
          <Link href="/ajan" className="ai-cta" title="İhtiyacını yaz; AI ürünleri, satıcıları ve sepeti hazırlasın">
            <Icon name="spark" size={20} />
            <span>AI Asistan</span>
          </Link>
        )}
      </div>
      {hero && (
        <div className={`hot-words${ai ? " ideas" : ""}`}>
          <span>{ai ? "Dene" : "Sık arananlar"}</span>
          {m.ideas.map((h) => (
            <button key={h} type="button" onClick={() => go(h)}>
              {h}
            </button>
          ))}
        </div>
      )}
    </section>
  );
}
