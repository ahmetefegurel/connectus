import { config } from "./config";
import { createDb } from "./db/client";
import { seed } from "./seed-data";

const { db, close } = await createDb({ url: config.databaseUrl, pgliteDataDir: config.pgliteDataDir });
console.log(await seed(db));
await close();
