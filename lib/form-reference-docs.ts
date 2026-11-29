export type FormReferenceDoc = { url: string; name: string };

export const FORM_REFERENCE_DOC_LIMIT = 2;

export function referenceDocsFromSettings(settings: Record<string, unknown> | null | undefined): FormReferenceDoc[] {
  const raw = Array.isArray(settings?.reference_documents) ? settings.reference_documents : [];
  const docs = raw
    .map((item) => {
      if (!item || typeof item !== 'object') return null;
      const url = String((item as { url?: unknown }).url || '').trim();
      const name = String((item as { name?: unknown }).name || '').trim();
      return url ? { url, name: name || 'Reference document' } : null;
    })
    .filter((item): item is FormReferenceDoc => !!item)
    .slice(0, FORM_REFERENCE_DOC_LIMIT);

  if (docs.length) return docs;

  const url = String(settings?.reference_document_url || '').trim();
  if (!url) return [];
  return [{
    url,
    name: String(settings?.reference_document_name || '').trim() || 'Reference document',
  }];
}

export function referenceDocSettings(docs: FormReferenceDoc[]) {
  const kept = docs.filter((doc) => doc.url).slice(0, FORM_REFERENCE_DOC_LIMIT);
  return {
    reference_documents: kept,
    reference_document_url: kept[0]?.url || null,
    reference_document_name: kept[0]?.name || null,
  };
}
