"use client";

import { formatTL } from "@tedarikhub/shared";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { PageHead, useLoad } from "@/components/dashboard";
import { Icon } from "@/components/icons";
import { downscaleImage, ErrorBox } from "@/components/ui";
import { api, errMsg } from "@/lib/api";

type Unit = "adet" | "kg" | "litre" | "metre" | "paket";
interface Draft {
  key: string;
  title: string;
  description?: string;
  price: number | null;
  vatIncluded: boolean;
  categoryId: string | null;
  categoryName: string | null;
  categoryConfidence: number;
  categoryAlternatives: { id: string; name: string }[];
  packType: "SERI" | "KOLI";
  piecesPerPack: number;
  assortment?: Record<string, number>;
  unit: Unit;
  packName: string;
  moqPacks: number;
  stockPacks: number;
  sku?: string;
  imageUrl?: string;
  images?: string[];
  sourceUrl?: string;
  siteCategory?: string;
  attributes: Record<string, string>;
  market: { min: number; max: number; n: number; scope?: "benzer" | "kategori" } | null;
  duplicateOf: { id: string; title: string } | null;
  warnings: string[];
}
interface ImportResult {
  source: string;
  method: string;
  total: number;
  mapping?: Record<string, string>;
  items: Draft[];
}
interface Row extends Draft {
  selected: boolean;
  priceText: string;
}
interface Category {
  id: string;
  name: string;
  sector: string;
}
interface PublishResult {
  created: number;
  active: number;
  draft: number;
  limitHit: boolean;
  plan: { name: string; maxActiveProducts: number | null };
}

type Source = "url" | "file" | "sheet";
const FIELD_LABEL: Record<string, string> = {
  title: "Ürün adı",
  sku: "Stok kodu",
  price: "Fiyat",
  stock: "Stok",
  description: "Açıklama",
  category: "Kategori",
  imageUrl: "Görsel",
  packText: "Paket",
  moq: "Min. sipariş",
};
/** Gözden geçirme tablosunda sayfa başına ürün */
const PAGE = 50;
const STEPS: Record<Source, string[]> = {
  url: ["Site okunuyor", "Site haritası ve ürün sayfaları taranıyor", "Kategoriler eşleştiriliyor"],
  file: ["Dosya okunuyor", "Ürünler, ölçüler ve fotoğraflar çıkarılıyor", "Kategoriler eşleştiriliyor"],
  sheet: ["Tablo okunuyor", "Sütunlar eşleştiriliyor", "Kategoriler eşleştiriliyor"],
};

const tl = (kurus: number | null) =>
  kurus == null
    ? ""
    : (kurus / 100).toLocaleString("tr-TR", {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      });
function parseTl(s: string): number | null {
  const t = s.replace(/\s|₺|TL/gi, "");
  if (!t) return null;
  const n = Number(t.includes(",") ? t.replace(/\./g, "").replace(",", ".") : t);
  return Number.isFinite(n) && n > 0 ? Math.round(n * 100) : null;
}

/** Katalogdan okunan ölçüler: "G 65 × D 50 × Y 50 cm · Panemera" */
function dimsText(a: Record<string, string>) {
  const n = (k: string) => a[k]?.replace(/\s*cm$/, "");
  const size = [n("Genişlik") && `G ${n("Genişlik")}`, n("Derinlik") && `D ${n("Derinlik")}`, n("Yükseklik") && `Y ${n("Yükseklik")}`].filter(Boolean).join(" × ");
  return [size && `${size} cm`, a.Koleksiyon, a.Takım].filter(Boolean).join(" · ");
}

/** Basit CSV ayrıştırıcı: tırnaklı alanlar, ; veya , ayırıcı (Türkçe Excel ; kullanır) */
function parseCsv(text: string): string[][] {
  const first = text.split(/\r?\n/, 1)[0] ?? "";
  const sep = (first.match(/;/g)?.length ?? 0) > (first.match(/,/g)?.length ?? 0) ? ";" : first.includes("\t") ? "\t" : ",";
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!;
    if (q) {
      if (c === '"' && text[i + 1] === '"') ((cell += '"'), i++);
      else if (c === '"') q = false;
      else cell += c;
    } else if (c === '"') q = true;
    else if (c === sep) (row.push(cell), (cell = ""));
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      (row.push(cell), rows.push(row), (row = []), (cell = ""));
    } else cell += c;
  }
  if (cell || row.length) (row.push(cell), rows.push(row));
  return rows.filter((r) => r.some((c) => c.trim()));
}

const readDataUrl = (f: File) =>
  new Promise<string>((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(String(r.result));
    r.onerror = () => rej(new Error("Dosya okunamadı"));
    r.readAsDataURL(f);
  });

export default function CatalogImportPage() {
  const [source, setSource] = useState<Source>("url");
  const [url, setUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const [step, setStep] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<ImportResult | null>(null);
  const [rows, setRows] = useState<Row[]>([]);
  const [group, setGroup] = useState<string | null>(null);
  const [pageNo, setPageNo] = useState(0);
  const [autoTiers, setAutoTiers] = useState(true);
  const [publishing, setPublishing] = useState(false);
  const [done, setDone] = useState<PublishResult | null>(null);
  const [live, setLive] = useState<{ phase?: string; total?: number; visited?: number; found?: number; seconds: number } | null>(null);
  const { data: cats } = useLoad<Category[]>("/categories");
  const { data: membership, reload: reloadMembership } = useLoad<{
    usage: { activeProducts: number; maxActiveProducts: number | null };
  }>("/membership/me");
  const { data: ai } = useLoad<{
    enabled: boolean;
    mock?: boolean;
    provider?: string;
    model?: string;
    visionModel?: string;
  }>("/ai/status");

  useEffect(() => {
    if (!busy) return;
    setStep(0);
    const t = setInterval(() => setStep((s) => Math.min(s + 1, 2)), 1400);
    return () => clearInterval(t);
  }, [busy]);

  const run = async (fn: () => Promise<ImportResult>) => {
    setBusy(true);
    setError(null);
    setDone(null);
    try {
      const r = await fn();
      setResult(r);
      setGroup(null);
      setPageNo(0);
      setRows(
        r.items.map((d) => ({
          ...d,
          selected: !d.duplicateOf && d.title.length >= 5,
          priceText: tl(d.price),
        })),
      );
    } catch (e) {
      setError(errMsg(e));
    } finally {
      setBusy(false);
    }
  };

  /** Web aktarma arka planda çalışır: başlat, 1,5 sn'de bir durumu sor (büyük sitelerde dakikalar sürebilir) */
  const fromUrl = (u = url) =>
    u.trim() &&
    run(async () => {
      setLive({ phase: "Başlıyor", seconds: 0 });
      try {
        const { jobId } = await api<{ jobId: string }>("/seller/catalog-import/url/start", { body: { url: u.trim() } });
        for (;;) {
          await new Promise((r) => setTimeout(r, 1500));
          const j = await api<{ status: string; progress: { phase?: string; total?: number; visited?: number; found?: number }; seconds: number; result?: ImportResult; error?: string }>(
            `/seller/catalog-import/jobs/${jobId}`,
          );
          setLive({ ...j.progress, seconds: j.seconds });
          if (j.status === "done" && j.result) return j.result;
          if (j.status === "error") throw new Error(j.error ?? "Aktarma başarısız");
        }
      } finally {
        setLive(null);
      }
    });
  const fromFile = async (f: File) => {
    if (/\.(xlsx|csv|tsv|txt)$/i.test(f.name) && !/\.txt$/i.test(f.name)) return fromSheet(f);
    await run(async () => {
      const data = f.type.startsWith("image/") ? await downscaleImage(f, 2000, 0.9) : await readDataUrl(f);
      return api<ImportResult>("/seller/catalog-import/file", {
        body: { name: f.name, data },
      });
    });
  };
  const fromSheet = async (f: File) => {
    setSource("sheet");
    await run(async () => {
      let table: unknown[][];
      if (/\.xlsx$/i.test(f.name)) {
        const { readSheet } = await import("read-excel-file/browser");
        table = (await readSheet(f)) as unknown[][];
      } else {
        table = parseCsv(await f.text());
      }
      // İlk dolu satır başlıktır (üstte firma adı gibi satırlar olabilir: en çok dolu hücreli ilk satırı seç)
      const headerIdx = table
        .slice(0, 10)
        .reduce(
          (best, r, i, a) =>
            r.filter((c) => c != null && String(c).trim()).length > a[best]!.filter((c) => c != null && String(c).trim()).length ? i : best,
          0,
        );
      const headers = (table[headerIdx] ?? []).map((c) => String(c ?? ""));
      const body = table.slice(headerIdx + 1).map((r) => r.map((c) => (c instanceof Date ? c.toISOString() : c)));
      return api<ImportResult>("/seller/catalog-import/rows", {
        body: { name: f.name, headers, rows: body },
      });
    });
  };

  /** Fiyatı boş satırlara piyasa/kategori aralığının ortasını yazar (10 TL'ye yuvarlı). Uydurma değil, öneri: satıcı düzeltir. */
  const fillSuggested = () =>
    setRows((rs) =>
      rs.map((r) =>
        parseTl(r.priceText) == null && r.market ? { ...r, priceText: tl(Math.round((r.market.min + r.market.max) / 2 / 1000) * 1000), warnings: [...r.warnings.filter((w) => w !== "Önerilen fiyat"), "Önerilen fiyat"] } : r,
      ),
    );
  const update = (key: string, patch: Partial<Row>) => setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  const selected = rows.filter((r) => r.selected);
  const invalid = (r: Row) => !r.categoryId || r.title.trim().length < 5 || parseTl(r.priceText) == null;
  const ready = selected.filter((r) => !invalid(r));
  const stats = useMemo(
    () => ({
      matched: rows.filter((r) => r.categoryId && r.categoryConfidence >= 0.5).length,
      noPrice: rows.filter((r) => parseTl(r.priceText) == null).length,
      dupes: rows.filter((r) => r.duplicateOf).length,
    }),
    [rows],
  );
  // Sitedeki kategorilere göre gruplama ve sayfalama (büyük kataloglar: 1.500+ ürün)
  const groupOf = (r: Row) => r.siteCategory?.split(" › ")[0] ?? "Kategorisi okunamayan";
  const groups = useMemo(() => {
    const m = new Map<string, number>();
    for (const r of rows) m.set(groupOf(r), (m.get(groupOf(r)) ?? 0) + 1);
    return [...m.entries()].sort((a, b) => (a[0] === "Kategorisi okunamayan" ? 1 : b[0] === "Kategorisi okunamayan" ? -1 : b[1] - a[1]));
  }, [rows]);
  const view = useMemo(() => (group ? rows.filter((r) => groupOf(r) === group) : rows), [rows, group]);
  const pages = Math.ceil(view.length / PAGE);
  const room =
    membership?.usage.maxActiveProducts == null ? Infinity : Math.max(0, membership.usage.maxActiveProducts - membership.usage.activeProducts);

  const publish = async (asActive: boolean) => {
    setPublishing(true);
    setError(null);
    try {
      const items = ready.map((r) => ({
        categoryId: r.categoryId!,
        title: r.title.trim(),
        description: r.description?.slice(0, 4000) || undefined,
        price: parseTl(r.priceText)!,
        vatIncluded: r.vatIncluded,
        packType: r.packType,
        piecesPerPack: r.piecesPerPack,
        assortment: r.assortment,
        unit: r.unit,
        packName: r.packName.length >= 2 ? r.packName.slice(0, 20) : undefined,
        moqPacks: r.moqPacks,
        stockPacks: r.stockPacks,
        sku: r.sku?.slice(0, 60) || undefined,
        imageUrl: r.imageUrl,
        images: r.images,
        attributes: r.attributes,
        autoTiers,
      }));
      const res = await api<PublishResult>("/seller/catalog-import/publish", {
        body: { items, publish: asActive },
      });
      setDone(res);
      setRows((rs) => rs.filter((r) => !r.selected || invalid(r)));
      reloadMembership();
    } catch (e) {
      setError(errMsg(e));
    } finally {
      setPublishing(false);
    }
  };

  const sectors = useMemo(() => {
    const m = new Map<string, Category[]>();
    for (const c of cats ?? []) m.set(c.sector, [...(m.get(c.sector) ?? []), c]);
    return [...m.entries()].sort((a, b) => a[0].localeCompare(b[0], "tr"));
  }, [cats]);
  const modelLabel = ai?.enabled ? (ai.mock ? "Test modu" : `${ai.provider} · ${ai.visionModel ?? ai.model}`) : "Kurallı ayrıştırma";

  return (
    <div className="stack-lg">
      <PageHead eyebrow="Web sitesi · PDF / fotoğraf · Excel → mağaza" title="Kataloğunu" accent="aktar">
        <span className="badge badge-brand" title="Katalog okuma ve yapılandırma modeli">
          <Icon name="spark" size={13} /> {modelLabel}
        </span>
      </PageHead>

      {!result && (
        <p className="muted" style={{ margin: 0, maxWidth: 720 }}>
          Ürünlerini tek tek girme. Web siteni, PDF kataloğunu, fiyat listesinin fotoğrafını ya da Excel dosyanı ver; ürünleri çıkarıp kategoriye,
          paket yapısına ve piyasa fiyatına göre eşleştirelim. Sen kontrol et, tek tuşla mağazana koy.
        </p>
      )}

      <div className="import-sources">
        {(
          [
            ["url", "globe", "Web sitem", "E-ticaret siten ya da ürün listesi sayfan"],
            ["file", "camera", "PDF / fotoğraf katalog", "Basılı katalog, fiyat listesi, WhatsApp görseli"],
            ["sheet", "table", "Excel / CSV", "Muhasebe ya da stok programından dışa aktarım"],
          ] as const
        ).map(([k, icon, t, d]) => (
          <button
            key={k}
            type="button"
            className={`import-source ${source === k ? "active" : ""}`}
            onClick={() => setSource(k)}
            aria-pressed={source === k}
          >
            <Icon name={icon} size={22} />
            <strong>{t}</strong>
            <span>{d}</span>
          </button>
        ))}
      </div>

      <div className="card stack" style={{ padding: 20 }}>
        {source === "url" && (
          <form
            className="stack"
            onSubmit={(e) => {
              e.preventDefault();
              fromUrl();
            }}
          >
            <div className="row" style={{ gap: 10 }}>
              <input
                style={{ flex: 1 }}
                placeholder="ornekfirma.com.tr/urunler"
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                disabled={busy}
                aria-label="Web sitesi adresi"
              />
              <button className="btn btn-primary" disabled={busy || !url.trim()}>
                Ürünleri getir
              </button>
            </div>
            <span className="subtle">
              Ana sayfa adresi yeter: Shopify ve WooCommerce mağazalarının tüm ürünleri, diğer sitelerde site haritasındaki tüm ürün sayfaları
              taranır. Ürün verisi olmayan sayfaları {ai?.enabled && !ai.mock ? (ai.provider ?? "model") : "model"} okur. Büyük sitelerde 2-3 dakika sürebilir; ilerlemeyi burada canlı görürsün.{" "}
              <button
                type="button"
                className="link-btn"
                onClick={() => (setUrl(`${location.origin}/demo/katalog.html`), fromUrl(`${location.origin}/demo/katalog.html`))}
                disabled={busy}
              >
                Örnek siteyle dene
              </button>
            </span>
          </form>
        )}
        {source === "file" && (
          <>
            <label className="dropzone import-drop">
              <input
                type="file"
                accept="application/pdf,image/jpeg,image/png,image/webp,.txt"
                disabled={busy}
                onChange={(e) => e.target.files?.[0] && fromFile(e.target.files[0])}
              />
              <Icon name="upload" size={26} />
              <strong>PDF katalog ya da fiyat listesi fotoğrafı seç</strong>
              <span className="subtle">
                Ölçü tablolu PDF kataloglarda ürün adı, ölçüler ve koleksiyon fotoğrafı sayfadan okunur
                {ai?.enabled && !ai.mock ? `, ${ai.provider ?? "model"} başlık ve açıklamaları yazar` : ""}. Fiyat listesi fotoğrafları{" "}
                {ai?.enabled && !ai.mock ? `${ai.visionModel ?? ai.model} ile` : "Türkçe OCR ile"} okunur. En fazla 70 MB; büyük kataloglar 20-30 saniye sürer.
              </span>
            </label>
            <span className="subtle">
              Örnek:{" "}
              <a href="/demo/fiyat-listesi.png" download>
                fiyat listesi fotoğrafı
              </a>{" "}
              ·{" "}
              <a href="/demo/katalog.pdf" download>
                PDF katalog
              </a>
            </span>
          </>
        )}
        {source === "sheet" && (
          <>
            <label className="dropzone import-drop">
              <input
                type="file"
                accept=".xlsx,.csv,.tsv,text/csv"
                disabled={busy}
                onChange={(e) => e.target.files?.[0] && fromSheet(e.target.files[0])}
              />
              <Icon name="table" size={26} />
              <strong>Excel (.xlsx) ya da CSV dosyası seç</strong>
              <span className="subtle">
                “Ürün adı, Fiyat, Stok, Koli içi, Stok kodu” gibi sütunlar kendiliğinden tanınır. Dosya tarayıcında okunur.
              </span>
            </label>
            <span className="subtle">
              Örnek:{" "}
              <a href="/demo/urun-listesi.xlsx" download>
                urun-listesi.xlsx
              </a>
            </span>
          </>
        )}
        {busy && live && (
          <div className="import-live" aria-live="polite">
            <div className="row-between">
              <strong>{live.phase ?? "Çalışıyor"}…</strong>
              <span className="subtle num">{live.seconds} sn</span>
            </div>
            {live.total ? (
              <div className="bar-track" style={{ height: 8 }}>
                <div className="bar-fill" style={{ width: `${Math.min(100, Math.round(((live.visited ?? 0) / Math.min(live.total, 800)) * 100))}%` }} />
              </div>
            ) : null}
            <span className="subtle num">
              {live.total ? `Site haritasında ${live.total} ürün adresi · ${live.visited ?? 0} sayfa okundu · ` : ""}
              {live.found ?? 0} ürün bulundu
            </span>
          </div>
        )}
        {busy && !live && (
          <ol className="import-progress" aria-live="polite">
            {STEPS[source].map((s, i) => (
              <li key={s} className={i < step ? "done" : i === step ? "now" : ""}>
                {s}
              </li>
            ))}
          </ol>
        )}
        <ErrorBox error={error} />
      </div>

      {done && (
        <div className="alert alert-ok row-between" style={{ flexWrap: "wrap", gap: 10 }}>
          <span>
            <strong>{done.created} ürün eklendi:</strong> {done.active} yayında
            {done.draft ? `, ${done.draft} taslak` : ""}.
            {done.limitHit &&
              ` ${done.plan.name} paketinde en fazla ${done.plan.maxActiveProducts} ürün yayında olabilir; kalanlar taslak olarak kaydedildi.`}
          </span>
          <span className="row" style={{ gap: 8 }}>
            {done.limitHit && (
              <Link href="/satici/uyelik" className="btn btn-sm">
                Paketi yükselt
              </Link>
            )}
            <Link href="/satici/urunler" className="btn btn-sm btn-primary">
              Ürünlerime git
            </Link>
          </span>
        </div>
      )}

      {result && rows.length > 0 && (
        <div className="card stack" style={{ padding: 0, overflow: "hidden" }}>
          <div className="import-summary">
            <div>
              <div className="eyebrow">Bulunan ürünler · {result.method}</div>
              <div className="import-kpis">
                <span>
                  <strong className="num">{rows.length}</strong> ürün
                </span>
                <span>
                  <strong className="num">{stats.matched}</strong> kategori eşleşti
                </span>
                {stats.noPrice > 0 && (
                  <span className="warn">
                    <strong className="num">{stats.noPrice}</strong> fiyat eksik
                  </span>
                )}
                {stats.noPrice > 0 && (
                  <span className="row" style={{ gap: 6 }}>
                    <button type="button" className="btn btn-sm" onClick={fillSuggested} title="Benzer ilanların ya da kategorinin orta fiyatını yazar; yayından önce kontrol edin">
                      Boş fiyatlara öneri yaz
                    </button>
                    <button type="button" className="btn btn-sm btn-ghost" onClick={() => setRows((rs) => rs.map((r) => (parseTl(r.priceText) == null ? { ...r, selected: false } : r)))}>
                      Fiyatsızları seçme
                    </button>
                  </span>
                )}
                {stats.dupes > 0 && (
                  <span className="warn">
                    <strong className="num">{stats.dupes}</strong> mağazanda benzeri var
                  </span>
                )}
              </div>
              {result.mapping && (
                <div className="subtle" style={{ marginTop: 6 }}>
                  Sütunlar:{" "}
                  {Object.entries(result.mapping)
                    .map(([f, h]) => `${h} → ${FIELD_LABEL[f] ?? f}`)
                    .join(" · ")}
                </div>
              )}
            </div>
            <div className="stack" style={{ gap: 6, alignItems: "flex-end" }}>
              <label className="check">
                <input
                  type="checkbox"
                  checked={rows.every((r) => r.vatIncluded)}
                  onChange={(e) => setRows((rs) => rs.map((r) => ({ ...r, vatIncluded: e.target.checked })))}
                />
                Fiyatlar KDV dahil
              </label>
              <label className="check">
                <input type="checkbox" checked={autoTiers} onChange={(e) => setAutoTiers(e.target.checked)} />
                Toptan kademe ekle (5× min. %4, 10× min. %8 indirim)
              </label>
            </div>
          </div>

          {groups.length > 1 && (
            <div className="import-groups" aria-label="Sitedeki kategoriler">
              <span className="eyebrow">Sitedeki kategoriler</span>
              <div className="chips">
                <button type="button" className={`chip${group == null ? " active" : ""}`} onClick={() => (setGroup(null), setPageNo(0))}>
                  Tümü <span className="num">{rows.length}</span>
                </button>
                {groups.map(([g, n]) => (
                  <button key={g} type="button" className={`chip${group === g ? " active" : ""}`} onClick={() => (setGroup(g), setPageNo(0))}>
                    {g} <span className="num">{n}</span>
                  </button>
                ))}
              </div>
            </div>
          )}
          <div className="table-scroll">
            <table className="import-table">
              <thead>
                <tr>
                  <th style={{ width: 34 }}>
                    <input
                      type="checkbox"
                      aria-label={group ? `${group} kategorisindekilerin hepsini seç` : "Tümünü seç"}
                      checked={view.length > 0 && view.every((r) => r.selected)}
                      onChange={(e) => {
                        const keys = new Set(view.map((r) => r.key));
                        setRows((rs) => rs.map((r) => (keys.has(r.key) ? { ...r, selected: e.target.checked } : r)));
                      }}
                    />
                  </th>
                  <th>Ürün</th>
                  <th style={{ width: 180 }}>Kategori</th>
                  <th style={{ width: 124 }}>Adet fiyatı</th>
                  <th style={{ width: 128 }}>Paket</th>
                  <th style={{ width: 64 }}>Min.</th>
                  <th style={{ width: 72 }}>Stok</th>
                </tr>
              </thead>
              <tbody>
                {view.slice(pageNo * PAGE, pageNo * PAGE + PAGE).map((r) => {
                  const price = parseTl(r.priceText);
                  return (
                    <tr key={r.key} className={r.selected ? "" : "off"}>
                      <td>
                        <input
                          type="checkbox"
                          aria-label={`${r.title} seç`}
                          checked={r.selected}
                          onChange={(e) => update(r.key, { selected: e.target.checked })}
                        />
                      </td>
                      <td>
                        <div className="row" style={{ gap: 10, alignItems: "flex-start" }}>
                          {r.imageUrl ? (
                            <img src={r.imageUrl} alt="" className="import-thumb" loading="lazy" />
                          ) : (
                            <span className="import-thumb empty">
                              <Icon name="box" size={16} />
                            </span>
                          )}
                          <div className="stack" style={{ gap: 4, flex: 1, minWidth: 0 }}>
                            <textarea
                              className="in-sm import-title"
                              rows={2}
                              value={r.title}
                              onChange={(e) => update(r.key, { title: e.target.value })}
                              aria-label="Ürün adı"
                            />
                            {dimsText(r.attributes) && <span className="import-dims num">{dimsText(r.attributes)}</span>}
                            {r.siteCategory && <span className="subtle" style={{ fontSize: 12.5 }}>Sitede: {r.siteCategory}</span>}
                            <div className="row" style={{ gap: 6, flexWrap: "wrap" }}>
                              {r.sku && <span className="subtle num">#{r.sku}</span>}
                              {r.duplicateOf && (
                                <Link href={`/urun/${r.duplicateOf.id}`} target="_blank" className="badge badge-warn" title={r.duplicateOf.title}>
                                  Mağazanda benzeri var
                                </Link>
                              )}
                              {r.warnings
                                .filter((w) => !/benzeri|Fiyat girin|Kategori seçin/.test(w))
                                .map((w) => (
                                  <span key={w} className="badge badge-warn">
                                    {w}
                                  </span>
                                ))}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td>
                        <select
                          className="in-sm"
                          value={r.categoryId ?? ""}
                          onChange={(e) =>
                            update(r.key, {
                              categoryId: e.target.value || null,
                              categoryConfidence: 1,
                            })
                          }
                          aria-label="Kategori"
                          data-invalid={!r.categoryId || undefined}
                        >
                          <option value="">Kategori seç…</option>
                          {sectors.map(([sector, list]) => (
                            <optgroup key={sector} label={sector}>
                              {list.map((c) => (
                                <option key={c.id} value={c.id}>
                                  {c.name}
                                </option>
                              ))}
                            </optgroup>
                          ))}
                        </select>
                        {r.categoryId && r.categoryConfidence < 0.5 && r.categoryAlternatives.length > 0 && (
                          <div className="subtle" style={{ marginTop: 4 }}>
                            ya da{" "}
                            {r.categoryAlternatives.slice(0, 2).map((a, i) => (
                              <span key={a.id}>
                                {i > 0 && ", "}
                                <button
                                  type="button"
                                  className="link-btn"
                                  onClick={() =>
                                    update(r.key, {
                                      categoryId: a.id,
                                      categoryConfidence: 1,
                                    })
                                  }
                                >
                                  {a.name}
                                </button>
                              </span>
                            ))}
                          </div>
                        )}
                      </td>
                      <td>
                        <div className="input-affix">
                          <input
                            className="in-sm num"
                            inputMode="decimal"
                            value={r.priceText}
                            placeholder="0,00"
                            onChange={(e) => update(r.key, { priceText: e.target.value })}
                            aria-label="Adet fiyatı"
                            data-invalid={price == null || undefined}
                          />
                          <span>₺</span>
                        </div>
                        {r.market && (
                          <div
                            className={`subtle num ${price != null && price > r.market.max * 1.5 ? "warn" : ""}`}
                            style={{ marginTop: 4 }}
                            title={
                              r.market.scope === "kategori"
                                ? `Benzer ilan bulunamadı; kategorideki ${r.market.n} ilanın orta fiyat aralığı`
                                : `Bu kategorideki ${r.market.n} benzer ilanın en iyi adet fiyatı`
                            }
                          >
                            {r.market.scope === "kategori" ? "Kategori" : "Piyasa"} {formatTL(r.market.min)}
                            {r.market.max !== r.market.min && `–${formatTL(r.market.max)}`}
                          </div>
                        )}
                      </td>
                      <td>
                        {r.packType === "SERI" ? (
                          <span className="subtle">
                            Seri {Object.keys(r.assortment ?? {}).join("-")} ({r.piecesPerPack} adet)
                          </span>
                        ) : (
                          <div className="row" style={{ gap: 4 }}>
                            <input
                              className="in-sm num"
                              style={{ width: 62 }}
                              type="number"
                              min={1}
                              value={r.piecesPerPack}
                              onChange={(e) =>
                                update(r.key, {
                                  piecesPerPack: Math.max(1, Number(e.target.value) || 1),
                                })
                              }
                              aria-label="Paket içi miktar"
                            />
                            <span className="subtle">
                              {r.unit}/{r.packName}
                            </span>
                          </div>
                        )}
                      </td>
                      <td>
                        <input
                          className="in-sm num"
                          type="number"
                          min={1}
                          value={r.moqPacks}
                          onChange={(e) =>
                            update(r.key, {
                              moqPacks: Math.max(1, Number(e.target.value) || 1),
                            })
                          }
                          aria-label="Minimum sipariş (paket)"
                        />
                      </td>
                      <td>
                        <input
                          className="in-sm num"
                          type="number"
                          min={0}
                          value={r.stockPacks}
                          onChange={(e) =>
                            update(r.key, {
                              stockPacks: Math.max(0, Number(e.target.value) || 0),
                            })
                          }
                          aria-label="Stok (paket)"
                        />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {pages > 1 && (
            <div className="import-pager">
              <button type="button" className="btn btn-sm" disabled={pageNo === 0} onClick={() => setPageNo((p) => p - 1)}>
                ‹ Önceki
              </button>
              <span className="num">
                Sayfa {pageNo + 1} / {pages} · {view.length} ürün{group ? ` (${group})` : ""}
              </span>
              <button type="button" className="btn btn-sm" disabled={pageNo >= pages - 1} onClick={() => setPageNo((p) => p + 1)}>
                Sonraki ›
              </button>
            </div>
          )}

          <div className="import-bar">
            <span className="subtle">
              <strong className="num" style={{ color: "var(--ink)" }}>
                {ready.length}
              </strong>{" "}
              ürün yayına hazır
              {selected.length > ready.length && ` · ${selected.length - ready.length} seçili üründe fiyat ya da kategori eksik`}
              {Number.isFinite(room) && ready.length > room && ` · paketinde ${room} yayın hakkı kaldı, fazlası taslak kaydedilir`}
            </span>
            <span className="row" style={{ gap: 8 }}>
              <button className="btn" disabled={publishing || !ready.length} onClick={() => publish(false)}>
                Taslak olarak kaydet
              </button>
              <button className="btn btn-primary" disabled={publishing || !ready.length} onClick={() => publish(true)}>
                {publishing ? "Yayınlanıyor…" : `${ready.length} ürünü yayınla`}
              </button>
            </span>
          </div>
        </div>
      )}
    </div>
  );
}
