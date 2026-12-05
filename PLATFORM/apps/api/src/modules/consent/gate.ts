/**
 * Yapay zekâ çağrılarında açık rıza kontrolü (KVKK md. 9, yurt dışına aktarım).
 *
 * Her HTTP isteği bir AsyncLocalStorage kapsamında çalışır. Gerçek modele giden her çağrı (OpenAiCompatibleLlm.chat/embed)
 * önce assertAiConsent() çağırır: isteği yapan oturum açmış kullanıcının "ai_yurtdisi" rızası yoksa model çağrılmaz,
 * AI_CONSENT_REQUIRED (403) döner. Kurallı yedeği olan özellikler (talep ayrıştırma, eşleştirme, mesaj denetimi) bu hatayı
 * yakalayıp yapay zekâsız çalışmaya devam eder. İstek dışı işler (tohumlama, gece işleri) kişisel istek taşımadığı için kapsam dışıdır.
 */
import { AsyncLocalStorage } from "node:async_hooks";
import type { FastifyRequest } from "fastify";
import { AppError, type DbOrTx } from "../../lib/core";
import { hasConsent } from "./service";

interface Scope {
  req: FastifyRequest;
  db: DbOrTx;
  ai?: Promise<boolean>;
}
export const requestScope = new AsyncLocalStorage<Scope>();

export class AiConsentRequiredError extends AppError {
  constructor() {
    super(
      403,
      "AI_CONSENT_REQUIRED",
      "Yapay zekâ özellikleri, yazdıklarınızın yurt dışındaki model sağlayıcısına gönderilmesini gerektirir. Bunun için açık rızanız gerekiyor; Gizlilik ve izinler sayfasından verebilirsiniz.",
    );
  }
}

export async function assertAiConsent() {
  const s = requestScope.getStore();
  if (!s) return;
  const user = (s.req as { user?: { userId?: string } }).user;
  if (!user?.userId) return; // oturumsuz uçlarda kişisel istek yok (ör. herkese açık katalog)
  s.ai ??= hasConsent(s.db, user.userId, "ai_yurtdisi");
  if (!(await s.ai)) throw new AiConsentRequiredError();
}
