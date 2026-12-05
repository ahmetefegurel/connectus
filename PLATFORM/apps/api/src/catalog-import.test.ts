import http from "node:http";
import type { AddressInfo } from "node:net";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "./app";
import { createDb, type DbHandle } from "./db/client";
import { mockIntegrations } from "./integrations";
import { MockLlm } from "./modules/ai/mock-llm";
import { extractFromHtml, parsePack, parsePrice, parseTextCatalog, rowsToProducts } from "./modules/catalog-import/parse";
import { DEMO_ACCOUNTS, DEMO_PASSWORD, seed } from "./seed-data";

describe("ayrıştırıcılar", () => {
  it("Türkçe fiyat biçimleri", () => {
    expect(parsePrice("1.250,00 TL")).toBe(125_000);
    expect(parsePrice("₺45,90")).toBe(4_590);
    expect(parsePrice("45.90")).toBe(4_590);
    expect(parsePrice("1,250")).toBe(125_000);
    expect(parsePrice("1250 TL")).toBe(125_000);
    expect(parsePrice(12.5)).toBe(1_250);
    expect(parsePrice("fiyat sorunuz")).toBeNull();
  });

  it("paket yapısı", () => {
    expect(parsePack("Pamuklu Havlu 50x90", "Koli 24")).toMatchObject({ packType: "KOLI", piecesPerPack: 24, packName: "koli" });
    expect(parsePack("Kurşun Kalem 12'li Kutu")).toMatchObject({ piecesPerPack: 12 });
    expect(parsePack("Viskon Elbise S-XL seri")).toMatchObject({ packType: "SERI", assortment: { S: 1, M: 2, L: 2, XL: 1 } });
    expect(parsePack("Kuru Fasulye 25 kg Çuval")).toMatchObject({ unit: "kg", piecesPerPack: 25, packName: "çuval" });
  });

  it("Excel başlıkları otomatik eşleşir", () => {
    const { products, mapping } = rowsToProducts(
      ["Stok Kodu", "Ürün Adı", "Birim Fiyat", "Stok", "Koli İçi"],
      [
        ["HV-01", "Pamuklu El Havlusu 50x90", "45,90", 480, "Koli 24"],
        ["", "", "", "", ""],
      ],
    );
    expect(mapping).toMatchObject({ sku: "Stok Kodu", title: "Ürün Adı", price: "Birim Fiyat", stock: "Stok", packText: "Koli İçi" });
    expect(products).toHaveLength(1);
    expect(products[0]).toMatchObject({ sku: "HV-01", price: 4_590, stock: 480 });
  });

  it("fiyat listesi metni", () => {
    const list = parseTextCatalog("DEMİR TEKSTİL 2026 FİYAT LİSTESİ\n1. Basic Penye Tişört ......... 89,90 TL\nKadın Tayt (S-XL seri)\n₺145,00\nTel: 0212");
    expect(list.map((p) => p.title)).toEqual(["Basic Penye Tişört", "Kadın Tayt (S-XL seri)"]);
    expect(list[1]!.price).toBe(14_500);
  });

  it("JSON-LD ürün listesi", () => {
    const html = `<script type="application/ld+json">{"@context":"https://schema.org","@type":"ItemList","itemListElement":[
      {"@type":"ListItem","item":{"@type":"Product","name":"Çelik Tencere Seti 7 Parça","image":"/i/t.jpg","sku":"TS7","offers":{"@type":"Offer","price":"1450.00","priceCurrency":"TRY"}}},
      {"@type":"ListItem","item":{"@type":"Product","name":"Porselen Yemek Tabağı 6'lı","offers":{"price":320}}}]}</script>`;
    const r = extractFromHtml(html, "https://ornek.test/kategori");
    expect(r.method).toBe("JSON-LD");
    expect(r.products[0]).toMatchObject({ title: "Çelik Tencere Seti 7 Parça", price: 145_000, sku: "TS7", imageUrl: "https://ornek.test/i/t.jpg" });
  });
});

describe("uçlar", () => {
  let handle: DbHandle;
  let app: FastifyInstance;
  let server: http.Server;
  let base = "";
  let token = "";
  const call = async (url: string, payload?: unknown, method: "GET" | "POST" = "POST") => {
    const res = await app.inject({ method, url, payload: payload as object | undefined, headers: { authorization: `Bearer ${token}` } });
    return { status: res.statusCode, body: res.json() as any };
  };

  beforeAll(async () => {
    handle = await createDb();
    await seed(handle.db);
    app = await buildApp({ db: handle.db, integrations: mockIntegrations(), jwtSecret: "t", llm: new MockLlm() });
    token = (await app.inject({ method: "POST", url: "/auth/login", payload: { email: DEMO_ACCOUNTS.seller1, password: DEMO_PASSWORD } })).json().token;
    server = http
      .createServer((req, res) => {
        if (req.url === "/liste") {
          res.setHeader("content-type", "text/html; charset=utf-8");
          return res.end(`<html><body><a href="/urun/a">a</a><a href="/urun/b">b</a></body></html>`);
        }
        const name = req.url === "/urun/a" ? "Masif Sandalye Döşemeli Koli 2" : "Frenli Mobilya Menteşesi Kutu 100";
        res.setHeader("content-type", "text/html; charset=utf-8");
        res.end(`<script type="application/ld+json">{"@type":"Product","name":"${name}","offers":{"price":"249,90"}}</script>`);
      })
      .listen(0);
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  }, 90_000);
  afterAll(async () => {
    server.close();
    await app.close();
    await handle.close();
  });

  it("web sitesi: liste sayfasından ürün sayfalarını gezip eşleştirir", async () => {
    const r = await call("/seller/catalog-import/url", { url: `${base}/liste` });
    expect(r.status).toBe(200);
    expect(r.body.items).toHaveLength(2);
    const chair = r.body.items.find((i: any) => /Sandalye/.test(i.title));
    expect(chair).toMatchObject({ packType: "KOLI", piecesPerPack: 2, price: 24_990, vatIncluded: true });
    expect(chair.categoryName).toMatch(/Sandalye|Masa/);
    expect(chair.duplicateOf).not.toBeNull(); // Demir'de zaten masif döşemeli sandalye var
    expect(chair.market).not.toBeNull();
  });

  it("dosya: metin fiyat listesi test modelinden geçer; tablo satırları eşleşir", async () => {
    const txt = Buffer.from("Kurbağacık Anahtar 10 inç ..... 185,00 TL\nTornavida Takımı Koli 6 ..... 640 TL\n").toString("base64");
    const f = await call("/seller/catalog-import/file", { name: "liste.txt", data: `data:text/plain;base64,${txt}` });
    expect(f.status).toBe(200);
    expect(f.body.items.map((i: any) => i.title)).toEqual(["Kurbağacık Anahtar 10 inç", "Tornavida Takımı Koli 6"]);
    expect(f.body.items[1]).toMatchObject({ piecesPerPack: 6, price: 64_000 });

    const rows = await call("/seller/catalog-import/rows", { headers: ["Ürün", "Fiyat"], rows: [["Ahşap Sandalye Minderi 3'lü", "79,90"]] });
    expect(rows.status).toBe(200);
    expect(rows.body.items[0]).toMatchObject({ piecesPerPack: 3, price: 7_990 });
    expect(rows.body.items[0].categoryId).toBeTruthy();
  });

  it("toplu yayın: paket sınırını aşanlar taslak olur, kademe önerisi uygulanır", async () => {
    const preview = await call("/seller/catalog-import/rows", {
      headers: ["Ürün Adı", "Fiyat"],
      rows: Array.from({ length: 30 }, (_, i) => [`İçe Aktarım Deneme Sandalye Model ${i + 1}`, "100"]),
    });
    const items = preview.body.items.map((d: any) => ({ ...d, categoryId: d.categoryId, description: undefined, imageUrl: undefined }));
    const r = await call("/seller/catalog-import/publish", { items, publish: true });
    expect(r.status).toBe(200);
    expect(r.body.created).toBe(30);
    expect(r.body.active + r.body.draft).toBe(30);
    const mine = await call("/seller/products", undefined, "GET");
    const one = mine.body.find((p: any) => p.title === "İçe Aktarım Deneme Sandalye Model 1");
    expect(one).toBeTruthy();
    expect(one.tiers.map((t: any) => t.unitPrice)).toEqual([10_000, 9_600, 9_200]);
  });

  it("SSRF: yalnızca http/https", async () => {
    expect((await call("/seller/catalog-import/url", { url: "file:///etc/passwd" })).status).toBe(400);
  });
});
