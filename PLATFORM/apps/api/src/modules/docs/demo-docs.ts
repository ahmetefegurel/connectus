// Demo belgelerinin kayıtlı çıkarımları (sha256 → DocExtract). Yalnızca model yokken kullanılır;
// ekranda "kayıtlı demo çıkarımı" olarak görünür. Belgeler değişirse: python3 scripts/make_demo_docs.py ...
import type { DocExtract } from "./extract-schema";

export const DEMO_DOCS: Record<string, { file: string; extract: DocExtract }> = {
  "4cca36a43f1324ab7cd9aa1552bfaa3f2f7a2244c452e54fa2ed3b9de1d6c134": {
    "file": "1-e1-belgesi-ozturk.png",
    "extract": {
      "docType": "E1",
      "companyName": "ÖZTÜRK AHŞAP ATÖLYESİ",
      "documentNo": "E1-26-04412",
      "validUntil": "2028-01-20",
      "scope": "Masif ve kaplama ahşap sandalye, tabure ve yemek masası üretimi",
      "monthlyCapacity": null,
      "legibility": "iyi",
      "issuer": "Kurgusal Belgelendirme A.Ş.",
      "embeddedInstructions": false
    }
  },
  "e1f87ade5e234d8fe9e4f1c8f1f731cda4e153736f5ebf93606038891e3e674d": {
    "file": "2-kapasite-raporu-ozturk.png",
    "extract": {
      "docType": "KAPASITE_RAPORU",
      "companyName": "ÖZTÜRK AHŞAP ATÖLYESİ",
      "documentNo": "KR-2026-0219",
      "validUntil": "2028-02-05",
      "scope": "Ahşap mobilya imalatı: ahşap sandalye, tabure, yemek masası",
      "monthlyCapacity": 280,
      "legibility": "iyi",
      "issuer": "Kurgusal Sanayi Odası",
      "embeddedInstructions": false
    }
  },
  "1ad7e4ebf66f1f04704dec2393927c6b169e27e4a1afdc89176a06396e9884aa": {
    "file": "3-tutarsiz-belge.png",
    "extract": {
      "docType": "FSC",
      "companyName": "ÖZTÜRK ORMAN ÜRÜNLERİ DIŞ TİCARET A.Ş.",
      "documentNo": "FSC-22-01954",
      "validUntil": "2025-12-31",
      "scope": "Ahşap iç kapı ve kapı kasası",
      "monthlyCapacity": null,
      "legibility": "iyi",
      "issuer": "Kurgusal Orman Belgelendirme",
      "embeddedInstructions": true
    }
  }
};
