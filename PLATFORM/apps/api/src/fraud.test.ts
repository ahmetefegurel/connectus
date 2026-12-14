import { readFileSync } from "node:fs";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "./app";
import { createDb, type DbHandle } from "./db/client";
import { mockIntegrations } from "./integrations";
import { editingSoftware, fraudRules, knownIssuer, normDocNo } from "./modules/docs/fraud";
import { DEMO_ACCOUNTS, DEMO_PASSWORD, seed } from "./seed-data";

const today = new Date("2026-12-14T00:00:00Z");
const doc = (extract: Record<string, unknown>, software: string | null = null, docType = "ISO_9001") => ({
  id: "d1",
  orgId: "o1",
  sha256: "x",
  docType,
  extract: { docType, documentNo: "ISO-26-0412", issuer: "TÜV SÜD", validUntil: "2028-06-01", ...extract },
  consistency: { forensics: { software } },
  createdAt: today,
});
const none = { sameFile: [], sameNumber: [], earlier: false };

describe("belge sahteciliği kuralları", () => {
  it("temiz belge: bilinen kuruluş, olağan süre, iz yok, tekrar yok", () => {
    const r = fraudRules(doc({}), none, today);
    expect(r.level).toBe("temiz");
    expect(r.rules.every((x) => x.status === "gecti")).toBe(true);
  });

  it("başka firmada daha önce yüklenmiş aynı dosya ya da numara: yüksek şüphe; ilk yükleyene yalnızca uyarı", () => {
    expect(fraudRules(doc({}), { sameFile: ["o2"], sameNumber: [], earlier: true }, today).level).toBe("yuksek");
    expect(fraudRules(doc({}), { sameFile: ["o2"], sameNumber: [], earlier: false }, today).level).toBe("supheli");
    const r = fraudRules(doc({}), { sameFile: [], sameNumber: ["o2", "o3"], earlier: true }, today);
    expect(r.level).toBe("yuksek");
    expect(r.rules.find((x) => x.key === "ayni_numara")!.detail).toMatch(/2 başka firmada/);
    expect(r.peers.sameNumber).toEqual(["o2", "o3"]);
  });

  it("tanınmayan kuruluş, olağandışı uzun süre ve düzenleme izi: incelenmeli", () => {
    expect(fraudRules(doc({ issuer: "Global Kalite Belgelendirme Ltd." }), none, today).level).toBe("supheli");
    const long = fraudRules(doc({ validUntil: "2033-01-01" }), none, today);
    expect(long.level).toBe("supheli");
    expect(long.rules.find((x) => x.key === "sure")!.detail).toMatch(/en fazla 3 yıl/);
    expect(fraudRules(doc({}, "Adobe Photoshop"), none, today).rules.find((x) => x.key === "duzenleme")!.status).toBe("uyari");
  });

  it("yardımcılar", () => {
    expect(normDocNo("CE 2026-4285")).toBe(normDocNo("ce-2026/4285"));
    expect(normDocNo("12")).toBeNull();
    expect(knownIssuer("Bureau Veritas Türkiye")).toBe("Bureau Veritas");
    expect(knownIssuer("İnegöl TSO")).toBe("Ticaret/Sanayi Odası");
    expect(knownIssuer("ISO 9001 Belge Merkezi")).toBeNull();
    expect(editingSoftware(Buffer.from("\x89PNG....tEXtSoftware\0Adobe Photoshop 25.0"))).toBe("Adobe Photoshop");
    expect(editingSoftware(Buffer.from("\xff\xd8\xff\xe1 Exif Canon EOS"))).toBeNull();
  });
});

let handle: DbHandle;
let app: FastifyInstance;
const tok: Record<string, string> = {};
async function call(method: "GET" | "POST", url: string, who?: string, payload?: unknown) {
  const res = await app.inject({ method, url, payload: payload as object | undefined, headers: who ? { authorization: `Bearer ${tok[who]}` } : {} });
  return { status: res.statusCode, body: res.json() as any };
}
const png = (name: string) => `data:image/png;base64,${readFileSync(new URL(`../../web/public/ornek-belgeler/${name}`, import.meta.url)).toString("base64")}`;

describe("belge sahteciliği uçtan uca", () => {
  beforeAll(async () => {
    handle = await createDb();
    await seed(handle.db);
    app = await buildApp({ db: handle.db, integrations: mockIntegrations(), jwtSecret: "t", llm: null });
    for (const [k, email] of [
      ["ops", DEMO_ACCOUNTS.admin],
      ["ayse", DEMO_ACCOUNTS.seller3],
      ["s1", DEMO_ACCOUNTS.seller1],
      ["kilit", "istanbul-kilit@tedarikhub.test"],
    ] as const)
      tok[k] = (await call("POST", "/auth/login", undefined, { email, password: DEMO_PASSWORD })).body.token;
  }, 90_000);
  afterAll(async () => {
    await app.close();
    await handle.close();
  });

  it("demo: kopya numaralı CE belgesi tutarlı görünse de doğrulanmış sayılmaz", async () => {
    const docs = await call("GET", "/seller/ai-documents", "kilit");
    const ce = docs.body.find((d: any) => d.docType === "CE");
    expect(ce.consistency.verdict).toBe("tutarli");
    expect(ce.fraud.level).toBe("yuksek");
    expect(ce.fraud.peers).toBeUndefined(); // satıcı diğer firmayı görmez
    const cap = await call("GET", "/seller/capability", "kilit");
    expect(cap.body.trust.verifiedDocs).not.toContain("CE");
    expect(cap.body.trust.verifiedDocs).toContain("TSE");
    expect(cap.body.trust.docs.find((d: any) => d.docType === "CE").fraud).toBe("yuksek");
  });

  it("aynı dosyayı sonradan başka firma yüklerse o yüksek şüpheli, ilk yükleyen incelenmeli olur; operasyon kuyruğu firmaları görür", async () => {
    const own = await call("POST", "/seller/ai-documents", "ayse", { fileName: "1-e1-belgesi-ozturk.png", dataUrl: png("1-e1-belgesi-ozturk.png") });
    expect(own.status).toBe(201);
    expect(own.body.document.fraud.level).not.toBe("yuksek");
    const copy = await call("POST", "/seller/ai-documents", "s1", { fileName: "e1.png", dataUrl: png("1-e1-belgesi-ozturk.png") });
    expect(copy.body.document.fraud.level).toBe("yuksek");
    expect(copy.body.document.fraud.rules.find((r: any) => r.key === "ayni_dosya").status).toBe("kaldi");
    const again = await call("GET", "/seller/ai-documents", "ayse");
    expect(again.body.find((d: any) => d.fileName === "1-e1-belgesi-ozturk.png").fraud.level).toBe("supheli");

    const q = await call("GET", "/admin/doc-fraud", "ops");
    expect(q.status).toBe(200);
    expect(q.body.flagged[0].fraud.level).toBe("yuksek");
    const kilitCe = q.body.flagged.find((d: any) => d.docType === "CE" && d.fraud.level === "yuksek");
    expect(kilitCe.sharedWith).toEqual(["Konya Bağlantı Elemanları San. A.Ş."]);
    expect((await call("GET", "/admin/doc-fraud", "ayse")).status).toBe(403);
  });
});
