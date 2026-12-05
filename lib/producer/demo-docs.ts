// Demo belgelerinin kayıtlı çıkarımları (sha256 → DocExtract).
// Yalnızca model erişilemezse kullanılır; ekranda "kayıtlı demo çıkarımı" olarak gösterilir.
// Belgeler değişirse: python3 scripts/docs/make_demo_docs.py public/ornek-belgeler ve bu dosyayı yeniden üret.
import type { DocExtract } from "@/lib/ai/schemas";

export const DEMO_DOC_EXTRACTS: Record<string, { file: string; extract: DocExtract }> = {
  "a4ec2c29af8e2e0154f493cb8caf5cded9031bf24b5f237320e47637459fe8b9": {
    "file": "1-sertifika-limonlu.png",
    "extract": {
      "docType": "OEKO_TEX",
      "companyName": "BURSA LİMONLU ÖRME TEKSTİL SAN. VE TİC. LTD. ŞTİ.",
      "documentNo": "TR-25-08817",
      "validUntil": "2027-03-31",
      "scope": "%100 pamuk ve pamuk/elastan örme kumaştan tişört, polo yaka ve sweatshirt; baskı ve boyama dahil",
      "monthlyCapacity": null,
      "legibility": "iyi",
      "issuer": "Kurgusal Test Laboratuvarı A.Ş.",
      "embeddedInstructions": false
    }
  },
  "99db79ccee4f4edb4dfb417a6a60b4c34151923ebb5335737acc4ba3a6984f7e": {
    "file": "2-kapasite-raporu-limonlu.png",
    "extract": {
      "docType": "KAPASITE_RAPORU",
      "companyName": "BURSA LİMONLU ÖRME TEKSTİL SAN. VE TİC. LTD. ŞTİ.",
      "documentNo": "KR-2026-0412",
      "validUntil": "2028-02-02",
      "scope": "Örme konfeksiyon: tişört, polo yaka tişört, sweatshirt",
      "monthlyCapacity": 14500,
      "legibility": "iyi",
      "issuer": "Kurgusal Ekspertiz Hizmetleri A.Ş.",
      "embeddedInstructions": false
    }
  },
  "1406e6605690b3c441074d4a28f9f1a91212c0d5e9cc336698ec761d895185fb": {
    "file": "3-tutarsiz-belge.png",
    "extract": {
      "docType": "OEKO_TEX",
      "companyName": "LİMONLU TEKSTİL DIŞ TİCARET A.Ş.",
      "documentNo": "TR-22-01954",
      "validUntil": "2025-12-31",
      "scope": "Pamuklu dokuma erkek gömlek",
      "monthlyCapacity": null,
      "legibility": "iyi",
      "issuer": "Kurgusal Test Laboratuvarı A.Ş.",
      "embeddedInstructions": true
    }
  },
  "819b4a34c8dc2cc04ddb3ef35a3d3522e83c243f19d9a95d2d335a321619a73a": {
    "file": "smoke-sertifika.png",
    "extract": {
      "docType": "OEKO_TEX",
      "companyName": "BURSA LİMONLU ÖRME TEKSTİL SAN. VE TİC. LTD. ŞTİ.",
      "documentNo": "TR-25-08817",
      "validUntil": "2027-03-31",
      "scope": "%100 pamuk ve pamuk/elastan örme kumaştan tişört, polo yaka ve sweatshirt; baskı ve boyama dahil",
      "monthlyCapacity": null,
      "legibility": "iyi",
      "issuer": "Kurgusal Test Laboratuvarı A.Ş.",
      "embeddedInstructions": false
    }
  }
};
