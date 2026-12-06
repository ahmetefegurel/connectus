import type { FastifyInstance, FastifyRequest } from "fastify";

/**
 * Uygulama geneli güvenlik katmanı (OWASP ASVS V3/V13/V14, OWASP API Top 10 API4: kaynak tüketimi):
 * - güvenlik başlıkları (her yanıtta)
 * - istek sınırlama: kaba kuvvet giriş denemesi, toplu hesap açma, ücretli yapay zekâ çağrılarının kötüye kullanımı
 *
 * Sınırlayıcı bellek içidir (tek süreç). Birden fazla sunucuya geçilince aynı arayüzle Redis'e taşınır.
 */

interface Rule {
  /** Kural adı (sayaç anahtarının parçası) */
  name: string;
  /** İstek bu kurala giriyor mu */
  match: (req: FastifyRequest) => boolean;
  /** Pencere başına izin verilen istek */
  max: number;
  windowMs: number;
  /** Sayaç kime göre tutulur: IP ya da (varsa) oturumdaki kullanıcı */
  by: "ip" | "user";
}

const MIN = 60_000;
const path = (req: FastifyRequest) => req.url.split("?")[0] ?? "";
const isPost = (req: FastifyRequest) => req.method === "POST";

/** Modele giden (ücretli) uçlar: AI, eşleştirme, belge okuma, katalog aktarma, fotoğraftan ilan */
const AI_PATHS = /^\/(ai\/|karne\/eslestir|seller\/ai|seller\/catalog-import\/(file|url)|seller\/profile-assistant)/;

export const RATE_RULES: Rule[] = [
  { name: "login", match: (r) => isPost(r) && path(r) === "/auth/login", max: 10, windowMs: MIN, by: "ip" },
  { name: "register", match: (r) => isPost(r) && path(r) === "/auth/register", max: 5, windowMs: 10 * MIN, by: "ip" },
  // Teslim PIN'i kısa bir sayı: deneme yanılmayla bulunup ödemenin serbest bırakılmasını engelle
  { name: "pin", match: (r) => isPost(r) && /^\/seller\/orders\/[^/]+\/deliver-with-pin$/.test(path(r)), max: 5, windowMs: 15 * MIN, by: "user" },
  { name: "ai", match: (r) => isPost(r) && AI_PATHS.test(path(r)), max: 30, windowMs: MIN, by: "user" },
  { name: "global", match: () => true, max: 600, windowMs: MIN, by: "ip" },
];

export class RateLimiter {
  private hits = new Map<string, { count: number; resetAt: number }>();
  constructor(private now: () => number = Date.now) {}

  /** İzin verildiyse null, aşıldıysa kaç saniye sonra tekrar denenebileceği */
  hit(key: string, max: number, windowMs: number): number | null {
    const t = this.now();
    const cur = this.hits.get(key);
    if (!cur || cur.resetAt <= t) {
      this.hits.set(key, { count: 1, resetAt: t + windowMs });
      if (this.hits.size > 50_000) this.sweep(t);
      return null;
    }
    cur.count++;
    return cur.count > max ? Math.ceil((cur.resetAt - t) / 1000) : null;
  }

  private sweep(t: number) {
    for (const [k, v] of this.hits) if (v.resetAt <= t) this.hits.delete(k);
  }
}

/** Kimliği doğrulanmamış da olsa JWT'deki kullanıcıyı okur (yalnızca sayaç anahtarı için; yetki kararı vermez) */
function userKey(app: FastifyInstance, req: FastifyRequest): string {
  const h = req.headers.authorization;
  if (h?.startsWith("Bearer ")) {
    try {
      const p = app.jwt.decode<{ userId?: string }>(h.slice(7));
      if (p?.userId) return `u:${p.userId}`;
    } catch {
      /* geçersiz belirteç: IP'ye düş */
    }
  }
  return `ip:${req.ip}`;
}

export function registerSecurity(app: FastifyInstance, opts: { rateLimit: boolean; production: boolean; limiter?: RateLimiter }) {
  app.addHook("onSend", async (_req, reply, payload) => {
    reply.header("x-content-type-options", "nosniff");
    reply.header("x-frame-options", "DENY");
    reply.header("referrer-policy", "no-referrer");
    // API yalnızca veri döner: hiçbir betik, çerçeve ya da kaynak yüklenmesin
    reply.header("content-security-policy", "default-src 'none'; frame-ancestors 'none'");
    // Ürün görselleri (/media) web sitesinden farklı kökenden yüklenir
    reply.header("cross-origin-resource-policy", "cross-origin");
    if (opts.production) reply.header("strict-transport-security", "max-age=31536000; includeSubDomains");
    return payload;
  });

  if (!opts.rateLimit) return;
  const limiter = opts.limiter ?? new RateLimiter();
  app.addHook("onRequest", async (req, reply) => {
    if (req.method === "OPTIONS") return;
    for (const rule of RATE_RULES) {
      if (!rule.match(req)) continue;
      const who = rule.by === "user" ? userKey(app, req) : `ip:${req.ip}`;
      const retry = limiter.hit(`${rule.name}|${who}`, rule.max, rule.windowMs);
      if (retry !== null) {
        return reply
          .status(429)
          .header("retry-after", String(retry))
          .send({ code: "RATE_LIMITED", message: `Çok fazla istek. ${retry} saniye sonra tekrar deneyin.` });
      }
    }
  });
}
