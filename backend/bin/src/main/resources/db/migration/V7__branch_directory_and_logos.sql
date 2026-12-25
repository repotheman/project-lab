GRANT INSERT ON files TO lab_runtime;
CREATE POLICY branch_upload ON files FOR INSERT TO lab_runtime WITH CHECK (
 organization_id=nullif(current_setting('lab.org',true),'')::uuid
 AND branch_id=nullif(current_setting('lab.branch',true),'')::uuid
 AND created_by=nullif(current_setting('lab.actor',true),'')::uuid
 AND EXISTS (SELECT 1 FROM verify_scope(nullif(current_setting('lab.ticket',true),'')::uuid,
     nullif(current_setting('lab.revision',true),'')::uuid,'template.manage'))
);

-- Read-only projections for granted sites. Never switch the transaction to a sibling branch.
SET ROLE lab_resolver;
CREATE FUNCTION directory_branches() RETURNS TABLE(
 id uuid, code text, name text, contact jsonb, timezone text, active boolean, numbering jsonb,
 version bigint, created_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT b.id,b.code,b.name,b.contact,b.timezone,b.active,b.numbering,b.version,b.created_at
 FROM public.auth_tickets t
 CROSS JOIN LATERAL public.available_scopes(t.user_id,t.membership_id,NULL) s
 JOIN public.branches b ON b.organization_id=s.organization_id AND b.id=s.branch_id
 WHERE public.valid_runtime_scope() AND t.id=nullif(current_setting('lab.ticket',true),'')::uuid
 AND t.organization_id=b.organization_id AND 'branch.read'=ANY(s.grants)
 AND EXISTS(SELECT 1 FROM public.available_scopes(t.user_id,t.membership_id,t.branch_id) a
            WHERE 'branch.read'=ANY(a.grants))
$$;
REVOKE ALL ON FUNCTION directory_branches() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION directory_branches() TO lab_runtime;
RESET ROLE;
