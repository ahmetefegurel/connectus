import path from "node:path";
import { fileURLToPath } from "node:url";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import * as schema from "./schema";

export type Schema = typeof schema;

export type Db = PgDatabase<PgQueryResultHKT, Schema>;

const MIGRATIONS_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../drizzle");

export interface DbHandle {
  db: Db;
  close: () => Promise<void>;
}

/**
 * - DATABASE_URL varsa: node-postgres (staging/prod)
 * - yoksa: PGlite (gömülü Postgres). dataDir verilmezse bellek içi (testler).
 */
export async function createDb(opts: { url?: string; pgliteDataDir?: string } = {}): Promise<DbHandle> {
  if (opts.url) {
    const { Pool } = await import("pg");
    const { drizzle } = await import("drizzle-orm/node-postgres");
    const { migrate } = await import("drizzle-orm/node-postgres/migrator");
    const pool = new Pool({ connectionString: opts.url });
    const db = drizzle(pool, { schema });
    await migrate(db, { migrationsFolder: MIGRATIONS_DIR });
    return { db: db as unknown as Db, close: () => pool.end() };
  }
  const { PGlite } = await import("@electric-sql/pglite");
  const { drizzle } = await import("drizzle-orm/pglite");
  const { migrate } = await import("drizzle-orm/pglite/migrator");
  if (opts.pgliteDataDir) {
    const { mkdirSync } = await import("node:fs");
    mkdirSync(path.dirname(opts.pgliteDataDir), { recursive: true });
  }
  const client = new PGlite(opts.pgliteDataDir);
  const db = drizzle(client, { schema });
  await migrate(db, { migrationsFolder: MIGRATIONS_DIR });
  return { db: db as unknown as Db, close: () => client.close() };
}
