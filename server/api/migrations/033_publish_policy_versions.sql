CREATE TABLE public.privacy_document_publications (
  document TEXT PRIMARY KEY,
  version TEXT NOT NULL,
  FOREIGN KEY (document, version) REFERENCES public.privacy_document_versions(document, version)
);

INSERT INTO public.privacy_document_publications(document, version)
VALUES ('privacy', '2026-12-17'), ('consumer_health', '2026-12-17');

GRANT SELECT ON public.privacy_document_versions, public.privacy_document_publications TO crimson_api_runtime;

-- Publish this wording exercise only in the dev database. Retain the earlier acceptance.
INSERT INTO public.terms_documents(version, effective_date, sections)
SELECT '2026-12-18-dev-1', 'December 18, 2026',
       jsonb_set(sections, '{0,1}', to_jsonb(replace(sections #>> '{0,1}',
         'For help, contact support@crimsonrhythm.app.',
         'If you need help with Crimson Rhythm, email support@crimsonrhythm.app.')))
FROM public.terms_documents
WHERE version='2026-12-17' AND current_database()='crimrhyth_dev';

UPDATE public.terms_publication SET version='2026-12-18-dev-1'
WHERE singleton AND version='2026-12-17' AND current_database()='crimrhyth_dev';
