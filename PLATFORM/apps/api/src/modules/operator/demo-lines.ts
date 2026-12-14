import type { MockLine } from "../../integrations";
import { toE164 } from "./signals";

/**
 * Demo hesapların telefonları (kurgusal numaralar) ve sahte operatör ağ geçidindeki hat durumları.
 * Senaryolar:
 *  - Kaya Aksesuar (Elif Kaya): hatta 20 saat önce SIM değişikliği. IBAN değişikliği 72 saat kapalı, risk merkezinde uyarı.
 *  - Öztürk Atölyesi (Ayşe Öztürk, onay bekliyor): hat başka biri adına kayıtlı. Satıcı dosyasında "görüşmede sor" uyarısı.
 *  - Ümraniye Kilit (Murat Şen): 9 gün önce SIM değişikliği. Engel yok, takip listesinde.
 *  - Yıldırım Proje (alıcı) ve Demir Ahşap: temiz hat.
 */
export const DEMO_PHONES: Record<string, string> = {
  "proje@tedarikhub.test": "05000000101",
  "demir-ahsap@tedarikhub.test": "05000000201",
  "kaya-aksesuar@tedarikhub.test": "05000000202",
  "ozturk-atolye@tedarikhub.test": "05000000203",
  "istanbul-kilit@tedarikhub.test": "05000000204",
};

export function demoOperatorLines(now = new Date()): Record<string, MockLine> {
  const ago = (h: number) => new Date(now.getTime() - h * 3_600_000);
  const e = (email: string) => toE164(DEMO_PHONES[email])!;
  return {
    [e("demir-ahsap@tedarikhub.test")]: { simChangedAt: ago(200 * 24) },
    [e("kaya-aksesuar@tedarikhub.test")]: { simChangedAt: ago(20) },
    [e("ozturk-atolye@tedarikhub.test")]: { holder: { givenName: "Hasan", familyName: "Öztürk" } },
    [e("istanbul-kilit@tedarikhub.test")]: { simChangedAt: ago(9 * 24) },
  };
}
