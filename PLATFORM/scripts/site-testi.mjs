// Popüler mobilya sitelerinde katalog aktarmayı dener (yalnızca okur, mağazaya ürün eklemez).
// Kullanım: API açıkken  npm run site-testi   ya da   npm run site-testi -- normod.com cilek.com
const API = process.env.API_URL ?? "http://localhost:4000";
const SITES = process.argv.slice(2).length
  ? process.argv.slice(2)
  : [
      "normod.com",
      "cilek.com",
      "okankoltuk.com",
      "bellona.com.tr",
      "dogtas.com",
      "kelebek.com",
      "alfemo.com",
      "vivense.com",
      "ikea.com.tr",
      "enzahome.com.tr",
      "istikbal.com.tr",
    ];

const login = await fetch(`${API}/auth/login`, {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({ email: "satici", password: "satici" }),
}).catch(() => null);
if (!login?.ok) {
  console.error(`API'ye ulaşılamadı (${API}). Önce ayrı terminalde: npm run dev:api`);
  process.exit(1);
}
const { token } = await login.json();
const ai = await fetch(`${API}/ai/status`).then((r) => r.json()).catch(() => ({}));
console.log(`Model: ${ai.enabled ? (ai.mock ? "test modu (Muse yok)" : `${ai.provider} · ${ai.model}`) : "yok (kurallı)"}\n`);

const rows = [];
for (const site of SITES) {
  const t = Date.now();
  process.stdout.write(`${site.padEnd(18)} … `);
  try {
    const r = await fetch(`${API}/seller/catalog-import/url`, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
      body: JSON.stringify({ url: site }),
      signal: AbortSignal.timeout(180_000),
    });
    const j = await r.json();
    const sec = ((Date.now() - t) / 1000).toFixed(0);
    if (!r.ok) {
      rows.push({ site, sonuç: "—", ürün: 0, fiyatlı: 0, görselli: 0, sn: sec, not: j.message ?? `HTTP ${r.status}` });
    } else {
      const items = j.items ?? [];
      rows.push({
        site,
        sonuç: "tamam",
        ürün: items.length,
        fiyatlı: items.filter((i) => i.price != null).length,
        görselli: items.filter((i) => i.imageUrl).length,
        sn: sec,
        not: `${j.method} · ör: ${items[0]?.title ?? ""}`.slice(0, 110),
      });
    }
  } catch (e) {
    rows.push({ site, sonuç: "—", ürün: 0, fiyatlı: 0, görselli: 0, sn: ((Date.now() - t) / 1000).toFixed(0), not: e.name === "TimeoutError" ? "zaman aşımı" : e.message });
  }
  const last = rows[rows.length - 1];
  console.log(`${last.ürün} ürün, ${last.fiyatlı} fiyatlı (${last.sn} sn)`);
}
console.log("");
console.table(rows);
