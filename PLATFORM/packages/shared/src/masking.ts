/**
 * Karar 16: Sohbette telefon / IBAN / e-posta paylaşımı maskelenir ve kullanıcı uyarılır,
 * ama mesaj engellenmez. Tespitler risk motoruna sinyal olarak kaydedilir.
 */
export type LeakageKind = "PHONE" | "IBAN" | "EMAIL" | "URL" | "OFF_PLATFORM_KEYWORD";

export interface MaskResult {
  masked: string;
  findings: LeakageKind[];
}

const MASK = "[gizlendi]";

const PATTERNS: { kind: LeakageKind; re: RegExp }[] = [
  // IBAN: TR + 24 hane, boşluklu/boşluksuz
  { kind: "IBAN", re: /\bTR\s?\d{2}(?:[\s-]?\d){22}\b/gi },
  { kind: "EMAIL", re: /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/gi },
  { kind: "URL", re: /\b(?:https?:\/\/|www\.)\S+|\b(?:wa\.me|t\.me|instagram\.com)\/\S*/gi },
  // TR cep/sabit: +90 / 0 ile ya da direkt 5xx; araya boşluk, nokta, tire girebilir
  { kind: "PHONE", re: /(?:\+?\s?9\s?0[\s.-]?)?\(?0?\s?[2-5]\d{2}\)?(?:[\s.-]?\d){7}\b/g },
];

const KEYWORDS = /\b(whats?app|vats?ap|watsap|wp'?den|w\.?p\.?|telegram|insta(?:gram)?'?dan|dm(?:den)?|elden ödeme|iban(?:ımı|ı)?)\b/gi;

export function maskContactInfo(text: string): MaskResult {
  const findings = new Set<LeakageKind>();
  let masked = text;
  for (const { kind, re } of PATTERNS) {
    masked = masked.replace(re, () => {
      findings.add(kind);
      return MASK;
    });
  }
  if (KEYWORDS.test(masked)) findings.add("OFF_PLATFORM_KEYWORD");
  KEYWORDS.lastIndex = 0;
  return { masked, findings: [...findings] };
}

export const LEAKAGE_WARNING =
  "Güvenliğiniz için iletişim bilgileri gizlendi. Platform dışında yapılan ödemeler teslim onaylı ödeme, ticari kart taksiti ve indirimli kargo kapsamı dışında kalır.";
