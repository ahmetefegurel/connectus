import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
/** Geliştirme kolaylıkları yalnızca açıkça geliştirme/test ortamında: NODE_ENV unutulmuş bir sunucu (ör. "staging") güvenli tarafta kalır */
const isDev = !process.env.NODE_ENV || process.env.NODE_ENV === "development" || process.env.NODE_ENV === "test";

export const config = {
  databaseUrl: process.env.DATABASE_URL || undefined,
  pgliteDataDir: process.env.PGLITE_DIR || path.resolve(here, "../.data/pglite"),
  jwtSecret: process.env.JWT_SECRET || "dev-only-secret-change-me",
  port: Number(process.env.API_PORT || 4000),
  /** Mock PSP/kargo simülasyon uçları. Prod'da kapalı olmalı. */
  enableDevRoutes: process.env.ENABLE_DEV_ROUTES ? process.env.ENABLE_DEV_ROUTES === "true" : isDev,
  /** Tarayıcıdan API'yi çağırabilecek siteler (virgülle). Boşsa geliştirmede her köken, prod'da hiçbiri. */
  corsOrigins: (process.env.CORS_ORIGINS ?? "").split(",").map((s) => s.trim()).filter(Boolean),
  /** Ters vekil (nginx, yük dengeleyici) arkasında gerçek istemci IP'si için */
  trustProxy: process.env.TRUST_PROXY === "true",
  production: process.env.NODE_ENV === "production",
  /** Katalog içe aktarmada yerel/özel ağ adreslerine izin (yalnızca geliştirme; SSRF koruması) */
  importAllowPrivate: process.env.IMPORT_ALLOW_PRIVATE ? process.env.IMPORT_ALLOW_PRIVATE === "true" : isDev,
};

if (!isDev && config.jwtSecret === "dev-only-secret-change-me") {
  throw new Error("JWT_SECRET geliştirme dışı ortamda ayarlanmalı");
}
if (!isDev && config.jwtSecret.length < 32) throw new Error("JWT_SECRET en az 32 karakter olmalı");
// Ödeme simülasyonu ve hızlı girişler (admin/admin) gerçek ortamda asla açık olmamalı
if (config.production && (config.enableDevRoutes || config.importAllowPrivate)) {
  throw new Error("ENABLE_DEV_ROUTES / IMPORT_ALLOW_PRIVATE prod ortamında açılamaz");
}
