import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * Webhook imzası: gövdenin HMAC-SHA256'sı, başlıkta `sha256=<hex>`.
 * İmza, ayrıştırılıp yeniden yazılmış JSON'a değil, ağdan gelen ham gövdeye atılır; aksi halde
 * gönderenin anahtar sırası ya da boşlukları farklı olduğunda geçerli bildirim reddedilir.
 */
export function signBody(secret: string, rawBody: string): string {
  return `sha256=${createHmac("sha256", secret).update(rawBody, "utf8").digest("hex")}`;
}

/** Sabit sürede karşılaştırır (zamanlama saldırısına karşı) */
export function verifySignature(secret: string, signature: string | undefined, rawBody: string): boolean {
  if (!signature || !secret) return false;
  const expected = Buffer.from(signBody(secret, rawBody));
  const got = Buffer.from(signature);
  return expected.length === got.length && timingSafeEqual(expected, got);
}
