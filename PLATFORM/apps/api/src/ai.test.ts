import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "./app";
import { createDb, type DbHandle } from "./db/client";
import { mockIntegrations } from "./integrations";
import type { ChatRequest, ChatResponse, Llm } from "./modules/ai/llm";
import { hybridSearch, tokens } from "./modules/ai/search";
import { DEMO_ACCOUNTS, DEMO_PASSWORD, seed } from "./seed-data";

/**
 * Senaryolu sahte model: gerçek bir tool-calling modelinin yapacağı adımları taklit eder.
 * Ajan döngüsü, araç yürütme, yapılandırılmış çıktı doğrulama/onarım ve hata yolları burada sınanır.
 */
class ScriptedLlm implements Llm {
  providerName = "test";
  model = "scripted";
  visionModel = "scripted-vision";
  embeddingModel: string | null = null;
  requests: ChatRequest[] = [];
  constructor(private handler: (req: ChatRequest, n: number) => ChatResponse) {}
  async chat(req: ChatRequest) {
    this.requests.push(req);
    return this.handler(req, this.requests.length);
  }
  async embed() {
    return null;
  }
}

const call = (name: string, args: unknown, id = name) => ({ id, type: "function" as const, function: { name, arguments: JSON.stringify(args) } });
const text = (content: string): ChatResponse => ({ content, toolCalls: [] });
const tools = (...c: ReturnType<typeof call>[]): ChatResponse => ({ content: null, toolCalls: c });
const lastTool = (req: ChatRequest) => {
  const m = [...req.messages].reverse().find((x) => x.role === "tool");
  return m && m.role === "tool" ? JSON.parse(m.content) : null;
};

let handle: DbHandle;
let llm: ScriptedLlm;
let app: FastifyInstance;
let handler: (req: ChatRequest, n: number) => ChatResponse = () => text("");
const tok: Record<string, string> = {};

async function req(method: "GET" | "POST", url: string, who?: string, payload?: unknown) {
  const r = await app.inject({ method, url, payload: payload as object, headers: who ? { authorization: `Bearer ${tok[who]}` } : {} });
  return { status: r.statusCode, body: r.json() as any };
}

beforeAll(async () => {
  handle = await createDb();
  await seed(handle.db);
  llm = new ScriptedLlm((r, n) => handler(r, n));
  app = await buildApp({ db: handle.db, integrations: mockIntegrations(), jwtSecret: "t", llm });
  for (const [k, email] of [["buyer", DEMO_ACCOUNTS.buyer], ["s1", DEMO_ACCOUNTS.seller1]] as const) {
    tok[k] = (await req("POST", "/auth/login", undefined, { email, password: DEMO_PASSWORD })).body.token;
  }
}, 60_000);

afterAll(async () => {
  await app.close();
  await handle.close();
});

describe("retrieval", () => {
  it("Türkçe ekleri ayıklayıp anahtar kelimeyle bulur, bütçe ve üretici filtresi uygular", async () => {
    expect(tokens("Elbiseler viskonlu")).toEqual(["elbise", "viskon"]);
    const hits = await hybridSearch(handle.db, null, { query: "gürgen sandalye" });
    expect(hits.slice(0, 3).some((h) => h.doc.title.includes("Gürgen Sandalye"))).toBe(true);
    const cheap = await hybridSearch(handle.db, null, { query: "vida", maxUnitPrice: 10_000 });
    expect(cheap.length).toBeGreaterThan(0);
    expect(cheap.every((h) => Math.min(...h.doc.tiers.map((t) => t.unitPrice)) <= 10_000)).toBe(true);
    const mfr = await hybridSearch(handle.db, null, { query: "ofis koltuğu", manufacturerOnly: true });
    expect(mfr.every((h) => h.doc.seller.manufacturerBadge)).toBe(true);
  });
});

describe("AI tedarik ajanı (tool calling)", () => {
  it("ara → detay → hatalı fiyat → düzelt → sepet öner döngüsünü yürütür; fiyatı motor hesaplar", async () => {
    let productId = "";
    handler = (r, n) => {
      if (n === 1) return tools(call("search_products", { query: "döşemeli gürgen sandalye", max_unit_price_tl: 2000, manufacturer_only: true }));
      if (n === 2) {
        const hits = lastTool(r);
        productId = hits.find((h: any) => h.title.includes("Gürgen Sandalye")).product_id;
        return tools(call("get_product", { product_id: productId }));
      }
      if (n === 3) return tools(call("quote", { items: [{ product_id: productId, color: "Ceviz", packs: 1 }] })); // MOQ altı
      if (n === 4) {
        const q = lastTool(r);
        expect(q.errors[0].error).toContain("Minimum");
        return tools(call("quote", { items: [{ product_id: productId, color: "Ceviz", packs: 10 }, { product_id: productId, color: "Beyaz", packs: 10 }] }));
      }
      if (n === 5) return tools(call("propose_cart", { items: [{ product_id: productId, color: "Ceviz", packs: 10 }, { product_id: productId, color: "Beyaz", packs: 10 }], rationale: "5+ koli kademesi" }));
      return text("Demir Ahşap'tan 40 adet öneriyorum.");
    };
    llm.requests = [];
    const r = await req("POST", "/ai/agent", "buyer", { messages: [{ role: "user", content: "40 adet döşemeli ahşap sandalye, adet 2000 TL altı, üretici olsun" }] });
    expect(r.status).toBe(200);
    expect(r.body.steps.map((s: any) => s.tool)).toEqual(["search_products", "get_product", "quote", "quote", "propose_cart"]);
    expect(r.body.cart.items).toHaveLength(2);
    // 10 koli × 2 adet × ₺1.850 + %20 KDV = ₺44.400 / renk
    expect(r.body.cart.items[0].gross).toBe(4_440_000);
    expect(r.body.cart.totalGross).toBe(8_880_000);
    expect(r.body.cart.items[0].variantId).toBeTruthy();
    expect(r.body.reply).toContain("Demir");
    // araçlar modele gerçekten gönderildi
    expect(llm.requests[0]!.tools!.map((t) => t.function.name)).toContain("quote");
  });

  it("satıcı ajanı kullanamaz, model yoksa 503", async () => {
    expect((await req("POST", "/ai/agent", "s1", { messages: [{ role: "user", content: "x" }] })).status).toBe(403);
    const bare = await buildApp({ db: handle.db, integrations: mockIntegrations(), jwtSecret: "t" });
    const r = await bare.inject({ method: "POST", url: "/ai/agent", headers: { authorization: `Bearer ${tok.buyer}` }, payload: { messages: [{ role: "user", content: "x" }] } });
    expect(r.statusCode).toBe(503);
    await bare.close();
  });
});

describe("Fotoğraftan ürün ilanı (structured output + vision)", () => {
  const img = "data:image/jpeg;base64,/9j/4AAQSkZJRgABAQ==";
  it("vision modeline görseli gönderir, geçersiz JSON'u onartır, kategori ve fiyat aralığını ekler", async () => {
    handler = (_r, n) =>
      n === 1
        ? text('{"title": 5}') // şemaya uymayan ilk cevap → onarım istenmeli
        : text(
            JSON.stringify({
              isProduct: true,
              categorySlug: "masa-sandalye",
              title: "Masif Ahşap Sandalye, Döşemeli Oturak",
              description: "Ahşap iskelet, kumaş döşeme.",
              attributes: { İskelet: "Ahşap", Döşeme: "Kumaş" },
              colors: ["Ceviz"],
              packType: "KOLI",
              assortment: [],
              unit: "adet",
              packName: "koli",
              piecesPerPack: 2,
              confidence: 0.82,
              warnings: ["Ağaç türü görselden kesin anlaşılmıyor"],
            }),
          );
    llm.requests = [];
    const r = await req("POST", "/ai/listing-draft", "s1", { image: img });
    expect(r.status).toBe(200);
    expect(llm.requests[0]!.vision).toBe(true);
    const userMsg = llm.requests[0]!.messages.find((m) => m.role === "user")!;
    expect(JSON.stringify(userMsg.content)).toContain("image_url");
    expect(llm.requests).toHaveLength(2); // onarım turu
    expect(r.body.draft.categoryId).toBeTruthy();
    expect(r.body.priceHint.basedOn).toBeGreaterThan(0);
  });

  it("görsel olmayan veriyi ve alıcıyı reddeder", async () => {
    expect((await req("POST", "/ai/listing-draft", "s1", { image: "http://x/y.jpg" })).status).toBe(400);
    expect((await req("POST", "/ai/listing-draft", "buyer", { image: img })).status).toBe(403);
  });
});

describe("Mesaj asistanı ve örtük kaçak tespiti", () => {
  let convId = "";
  it("regex'in kaçırdığı örtük platform dışı girişimi model yakalar ve uyarır", async () => {
    const products = (await req("GET", `/products?q=${encodeURIComponent("gürgen sandalye")}`)).body.items;
    const chair = products.find((p: any) => p.title.includes("Gürgen Sandalye"));
    const conv = await req("POST", "/conversations", "buyer", { sellerOrgId: chair.seller.id, productId: chair.id });
    convId = conv.body.id;
    handler = (r) => {
      const msg = JSON.stringify(r.messages.filter((m) => m.role === "user"));
      return msg.includes("elden")
        ? text('{"offPlatformIntent": true, "confidence": 0.9, "reason": "elden ödeme teklifi"}')
        : text('{"offPlatformIntent": false, "confidence": 0.95, "reason": "normal ürün sorusu"}');
    };
    const normal = await req("POST", `/conversations/${convId}/messages`, "buyer", { body: "30 koli alırsam fiyat ne olur?" });
    expect(normal.body.warning).toBeUndefined();
    const sneaky = await req("POST", `/conversations/${convId}/messages`, "buyer", { body: "Akşam dükkana geleyim, elden hallederiz komisyon olmasın" });
    expect(sneaky.body.warning).toContain("elden ödeme");
  });

  it("satıcıya katalog verisiyle cevap taslağı önerir", async () => {
    handler = (r) => {
      const sys = r.messages[0]!.content as string;
      expect(sys).toContain("25+ paket");
      return text('{"reply":"30 koli alımda adet fiyatı ₺1.690 olur.","intent":"BULK_DISCOUNT","facts_used":["25+ paket: ₺1.690"]}');
    };
    const r = await req("POST", `/ai/conversations/${convId}/suggest-reply`, "s1");
    expect(r.status).toBe(200);
    expect(r.body.intent).toBe("BULK_DISCOUNT");
  });
});

describe("Test modu (AI_PROVIDER=mock)", () => {
  it("gerçek model olmadan ajan sepet önerir, ilan taslağı ve kaçak uyarısı çalışır", async () => {
    const { llmFromEnv } = await import("./modules/ai/llm");
    const mock = llmFromEnv({ AI_PROVIDER: "mock" } as NodeJS.ProcessEnv)!;
    const m = await buildApp({ db: handle.db, integrations: mockIntegrations(), jwtSecret: "t", llm: mock });
    const h = { authorization: `Bearer ${tok.buyer}` };
    const status = (await m.inject({ method: "GET", url: "/ai/status" })).json();
    expect(status.mock).toBe(true);
    const r = await m.inject({ method: "POST", url: "/ai/agent", headers: h, payload: { messages: [{ role: "user", content: "40 adet döşemeli ahşap sandalye, adet 2000 TL altı, üretici olsun" }] } });
    const body = r.json();
    expect(body.steps.map((s: any) => s.tool)).toEqual(["search_products", "get_product", "quote", "propose_cart"]);
    expect(body.cart.items.reduce((s: number, i: any) => s + i.pieces, 0)).toBeGreaterThanOrEqual(40);
    const d = await m.inject({ method: "POST", url: "/ai/listing-draft", headers: { authorization: `Bearer ${tok.s1}` }, payload: { image: "data:image/jpeg;base64,/9j/4AAQ", hint: "frenli menteşe" } });
    expect(d.json().draft.categorySlug).toBe("mobilya-aksesuar");
    await m.close();
  });
});
