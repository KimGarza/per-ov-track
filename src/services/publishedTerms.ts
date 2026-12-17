import { useEffect, useState } from 'react';
import prelaunch from '@/server/api/terms-current-bundled.json';
import { apiGet } from './api';

export type TermsDocument = { version: string; effectiveDate: string; sections: string[][] };
export const prelaunchTerms: TermsDocument = prelaunch;

export function usePublishedTerms(enabled = true) {
  const [document, setDocument] = useState<TermsDocument | null>(null);
  const [error, setError] = useState(false);
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    if (!enabled) return;
    let active = true;
    void apiGet<TermsDocument>('/terms/current').then(response => {
      if (!response?.version || !response.effectiveDate || !Array.isArray(response.sections) || !response.sections.length)
        throw new Error('Terms document unavailable.');
      if (active) setDocument(response);
    }).catch(() => { if (active) setError(true); });
    return () => { active = false; };
  }, [enabled, revision]);
  return {
    document, error,
    retry: () => { setDocument(null); setError(false); setRevision(value => value + 1); },
  };
}
