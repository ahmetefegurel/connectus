import { buildApp } from "./app";
import { config } from "./config";
import { createDb } from "./db/client";
import { mockIntegrations } from "./integrations";
import { llmFromEnv } from "./modules/ai/llm";
import { seed } from "./seed-data";
import { seedDemoOrders } from "./seed-orders";

const { db } = await createDb({ url: config.databaseUrl, pgliteDataDir: config.pgliteDataDir });
if (!config.databaseUrl) {
  const r = await seed(db);
  if (r.seeded) {
    const o = await seedDemoOrders(db).catch((e) => (console.error("Demo siparişleri oluşturulamadı:", e), { orders: 0 }));
    console.log(`Demo verisi yüklendi: katalog + ${o.orders} örnek sipariş (bkz. README → Demo hesaplar)`);
  }
}
// TODO(Faz 1 PSP seçimi sonrası): mockIntegrations yerine gerçek PSP + kargo adaptörleri
const app = await buildApp({
  db,
  integrations: mockIntegrations(),
  jwtSecret: config.jwtSecret,
  enableDevRoutes: config.enableDevRoutes,
  logger: true,
  llm: llmFromEnv(),
});
await app.listen({ port: config.port, host: "0.0.0.0" });
