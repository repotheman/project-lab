-- A read-only version marker proves that the runtime can see the migrated database.
CREATE VIEW public.foundation_version AS SELECT 1::integer AS major;
GRANT SELECT ON public.foundation_version TO lab_runtime;
