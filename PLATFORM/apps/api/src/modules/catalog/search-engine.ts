/**
 * Deterministik katalog araması (Elasticsearch / Meilisearch / Typesense'in yaptığının küçük ölçekli karşılığı).
 *
 * Boru hattı:
 *  1. Normalizasyon  — Türkçe küçük harf, aksan katlama (ç→c, ı→i…), noktalama temizliği
 *  2. Kök ayıklama   — hafif Türkçe ek ayıklayıcı (kıyafetler → kiyafet, kalemleri → kalem)
 *  3. Eş anlam/kavram — "kıyafet" → Tekstil sektörü; "tshirt" → tişört; "kot" → jean
 *  4. Yazım toleransı — sözlükte olmayan kelime için Damerau-Levenshtein ≤1/2 en yakın terim
 *                       ve önek eşleşmesi (yazarken arama: "doma" → domates)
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
  /* Tekstil */
  { terms: ["kiyafet", "giyim", "giysi", "konfeksiyon", "tekstil", "hazir giyim", "moda"], sectors: ["Tekstil"] },
  { terms: ["kadin", "bayan"], categories: ["kadin-elbise", "kadin-tisort", "kadin-pantolon", "tesettur"] },
  { terms: ["erkek", "bay"], categories: ["erkek-tisort", "erkek-gomlek", "erkek-pantolon"] },
  { terms: ["cocuk", "cocuklar"], categories: ["cocuk", "oyuncak"] },
  { terms: ["bebek", "anne", "zibin", "biberon", "mama sandalyesi", "puset", "bebek arabasi"], categories: ["bebek", "cocuk"] },
  { terms: ["ust giyim", "ust"], umbrella: true, categories: ["kadin-tisort", "erkek-tisort", "erkek-gomlek", "triko"] },
  { terms: ["alt giyim", "alt"], umbrella: true, categories: ["kadin-pantolon", "erkek-pantolon", "esofman"] },
  { terms: ["pantolon", "jean", "sort", "chino"], categories: ["kadin-pantolon", "erkek-pantolon"] },
  { terms: ["tisort", "tshirt", "t-shirt", "tisor", "badi", "body"], expand: ["tisort", "polo", "bluz"] },
  { terms: ["kot", "denim"], expand: ["jean", "denim"] },
  { terms: ["kazak", "triko", "hirka"], categories: ["triko"], expand: ["kazak", "triko", "hirka"] },
  { terms: ["sweat", "sweatshirt", "esofman", "spor giyim", "jogger"], categories: ["esofman"] },
  { terms: ["tesettur", "tunik", "ferace", "basortu"], categories: ["tesettur"] },
  { terms: ["mont", "kaban", "ceket", "yelek", "dis giyim", "yagmurluk", "parka", "trenckot"], categories: ["dis-giyim"] },
  { terms: ["ic giyim", "corap", "pijama", "sutyen", "kulot", "boxer", "atlet", "gecelik", "termal"], categories: ["ic-giyim-corap"] },
  { terms: ["ayakkabi", "terlik", "bot", "sneaker"], categories: ["ayakkabi-canta"] },
  { terms: ["canta", "bavul", "valiz", "sirt cantasi", "okul cantasi", "laptop cantasi"], categories: ["canta-bavul", "ayakkabi-canta"] },
  { terms: ["taki", "bijuteri", "kolye", "kupe", "bileklik", "yuzuk", "saat", "gozluk", "gunes gozlugu", "sapka", "bere", "kemer", "cuzdan", "toka"], categories: ["taki-aksesuar"] },
  { terms: ["is kiyafeti", "is guvenligi", "isg", "tulum", "baret", "onluk", "forma", "reflektor", "is ayakkabisi", "is eldiveni"], categories: ["is-kiyafeti"] },
  { terms: ["bez", "kumas", "tuhafiye", "iplik", "dugme", "fermuar", "dantel", "kurdele", "top kumas", "dikis"], categories: ["kumas-tuhafiye"] },
  /* Gıda */
  { terms: ["meyve", "meyva"], categories: ["meyve"] },
  { terms: ["sebze", "zarzavat", "yesillik"], categories: ["sebze"] },
  { terms: ["manav", "hal", "yas sebze"], sectors: ["Meyve & Sebze"] },
  { terms: ["gida", "yiyecek", "yemek", "erzak", "market", "bakkal"], sectors: ["Gıda", "Meyve & Sebze"] },
  { terms: ["bakliyat", "tahil", "mercimek", "nohut", "fasulye", "bulgur", "pirinc"], categories: ["bakliyat"] },
  { terms: ["kuruyemis", "cerez", "lokum", "sekerleme", "tatli"], categories: ["kuruyemis"] },
  { terms: ["zeytin", "zeytinyagi", "yag", "sivi yag"], categories: ["zeytin-yag"] },
  { terms: ["cay", "kahve", "sicak icecek"], categories: ["cay-kahve"] },
  { terms: ["icecek", "su", "damacana", "maden suyu", "soda", "meyve suyu", "gazoz", "mesrubat", "ayran", "salgam"], categories: ["icecek"] },
  { terms: ["sut", "peynir", "kasar", "yogurt", "tereyagi", "lor", "sut urunleri", "sarkuteri"], categories: ["sut-peynir"] },
  { terms: ["bal", "recel", "kahvalti", "kahvaltilik", "tahin", "pekmez", "helva"], categories: ["bal-kahvaltilik"] },
  { terms: ["baharat", "salca", "tuz", "seker", "pul biber", "kimyon", "isot", "sumak", "kuru gida"], categories: ["baharat"] },
  { terms: ["un", "makarna", "eriste", "yufka", "maya", "unlu mamul", "firin", "pastane", "ekmek"], categories: ["un-makarna"] },
  { terms: ["et", "tavuk", "kiyma", "sucuk", "kasap", "donuk", "dondurulmus", "doner", "pilic"], categories: ["et-tavuk"] },
  /* Ev & yaşam */
  { terms: ["ev", "ev tekstili", "nevresim", "havlu", "carsaf", "otel", "bornoz"], categories: ["ev-tekstili", "yatak"] },
  { terms: ["yatak", "yastik", "yorgan", "baza", "battaniye", "uyku", "visco", "yatak ortusu"], categories: ["yatak", "ev-tekstili"] },
  { terms: ["mobilya", "sandalye", "masa", "koltuk", "kanepe", "dolap", "raf", "gardirop", "ranza", "sehpa"], categories: ["mobilya"] },
  { terms: ["hali", "kilim", "paspas", "perde", "tul", "stor", "jaluzi", "yolluk"], categories: ["hali-perde"] },
  { terms: ["dekorasyon", "dekor", "aydinlatma", "avize", "lamba", "abajur", "vazo", "ayna", "tablo", "cerceve", "mum", "duvar saati", "yapay cicek"], categories: ["dekorasyon", "elektrik-aydinlatma"] },
  { terms: ["mutfak", "zuccaciye", "tabak", "bardak", "kase", "tencere", "tava", "catal", "kasik", "saklama kabi"], categories: ["zuccaciye"] },
  { terms: ["ev aletleri", "beyaz esya", "kucuk ev aletleri", "kettle", "su isitici", "tost makinesi", "blender", "mikser", "supurge", "utu", "fon makinesi", "vantilator", "isitici", "buzdolabi", "camasir makinesi"], categories: ["kucuk-ev-aletleri"] },
  /* Kozmetik, temizlik, sağlık */
  { terms: ["kozmetik", "bakim", "sampuan", "krem", "sabun", "kolonya"], categories: ["kozmetik", "parfum-makyaj"] },
  { terms: ["makyaj", "ruj", "oje", "parfum", "sac boyasi", "sac bakim", "maskara", "tarak"], categories: ["parfum-makyaj"] },
  { terms: ["temizlik", "deterjan", "hijyen", "camasir", "camasir suyu", "bulasik", "dezenfektan", "yuzey temizleyici"], categories: ["temizlik", "temizlik-ekipman", "kagit-hijyen"] },
  { terms: ["mikrofiber", "toz bezi", "yer bezi", "sunger", "mop", "kova", "cop torbasi", "cop poseti", "eldiven"], categories: ["temizlik-ekipman"] },
  { terms: ["pecete", "tuvalet kagidi", "kagit havlu", "mendil", "islak mendil", "ped", "bebek bezi", "hasta bezi", "yetiskin bezi"], categories: ["kagit-hijyen", "bebek"] },
  { terms: ["saglik", "medikal", "maske", "ilk yardim", "tansiyon", "ates olcer", "eczane", "sargi", "bandaj", "tekerlekli sandalye", "nitril"], categories: ["saglik-medikal"] },
  /* Diğer */
  { terms: ["kirtasiye", "okul", "yazi"], sectors: ["Kırtasiye"] },
  { terms: ["ofis", "buro", "a4", "klasor", "toner", "zimba", "dosya", "beyaz tahta"], categories: ["ofis", "kagit-defter"] },
  { terms: ["kagit", "defter", "fotokopi", "ajanda"], categories: ["kagit-defter", "ofis"] },
  { terms: ["elektronik", "telefon", "sarj", "kulaklik", "powerbank"], sectors: ["Elektronik"] },
  { terms: ["elektrik", "led", "ampul", "priz", "kablo", "uzatma", "sigorta", "serit led"], categories: ["elektrik-aydinlatma", "elektronik-aksesuar"] },
  { terms: ["ambalaj", "koli", "kutu", "poset", "paketleme", "kargo", "streç"], sectors: ["Ambalaj"] },
  { terms: ["hirdavat", "nalbur", "alet", "vida", "matkap", "insaat", "yapi"], sectors: ["Yapı & Hırdavat"] },
  { terms: ["boya", "yapi malzemesi", "seramik", "fayans", "silikon", "alci", "musluk", "batarya", "tesisat", "boru", "yalitim"], categories: ["yapi-boya"] },
  { terms: ["oyuncak", "oyun", "puzzle", "pelus", "bebek oyuncak", "lego", "kutu oyunu"], categories: ["oyuncak"] },
  { terms: ["hediye", "hediyelik", "hediyelik esya", "hediye kutusu", "nazar", "suvenir"], categories: ["parti-hediyelik", "oyuncak"] },
  { terms: ["parti", "balon", "dogum gunu", "parti malzemesi", "susleme", "hobi"], categories: ["parti-hediyelik"] },
  { terms: ["pet", "pet shop", "kedi", "kopek", "mama", "kum", "akvaryum", "kus", "tasma"], categories: ["pet"] },
  { terms: ["oto", "araba", "arac", "otomotiv", "motor yagi", "silecek", "lastik", "paspas oto", "oto aksesuar", "yedek parca"], categories: ["otomotiv"] },
  { terms: ["bahce", "tarim", "tohum", "gubre", "fide", "fidan", "saksi", "hortum", "sera", "damla sulama", "ciftci"], categories: ["bahce-tarim"] },
  { terms: ["spor", "kamp", "cadir", "fitness", "dambil", "pilates", "yoga", "bisiklet", "futbol topu", "uyku tulumu", "termos", "olta", "outdoor"], categories: ["spor-outdoor"] },
  { terms: ["kafe", "kafeterya", "restoran", "lokanta", "horeca", "endustriyel mutfak", "semaver", "cay ocagi", "espresso"], categories: ["horeca"], expand: ["bardak", "cay", "kahve", "tabak", "pecete"] },
  { terms: ["yazlik", "yaz"], expand: ["yaz", "keten", "viskon"] },
  { terms: ["kislik", "kis"], expand: ["kis", "sardonlu", "triko", "yun", "mont"] },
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
    // İki kelimelik kavram ("ev tekstili", "ust giyim") önce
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
    // Sektör kavramları ("giyim", "elektronik") şemsiye terimdir: tüm sektörü kapsar
    g.direct = (g.phrase ? g.phrase.every((w) => headTerms.has(w)) : headTerms.has(tok)) && !(concepts ?? []).some((c) => c.sectors || c.umbrella);
    for (const c of concepts ?? []) {
      c.sectors?.forEach((s) => (g.sectors.add(s), conceptNames.add(s)));
      c.categories?.forEach((s) => g.categories.add(s));
      for (const e of c.expand ?? []) for (const t of analyze(e)) if (!g.terms.has(t)) g.terms.set(t, 0.7);
      // Kardeş terimler yalnızca saf eş anlamlı gruplarda (kategori kavramlarında "çorap" ≠ "pijama")
      if (!c.categories && !c.sectors) for (const t of c.terms) for (const a of analyze(t)) if (!g.terms.has(a)) g.terms.set(a, 0.8);
    }
    // Önek eşleşmesi (yazarken): "doma" → domates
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
