-- Additive V34: narrowly scoped read-only SECURITY DEFINER projection for Discount Master audit history.
-- Keeps audit_events strictly write-only for lab_runtime (zero direct SELECT grant on audit_events).

CREATE FUNCTION discount_draft_audit(target_definition uuid, max_rows integer)
RETURNS TABLE(
    id uuid,
    branch_id uuid,
    actor_kind text,
    actor_id uuid,
    target_scope text,
    action text,
    entity_type text,
    entity_id uuid,
    changes_text text,
    created_at timestamptz
)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
    org uuid := nullif(current_setting('lab.org', true), '')::uuid;
    site uuid := nullif(current_setting('lab.branch', true), '')::uuid;
    ticket uuid := nullif(current_setting('lab.ticket', true), '')::uuid;
    rev uuid := nullif(current_setting('lab.revision', true), '')::uuid;
    has_org boolean;
    has_branch boolean;
    safe_limit integer := least(greatest(coalesce(max_rows, 50), 1), 100);
BEGIN
    IF org IS NULL OR site IS NULL OR ticket IS NULL OR rev IS NULL OR target_definition IS NULL THEN
        RAISE insufficient_privilege;
    END IF;
    IF NOT public.valid_runtime_scope() THEN
        RAISE insufficient_privilege;
    END IF;
    has_org := EXISTS (SELECT 1 FROM public.verify_organization_scope(ticket, rev, 'discount.read'))
        OR EXISTS (SELECT 1 FROM public.verify_organization_scope(ticket, rev, 'discount.restrict'));
    has_branch := EXISTS (SELECT 1 FROM public.verify_scope(ticket, rev, 'discount.read'))
        OR EXISTS (SELECT 1 FROM public.verify_scope(ticket, rev, 'discount.restrict'));
    IF NOT has_org AND NOT has_branch THEN
        RAISE insufficient_privilege;
    END IF;
    RETURN QUERY
    SELECT a.id, a.branch_id, a.actor_kind, a.actor_id, a.target_scope,
           a.action, a.entity_type, a.entity_id,
           coalesce(a.changes::text, '{}'), a.created_at
      FROM public.audit_events a
     WHERE a.organization_id = org
       AND a.entity_type IN ('discount_draft', 'discount_restriction')
       AND a.changes->>'definitionId' = target_definition::text
       AND (has_org OR a.target_scope = 'ORGANIZATION' OR a.branch_id = site)
     ORDER BY a.created_at DESC, a.id DESC
     LIMIT safe_limit;
END $$;

REVOKE ALL ON FUNCTION discount_draft_audit(uuid, integer) FROM PUBLIC, lab_identity, lab_resolver;
GRANT EXECUTE ON FUNCTION discount_draft_audit(uuid, integer) TO lab_runtime;
