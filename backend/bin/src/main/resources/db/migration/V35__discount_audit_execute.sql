-- Additive V35: enable V34's SECURITY DEFINER discount_draft_audit projection without widening lab_runtime.
-- V34 was created as lab_migrator, which lacked EXECUTE on lab_resolver's read-only ticket/scope helpers.
-- Preserves V1-V34 immutable, keeps audit_events strictly write-only for lab_runtime (zero direct SELECT),
-- and drops V33's unused discount_audit_read SELECT policy for defense-in-depth.

SET ROLE lab_resolver;
GRANT EXECUTE ON FUNCTION
    public.valid_runtime_scope(),
    public.verify_organization_scope(uuid, uuid, text),
    public.verify_scope(uuid, uuid, text)
TO lab_migrator;
RESET ROLE;

DROP POLICY IF EXISTS discount_audit_read ON public.audit_events;
