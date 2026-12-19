-- Organization, branch and actor settings alone are not proof of a session.
SET ROLE lab_resolver;
CREATE FUNCTION valid_runtime_scope() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT EXISTS (
   SELECT 1 FROM public.auth_tickets t
   JOIN public.users u ON u.id=t.user_id AND u.active AND u.security_epoch=t.epoch
   JOIN public.organizations o ON o.id=t.organization_id AND o.active
      AND o.authorization_version=t.authorization_version
   WHERE t.id=nullif(current_setting('lab.ticket',true),'')::uuid
     AND t.revision=nullif(current_setting('lab.revision',true),'')::uuid
     AND t.organization_id=nullif(current_setting('lab.org',true),'')::uuid
     AND t.branch_id=nullif(current_setting('lab.branch',true),'')::uuid
     AND t.user_id=nullif(current_setting('lab.actor',true),'')::uuid
     AND NOT t.locked AND t.expires_at>statement_timestamp()
 )
$$;
REVOKE ALL ON FUNCTION valid_runtime_scope() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION valid_runtime_scope() TO lab_runtime;
RESET ROLE;

DO $$
DECLARE tab text;
BEGIN
 FOREACH tab IN ARRAY ARRAY['organizations','branches','memberships','roles','role_permissions',
                            'branch_memberships','role_grants','audit_events','idempotency_records'] LOOP
   EXECUTE format('CREATE POLICY ticket_guard ON %I AS RESTRICTIVE TO lab_runtime
                   USING ((SELECT public.valid_runtime_scope()))
                   WITH CHECK ((SELECT public.valid_runtime_scope()))',tab);
 END LOOP;
END $$;
