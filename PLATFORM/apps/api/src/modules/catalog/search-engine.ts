/**
 * Deterministik katalog araması (Elasticsearch / Meilisearch / Typesense'in yaptığının küçük ölçekli karşılığı).
 *
 * Boru hattı:
 *  1. Normalizasyon  — Türkçe küçük harf, aksan katlama (ç→c, ı→i…), noktalama temizliği
 *  2. Kök ayıklama   — hafif Türkçe ek ayıklayıcı (kıyafetler → kiyafet, kalemleri → kalem)
 *  3. Eş anlam/kavram — "nalbur" → Hırdavat sektörü; "çekyat" → koltuk; "ray" → mobilya aksesuarı
 *  4. Yazım toleransı — sözlükte olmayan kelime için Damerau-Levenshtein ≤1/2 en yakın terim
 *                       ve önek eşleşmesi (yazarken arama: "sanda" → sandalye)
 *  5. Sıralama       — alan ağırlıklı BM25 (başlık > kategori > özellik > satıcı/şehir > açıklama)
 *                       + kavram eşleşmesi bonusu; önce tüm kelimeleri karşılayanlar
 *
 * Katalog küçük olduğu için indeks her istekte bellekte kurulur (~1 ms / 100 ürün).
 * Ölçek büyüdüğünde aynı sözlük ve ayarlarla Meilisearch/Typesense'e taşınır.
 */

const FOLD: Record<string, string> = { ç: "c", ğ: "g", ı: "i", i̇: "i", ö: "o", ş: "s", ü: "u", â: "a", î: "i", û: "u" };
export const fold = (s: string) =>
  s
    .toLocaleLowerCase("tr")
    .replace(/[çğıöşüâîû]/g, (c) => FOLD[c] ?? c)
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "");

const STOP = new Set(
  "ve ile icin bir bu su o en cok az gibi olan olsun lazim istiyorum ariyorum toptan ucuz uygun fiyat fiyatli adet kg tane tl lira kaliteli iyi yeni urun urunler".split(" "),
);

// Uzun → kısa sıralı; kök en az 3 harf kalmalı
const SUFFIXES = [
  "lerinden", "larindan", "lerinde", "larinda", "lerini", "larini", "lerin", "larin", "leri", "lari",
  "lerden", "lardan", "lerde", "larda", "lere", "lara", "ler", "lar",
  "sinden", "sindan", "sinde", "sinda", "sini", "sina", "sine",
  "nden", "ndan", "nde", "nda", "nin", "nun", "dan", "den", "tan", "ten",
  "yla", "yle", "la", "le", "si", "su", "in", "un", "yi", "yu",
];
export function stem(t: string): string {
  let w = t;
  for (let pass = 0; pass < 2; pass++) {
    const suf = SUFFIXES.find((s) => w.endsWith(s) && w.length - s.length >= 3);
    if (!suf) break;
    w = w.slice(0, -suf.length);
  }
  return w;
}

export function analyze(s: string): string[] {
  return fold(s)
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((t) => t.length > 1 && !STOP.has(t) && !/^\d+$/.test(t))
    .map(stem);
}

/* ── Kavramlar ve eş anlamlılar ──
 * terms: sorguda geçebilecek kelimeler (katlanmış + kök ayıklanmış biçimde karşılaştırılır)
 * sectors/categories: bu kavram geçince o sektör/kategorideki ürünler eşleşmiş sayılır
 * expand: belgede aranacak ek kelimeler */
interface Concept {
  terms: string[];
  sectors?: string[];
  categories?: string[];
  expand?: string[];
  /** Şemsiye terim: kelime başlıkta geçse de tüm kategori/sektörü kapsar */
  umbrella?: boolean;
}
const CONCEPTS: Concept[] = [
  /* Mobilya */
  { terms: ["mobilya", "mobilyaci", "dosemeli", "ev mobilyasi"], sectors: ["Mobilya"] },
  { terms: ["koltuk", "kanepe", "berjer", "cekyat", "kose koltuk", "oturma grubu", "chester", "sofa"], categories: ["oturma-grubu"] },
  { terms: ["sandalye", "tabure", "bar taburesi", "masa", "yemek masasi", "mutfak masasi"], categories: ["masa-sandalye", "bahce-kafe"] },
  { terms: ["gardirop", "dolap", "komodin", "sifonyer", "karyola", "ranza", "yatak odasi"], categories: ["yatak-odasi", "mutfak-banyo"] },
  { terms: ["yatak", "baza", "somya", "yastik", "visco", "ortopedik", "yayli"], categories: ["yatak"] },
  { terms: ["sehpa", "tv unitesi", "kitaplik", "vestiyer", "konsol", "raf", "salon"], categories: ["salon-depolama"] },
  { terms: ["ofis", "buro", "calisma masasi", "toplanti", "dosya dolabi", "ofis koltugu", "yonetici"], categories: ["ofis-mobilyasi"] },
  { terms: ["mutfak", "mutfak dolabi", "banyo", "banyo dolabi", "modul", "tezgah"], categories: ["mutfak-banyo"] },
  { terms: ["kafe", "restoran", "otel", "horeca", "bahce", "teras", "bistro", "istiflenebilir"], categories: ["bahce-kafe", "masa-sandalye"] },
  { terms: ["mdf", "osb", "sunta", "levha", "panel", "kenar bandi"], categories: ["levha-panel"] },
  { terms: ["masif", "ahsap", "ceviz", "mese", "gurgen", "kayin"], expand: ["masif", "ahsap", "ceviz", "mese", "gurgen", "kayin"] },
  /* Hırdavat */
  { terms: ["hirdavat", "nalbur", "yapi", "insaat", "usta"], sectors: ["Hırdavat"] },
  { terms: ["vida", "civata", "somun", "civi", "dubel", "rondela", "baglanti", "bijon"], categories: ["baglanti"] },
  { terms: ["mentese", "ray", "cekmece rayi", "kulp", "mobilya ayagi", "tekerlek", "aksesuar", "mobilya aksesuari"], categories: ["mobilya-aksesuar"] },
  { terms: ["kilit", "barel", "kapi kolu", "kapi yayi", "asma kilit", "kapi"], categories: ["kilit-kapi"] },
  { terms: ["alet", "el aleti", "tornavida", "pense", "cekic", "anahtar takimi", "kurbagacik", "testere"], categories: ["hirdavat", "elektrikli-aletler"] },
  { terms: ["matkap", "sarjli", "akulu", "taslama", "dekupaj", "elektrikli alet", "spiral"], categories: ["elektrikli-aletler"] },
  { terms: ["boya", "vernik", "silikon", "tutkal", "yapistirici", "alci", "seramik", "fayans", "yalitim", "rulo", "firca"], categories: ["yapi-boya"] },
  { terms: ["elektrik", "led", "ampul", "priz", "kablo", "uzatma", "sigorta", "serit led", "armatur", "aydinlatma"], categories: ["elektrik-aydinlatma"] },
  { terms: ["tesisat", "musluk", "batarya", "boru", "pvc", "evye", "lavabo", "vana"], categories: ["tesisat"] },
];
const CONCEPT_INDEX = (() => {
  const m = new Map<string, Concept[]>();
  for (const c of CONCEPTS)
    for (const t of c.terms)
      for (const key of [analyze(t).join(" ")]) {
        if (!key) continue;
        m.set(key, [...(m.get(key) ?? []), c]);
      }
  return m;
})();

/* ── Yazım mesafesi (Damerau-Levenshtein, sınırlı) ── */
function editDistance(a: string, b: string, max: number): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  const d: number[][] = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0]![j] = j;
  for (let i = 1; i <= a.length; i++) {
    let rowMin = Infinity;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let v = Math.min(d[i - 1]![j]! + 1, d[i]![j - 1]! + 1, d[i - 1]![j - 1]! + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) v = Math.min(v, d[i - 2]![j - 2]! + 1);
      d[i]![j] = v;
      rowMin = Math.min(rowMin, v);
    }
    if (rowMin > max) return max + 1;
  }
  return d[a.length]![b.length]!;
}

/* ── Belge ve indeks ── */
export interface SearchDoc {
  id: string;
  title: string;
  description: string | null;
  category: string;
  categorySlug: string;
  sector: string;
  attributes: Record<string, string>;
  options: string[];
  seller: string;
  city: string;
  district: string | null;
  /** Üyelik paketi sıralama çarpanı (1 = etkisiz). Yalnızca alaka puanıyla çarpılır. */
  boost?: number;
}

const FIELDS = ["title", "category", "attrs", "seller", "desc"] as const;
type Field = (typeof FIELDS)[number];
const WEIGHT: Record<Field, number> = { title: 3, category: 2.2, attrs: 1.4, seller: 1, desc: 0.8 };

interface Indexed {
  doc: SearchDoc;
  tf: Record<Field, Map<string, number>>;
  len: Record<Field, number>;
}

function fieldText(d: SearchDoc): Record<Field, string> {
  return {
    title: d.title,
    category: `${d.category} ${d.sector}`,
    attrs: [...Object.entries(d.attributes).map(([k, v]) => `${k} ${v}`), ...d.options].join(" "),
    seller: `${d.seller} ${d.city} ${d.district ?? ""}`,
    desc: d.description ?? "",
  };
}

export interface SearchResult {
  ids: string[];
  matchMode: "all" | "any" | null;
  corrections: Record<string, string>;
  concepts: string[];
}

export function search(docs: SearchDoc[], query: string): SearchResult {
  // İndeks
  const idx: Indexed[] = docs.map((doc) => {
    const text = fieldText(doc);
    const tf = {} as Record<Field, Map<string, number>>;
    const len = {} as Record<Field, number>;
    for (const f of FIELDS) {
      const toks = analyze(text[f]);
      len[f] = toks.length;
      const m = new Map<string, number>();
      for (const t of toks) m.set(t, (m.get(t) ?? 0) + 1);
      tf[f] = m;
    }
    return { doc, tf, len };
  });
  const N = idx.length || 1;
  const avg = Object.fromEntries(FIELDS.map((f) => [f, idx.reduce((s, x) => s + x.len[f], 0) / N || 1])) as Record<Field, number>;
  const df = new Map<string, number>();
  const display = new Map<string, string>(); // kök → okunur kelime (öneri için)
  for (const x of idx) {
    const seen = new Set<string>();
    for (const f of FIELDS) for (const t of x.tf[f].keys()) seen.add(t);
    for (const t of seen) df.set(t, (df.get(t) ?? 0) + 1);
    for (const w of fieldText(x.doc).title.split(/\s+/)) {
      const k = analyze(w)[0];
      if (k && !display.has(k)) display.set(k, w.toLocaleLowerCase("tr").replace(/[^\p{L}\p{N}]/gu, ""));
    }
  }
  const vocab = [...df.keys()];
  // Başlık veya kategori adında geçen terimler: bunlar "doğrudan" aranır, kavram yalnızca sıralamaya katkı verir
  const headTerms = new Set<string>();
  for (const x of idx) for (const f of ["title", "category"] as const) for (const t of x.tf[f].keys()) headTerms.add(t);
  const idf = (t: string) => Math.log(1 + (N - (df.get(t) ?? 0) + 0.5) / ((df.get(t) ?? 0) + 0.5));

  // Sorgu → gruplar (her grup = bir kelimenin karşılanma yolları)
  const raw = analyze(query);
  const corrections: Record<string, string> = {};
  const conceptNames = new Set<string>();
  interface Group {
    terms: Map<string, number>; // terim → ağırlık çarpanı
    sectors: Set<string>;
    categories: Set<string>;
    /** Kelime katalogda başlık/kategori olarak geçiyor: kavram eşleşmesi tek başına yetmez */
    direct: boolean;
    /** İki kelimelik kavramda ("bebek bezi") her iki kelime de geçmeli */
    phrase?: string[];
  }
  const groups: Group[] = [];
  const used = new Set<number>();
  for (let i = 0; i < raw.length; i++) {
    if (used.has(i)) continue;
    const g: Group = { terms: new Map(), sectors: new Set(), categories: new Set(), direct: false };
    // İki kelimelik kavram ("ofis koltugu", "kapi kolu") önce
    const pair = i + 1 < raw.length ? `${raw[i]} ${raw[i + 1]}` : null;
    let concepts = pair ? CONCEPT_INDEX.get(pair) : undefined;
    let tok = raw[i]!;
    if (concepts) {
      used.add(i + 1);
      g.phrase = [raw[i]!, raw[i + 1]!];
    } else concepts = CONCEPT_INDEX.get(tok);

    if (!concepts && !df.has(tok)) {
      // Yazım düzeltme: önce kavram sözlüğü, sonra katalog sözlüğü
      const max = tok.length >= 7 ? 2 : tok.length >= 4 ? 1 : 0;
      let best: { w: string; d: number } | null = null;
      for (const w of [...CONCEPT_INDEX.keys()].filter((k) => !k.includes(" ")).concat(vocab)) {
        const dist = editDistance(tok, w, max);
        if (dist > max) continue;
        // Eşitlikte: harf eksik yazılmış olması daha olası (uzun aday), sonra daha sık geçen
        const better = !best || dist < best.d || (dist === best.d && ((w.length >= tok.length ? 1 : 0) - (best.w.length >= tok.length ? 1 : 0) || (df.get(w) ?? 0) - (df.get(best.w) ?? 0)) > 0);
        if (better) best = { w, d: dist };
      }
      if (best && best.d > 0) {
        corrections[tok] = display.get(best.w) ?? best.w;
        tok = best.w;
        concepts = CONCEPT_INDEX.get(tok);
      }
    }
    g.terms.set(tok, 1);
    for (const w of g.phrase ?? []) g.terms.set(w, 1);
    // Sektör kavramları ("mobilya", "hirdavat") şemsiye terimdir: tüm sektörü kapsar
    g.direct = (g.phrase ? g.phrase.every((w) => headTerms.has(w)) : headTerms.has(tok)) && !(concepts ?? []).some((c) => c.sectors || c.umbrella);
    for (const c of concepts ?? []) {
      c.sectors?.forEach((s) => (g.sectors.add(s), conceptNames.add(s)));
      c.categories?.forEach((s) => g.categories.add(s));
      for (const e of c.expand ?? []) for (const t of analyze(e)) if (!g.terms.has(t)) g.terms.set(t, 0.7);
      // Kardeş terimler yalnızca saf eş anlamlı gruplarda (kategori kavramlarında "çorap" ≠ "pijama")
      if (!c.categories && !c.sectors) for (const t of c.terms) for (const a of analyze(t)) if (!g.terms.has(a)) g.terms.set(a, 0.8);
    }
    // Önek eşleşmesi (yazarken): "sanda" → sandalye
    if (tok.length >= 3) for (const w of vocab) if (w !== tok && w.startsWith(tok) && !g.terms.has(w)) g.terms.set(w, 0.6);
    groups.push(g);
  }
  if (!groups.length) return { ids: docs.map((d) => d.id), matchMode: null, corrections, concepts: [] };

  // Skorlama
  const k1 = 1.2;
  const b = 0.75;
  const scored = idx.map((x) => {
    let score = 0;
    let covered = 0;
    let conceptHits = 0;
    for (const g of groups) {
      let gs = 0;
      let phraseHits = 0;
      for (const [t, mult] of g.terms) {
        let tfw = 0;
        for (const f of FIELDS) {
          // Dolaylı eşleşme (eş anlamlı, önek) açıklama ve satıcı adında sayılmaz: gürültüyü keser
          if (mult < 1 && (f === "desc" || f === "seller")) continue;
          const tf = x.tf[f].get(t) ?? 0;
          if (tf) tfw += (WEIGHT[f] * tf) / (tf + k1 * (1 - b + (b * x.len[f]) / avg[f]));
        }
        if (tfw) {
          // İfadede kelimeler toplanır, tek kelimede en iyi eşleşme alınır
          if (g.phrase?.includes(t)) phraseHits++, (gs += idf(t) * tfw);
          else gs = Math.max(gs, mult * idf(t) * tfw);
        }
      }
      const conceptHit = g.sectors.has(x.doc.sector) || g.categories.has(x.doc.categorySlug);
      const termHit = g.phrase ? phraseHits === g.phrase.length : gs > 0;
      if (conceptHit) (gs += 4), conceptHits++;
      if (termHit || (conceptHit && !g.direct)) covered++;
      score += gs;
    }
    return { id: x.doc.id, score: score * (x.doc.boost ?? 1), covered, conceptHits };
  });

  const all = scored.filter((s) => s.covered === groups.length);
  const pick = all.length ? all : scored.filter((s) => s.covered > 0);
  // Önce karşılanan kelime sayısı, sonra kavram kategorisinde olmak ("bisiklet" → bisikletler, sonra "bisiklet yaka"), sonra puan
  pick.sort((a, b2) => b2.covered - a.covered || b2.conceptHits - a.conceptHits || b2.score - a.score);
  return {
    ids: pick.map((s) => s.id),
    matchMode: all.length ? "all" : pick.length ? "any" : "all",
    corrections,
    concepts: [...conceptNames],
  };
}
