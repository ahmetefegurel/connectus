// Tek Postgres bağlantısı (ham SQL, ORM yok).
// Supabase shared pooler transaction modunda (port 6543) prepared statement yok → prepare: false.
import postgres from "postgres";

type Sql = postgres.Sql;
const g = globalThis as unknown as { __connectusSql?: Sql };

export function hasDb(): boolean {
  return Boolean(process.env.DATABASE_URL);
}

export function db(): Sql {
  if (!g.__connectusSql) {
    const url = process.env.DATABASE_URL;
    if (!url) throw new Error("DATABASE_URL ortam değişkeni eksik (.env.local)");
    const local = /localhost|127\.0\.0\.1|host=\//.test(url);
    g.__connectusSql = postgres(url, {
      prepare: false,
      max: 5,
      idle_timeout: 20,
      connect_timeout: 10,
      ssl: local ? false : "require",
      onnotice: () => {},
    });
  }
  return g.__connectusSql;
}

/** pgvector metin biçimi: [0.1,0.2,...] — sorguda ::vector ile cast edilir. */
export function toVector(v: number[]): string {
  return `[${v.join(",")}]`;
}
