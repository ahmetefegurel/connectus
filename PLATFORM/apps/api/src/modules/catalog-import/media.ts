import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { FastifyInstance } from "fastify";

const here = path.dirname(fileURLToPath(import.meta.url));
const DIR = path.resolve(here, "../../../.data/media");

/** İçe aktarılan katalog görselleri: içerik özetiyle diske yazılır, /media/<ad>.jpg olarak sunulur */
export async function saveJpeg(bytes: Uint8Array): Promise<string> {
  await mkdir(DIR, { recursive: true });
  const name = `${createHash("sha1").update(bytes).digest("hex").slice(0, 20)}.jpg`;
  const file = path.join(DIR, name);
  if (!existsSync(file)) await writeFile(file, bytes);
  return name;
}

export async function mediaRoutes(app: FastifyInstance) {
  app.get("/media/:name", async (req, reply) => {
    const { name } = req.params as { name: string };
    if (!/^[a-f0-9]{20}\.jpg$/.test(name)) return reply.code(404).send();
    const file = path.join(DIR, name);
    if (!existsSync(file)) return reply.code(404).send();
    return reply.header("cache-control", "public, max-age=31536000, immutable").type("image/jpeg").send(await readFile(file));
  });
}
