import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));

export const config = {
  databaseUrl: process.env.DATABASE_URL || undefined,
  pgliteDataDir: process.env.PGLITE_DIR || path.resolve(here, "../.data/pglite"),
  jwtSecret: process.env.JWT_SECRET || "dev-only-secret-change-me",
  port: Number(process.env.API_PORT || 4000),
  /** Mock PSP/kargo simülasyon uçları. Prod'da kapalı olmalı. */
  enableDevRoutes: process.env.ENABLE_DEV_ROUTES ? process.env.ENABLE_DEV_ROUTES === "true" : process.env.NODE_ENV !== "production",
  /** Katalog içe aktarmada yerel/özel ağ adreslerine izin (yalnızca geliştirme; SSRF koruması) */
  importAllowPrivate: process.env.IMPORT_ALLOW_PRIVATE ? process.env.IMPORT_ALLOW_PRIVATE === "true" : process.env.NODE_ENV !== "production",
};

if (process.env.NODE_ENV === "production" && config.jwtSecret === "dev-only-secret-change-me") {
  throw new Error("JWT_SECRET prod ortamında ayarlanmalı");
}
