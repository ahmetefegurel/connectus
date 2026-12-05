// Belge akışı: yükle → görselden çıkarım → tutarlılık kuralları → documents satırı → rozet → G yeniden hesap.
import { extractDocument, type DocStepMeta } from "@/lib/ai/doc-extract";
import type { DocExtract } from "@/lib/ai/schemas";
import { db } from "@/lib/db";
import { checkConsistency, type ConsistencyResult } from "@/lib/match/consistency";
import { uploadDocument } from "@/lib/storage";
import { loadProfile, recomputeTrust } from "./profile";

export type DocumentView = {
  id: string;
  fileName: string;
  status: string;
  extract: DocExtract;
  consistency: ConsistencyResult;
  stored: boolean;
  createdAt: string;
};

export const DOC_LABEL: Record<string, string> = {
  OEKO_TEX: "OEKO-TEX sertifikası",
  GOTS: "GOTS sertifikası",
  ISO_9001: "ISO 9001 sertifikası",
  KAPASITE_RAPORU: "Kapasite raporu",
  VERGI_LEVHASI: "Vergi levhası",
  DIGER: "Diğer belge",
};

export async function analyzeDocument(orgId: string, file: { name: string; type: string; data: Buffer }) {
  const before = await loadProfile(orgId);
  const upload = await uploadDocument(orgId, file.name, file.data, file.type);
  const { extract, meta } = await extractDocument(file.data, file.type, orgId);
  const consistency = checkConsistency(extract, {
    companyName: before.name,
    fields: before.fields,
    products: before.products.map((p) => p.description),
  });

  const sql = db();
  const [row] = await sql<{ id: string; created_at: string }[]>`
    insert into documents (org_id, storage_path, declared_type, extract, consistency, status)
    values (${orgId}, ${upload.path}, ${extract.docType},
            ${sql.json(JSON.parse(JSON.stringify({ ...extract, _source: meta.source, _file: file.name })))},
            ${sql.json(JSON.parse(JSON.stringify(consistency)))}, 'ai_kontrol')
    returning id, created_at`;

  // Rozet: kurallardan tamamen geçen belge "AI kontrolünden geçti" rozeti üretir (operatör onayı ayrı)
  if (consistency.verdict === "tutarli") {
    const kind = extract.docType === "KAPASITE_RAPORU" ? "kapasite_belgeli" : `sertifika_${extract.docType.toLowerCase()}`;
    await sql`insert into badges (org_id, kind, source_document_id, valid_until)
              values (${orgId}, ${kind}, ${row.id}, ${extract.validUntil ?? null})`;
  }

  const trustAfter = await recomputeTrust(orgId);
  return {
    document: {
      id: row.id,
      fileName: file.name,
      status: "ai_kontrol",
      extract,
      consistency,
      stored: upload.stored,
      createdAt: row.created_at,
    } satisfies DocumentView,
    meta: meta as DocStepMeta,
    trustBefore: before.trustScore,
    trustAfter,
    storageError: upload.error ?? null,
  };
}

export async function listDocuments(orgId: string): Promise<DocumentView[]> {
  const rows = await db()<{ id: string; storage_path: string; status: string; extract: DocExtract & { _file?: string }; consistency: ConsistencyResult; created_at: string }[]>`
    select id, storage_path, status, extract, consistency, created_at from documents where org_id = ${orgId} order by created_at desc`;
  return rows.map((r) => ({
    id: r.id,
    fileName: r.extract._file ?? r.storage_path.split("/").pop() ?? "belge",
    status: r.status,
    extract: r.extract,
    consistency: r.consistency,
    stored: !r.storage_path.startsWith("yerel/"),
    createdAt: r.created_at,
  }));
}
