import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { LegalDocView } from "@/components/legal";
import { LEGAL_DOCS, legalDoc } from "@/lib/legal-docs";

export function generateStaticParams() {
  return LEGAL_DOCS.map((d) => ({ slug: d.slug }));
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const doc = legalDoc((await params).slug);
  return { title: doc ? `${doc.title} · Al Götür` : "Al Götür" };
}

export default async function LegalPage({ params }: { params: Promise<{ slug: string }> }) {
  const doc = legalDoc((await params).slug);
  if (!doc) notFound();
  return <LegalDocView doc={doc} />;
}
