-- Row locking needs UPDATE on one column. The singleton key can only be true,
-- so this still reserves changes to the published version for the publisher.
GRANT UPDATE (singleton) ON public.terms_publication TO crimson_api_runtime;
