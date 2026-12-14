import { buildApp } from "./app";
import { config } from "./config";
import { createDb } from "./db/client";
import { mockIntegrations, type Integrations } from "./integrations";
import { CamaraOperatorSignals } from "./integrations/camara";
import { applyIntegrationProfile } from "./integrations/profile";
import { runVadeCollections } from "./modules/vade/plans";
import { demoOperatorLines } from "./modules/operator/demo-lines";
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
// Ödeme, finansman ve bildirim adaptörleri ENTEGRASYON_PROFILI ile seçilir (varsayılan: Paycell + Financell + BiP simülasyonu).
// Kargo ve mükellef sorgusu hâlâ sahte; gerçekleri aynı arayüzle değiştirilir.
const integrations: Integrations = applyIntegrationProfile(mockIntegrations(demoOperatorLines()), { production: config.production });
console.log(`Entegrasyonlar: ödeme ${integrations.psp.label}, finansman ${integrations.financing.label}, bildirim ${integrations.notifier.label}`);
// Operatör ağ geçidi (Open Gateway / CAMARA) tanımlıysa gerçek SIM değişikliği ve hat sahibi sinyali; yoksa demo hatları
if (process.env.OPERATOR_API_BASE) {
  const token = process.env.OPERATOR_API_TOKEN ?? "";
  integrations.operator = new CamaraOperatorSignals({ baseUrl: process.env.OPERATOR_API_BASE, getToken: async () => token });
  console.log(`Operatör sinyali: ${process.env.OPERATOR_API_BASE}`);
}
const { db } = await createDb({ url: config.databaseUrl, pgliteDataDir: config.pgliteDataDir });
if (!config.databaseUrl) {
  const r = await seed(db);
  if (r.seeded) {
    const o = await seedDemoOrders(db, integrations).catch((e) => (console.error("Demo siparişleri oluşturulamadı:", e), { orders: 0 }));
    console.log(`Demo verisi yüklendi: katalog + ${o.orders} örnek sipariş (bkz. README → Demo hesaplar)`);
  }
  const photosUpdated = await syncCatalogPhotos(db);
  if (photosUpdated) console.log(`Ürün fotoğrafları güncellendi: ${photosUpdated} ürün`);
}
const app = await buildApp({
  db,
  integrations,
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

// Vadeli alım hatırlatma ve gecikme takibi: açılışta ve saatte bir (tek süreçli kurulum; çok süreçte cron betiği kullanılır)
const vadeJob = () => runVadeCollections(app.ctx).catch((e) => app.log.error(e, "vade işi"));
await vadeJob();
setInterval(vadeJob, 60 * 60 * 1000).unref();
