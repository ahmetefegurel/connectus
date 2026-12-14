import { buildApp } from "./app";
import { config } from "./config";
import { createDb } from "./db/client";
import { mockIntegrations } from "./integrations";
import { llmFromEnv } from "./modules/ai/llm";
import { seed, syncCatalogPhotos } from "./seed-data";
import { seedDemoOrders } from "./seed-orders";

// Gömülü demo veritabanı eski sürüm demo verisiyle (ör. tekstil/gıda kataloğu) doluysa bir kez sıfırlanır.
const SEED_VERSION = "mobilya-hirdavat-2"; // 2: belge sahteciliği demosu
if (!config.databaseUrl) {
  const { existsSync, readFileSync, rmSync, mkdirSync, writeFileSync } = await import("node:fs");
  const path = await import("node:path");
  const marker = path.join(path.dirname(config.pgliteDataDir), "seed-version");
  const current = existsSync(marker) ? readFileSync(marker, "utf8").trim() : null;
  if (current !== SEED_VERSION) {
    if (existsSync(config.pgliteDataDir)) {
      console.log("Eski demo verisi bulundu; mobilya ve hırdavat kataloğuyla yeniden yükleniyor…");
      rmSync(config.pgliteDataDir, { recursive: true, force: true });
    }
    mkdirSync(path.dirname(config.pgliteDataDir), { recursive: true });
    writeFileSync(marker, SEED_VERSION);
  }
}
const { db } = await createDb({ url: config.databaseUrl, pgliteDataDir: config.pgliteDataDir });
if (!config.databaseUrl) {
  const r = await seed(db);
  if (r.seeded) {
    const o = await seedDemoOrders(db).catch((e) => (console.error("Demo siparişleri oluşturulamadı:", e), { orders: 0 }));
    console.log(`Demo verisi yüklendi: katalog + ${o.orders} örnek sipariş (bkz. README → Demo hesaplar)`);
  }
  const photosUpdated = await syncCatalogPhotos(db);
  if (photosUpdated) console.log(`Ürün fotoğrafları güncellendi: ${photosUpdated} ürün`);
}
// TODO(Faz 1 PSP seçimi sonrası): mockIntegrations yerine gerçek PSP + kargo adaptörleri
const app = await buildApp({
  db,
  integrations: mockIntegrations(),
  jwtSecret: config.jwtSecret,
  enableDevRoutes: config.enableDevRoutes,
  logger: true,
  llm: llmFromEnv(),
  rateLimit: true,
  production: config.production,
  corsOrigins: config.corsOrigins,
  trustProxy: config.trustProxy,
});
await app.listen({ port: config.port, host: "0.0.0.0" });
