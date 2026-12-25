-- No decision from this self-only projection authorizes a live operation.
GRANT SELECT ON employee_permission_rules TO lab_resolver;
CREATE POLICY shadow_subject ON employee_permission_rules FOR SELECT TO lab_resolver
    USING ((SELECT public.valid_runtime_scope())
        AND organization_id=nullif(current_setting('lab.org',true),'')::uuid
        AND membership_id=(SELECT t.membership_id FROM public.auth_tickets t
            WHERE t.id=nullif(current_setting('lab.ticket',true),'')::uuid)
        AND (branch_id IS NULL OR branch_id=nullif(current_setting('lab.branch',true),'')::uuid));

SET ROLE lab_resolver;
CREATE FUNCTION shadow_access_rules(needed text)
RETURNS TABLE(org uuid, member uuid, selected_branch uuid, evaluated_at timestamptz,
    tier text, source_branch uuid, effect text, resource_id uuid, ceiling numeric, unit text,
    valid_from timestamptz, valid_until timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 WITH subject AS MATERIALIZED (
    SELECT t.organization_id,t.membership_id,t.branch_id,s.grants,
           public.available_organization_grants(t.user_id,t.membership_id) AS org_codes,
           a.risk_tier
    FROM public.auth_tickets t
    CROSS JOIN LATERAL public.available_scopes(t.user_id,t.membership_id,t.branch_id) s
    JOIN public.authority_registry a ON a.code=needed AND a.state='BASELINE'
    WHERE public.valid_runtime_scope()
      AND t.id=nullif(current_setting('lab.ticket',true),'')::uuid
      AND s.organization_id=t.organization_id AND s.branch_id=t.branch_id
 )
 SELECT s.organization_id,s.membership_id,s.branch_id,statement_timestamp(),s.risk_tier,
        r.branch_id,r.effect,r.resource_id,r.ceiling,r.unit,r.valid_from,r.valid_until
 FROM subject s CROSS JOIN LATERAL (
    SELECT s.branch_id,'ALLOW'::text AS effect,NULL::uuid AS resource_id,NULL::numeric AS ceiling,
           NULL::text AS unit,NULL::timestamptz AS valid_from,NULL::timestamptz AS valid_until
      WHERE needed=ANY(s.grants)
    UNION ALL SELECT NULL,'ALLOW',NULL,NULL,NULL,NULL,NULL WHERE needed=ANY(s.org_codes)
    UNION ALL
    SELECT e.branch_id,e.effect,e.resource_id,e.ceiling,e.unit,e.valid_from,e.valid_until
    FROM public.employee_permission_rules e
    WHERE e.organization_id=s.organization_id AND e.membership_id=s.membership_id
      AND (e.branch_id IS NULL OR e.branch_id=s.branch_id) AND e.code=needed
      AND e.revoked_at IS NULL AND e.valid_from<=statement_timestamp()
      AND (e.valid_until IS NULL OR e.valid_until>statement_timestamp())
 ) r
$$;
REVOKE ALL ON FUNCTION shadow_access_rules(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION shadow_access_rules(text) TO lab_runtime;
RESET ROLE;
