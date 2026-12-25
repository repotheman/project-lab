-- Restricted administration operations. Runtime never receives identity graph DML.
SET ROLE lab_resolver;
GRANT EXECUTE ON FUNCTION available_scopes(uuid,uuid,uuid),valid_runtime_scope(),verify_scope(uuid,uuid,text) TO lab_migrator;
RESET ROLE;

CREATE TABLE operator_journal (
 request_key uuid PRIMARY KEY, operator_ref uuid NOT NULL, evidence_ref uuid NOT NULL UNIQUE,
 intent jsonb NOT NULL, subject_id uuid NOT NULL REFERENCES users, created_at timestamptz NOT NULL DEFAULT now(),
 organization_id uuid NOT NULL REFERENCES organizations, login text NOT NULL,
 proof uuid UNIQUE, consumed_at timestamptz
);
ALTER TABLE operator_journal ENABLE ROW LEVEL SECURITY;
ALTER TABLE operator_journal FORCE ROW LEVEL SECURITY;
CREATE POLICY operator_only ON operator_journal TO lab_migrator USING(true) WITH CHECK(true);

CREATE TABLE admin_receipts (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), organization_id uuid NOT NULL REFERENCES organizations,
 branch_id uuid NOT NULL, actor_id uuid NOT NULL, created_at timestamptz NOT NULL DEFAULT now(),
 operation text NOT NULL, result jsonb NOT NULL,
 FOREIGN KEY(organization_id,branch_id) REFERENCES branches(organization_id,id),
 FOREIGN KEY(organization_id,actor_id) REFERENCES memberships(organization_id,user_id)
);
ALTER TABLE admin_receipts ENABLE ROW LEVEL SECURITY;
ALTER TABLE admin_receipts FORCE ROW LEVEL SECURITY;
CREATE POLICY receipt_owner ON admin_receipts TO lab_migrator USING(true) WITH CHECK(true);
CREATE POLICY receipt_read ON admin_receipts FOR SELECT TO lab_runtime USING(
 organization_id=nullif(current_setting('lab.org',true),'')::uuid
 AND branch_id=nullif(current_setting('lab.branch',true),'')::uuid
 AND actor_id=nullif(current_setting('lab.actor',true),'')::uuid);
CREATE POLICY ticket_guard ON admin_receipts AS RESTRICTIVE TO lab_runtime USING ((SELECT valid_runtime_scope()));
GRANT SELECT ON admin_receipts TO lab_runtime;

-- Serialize before taking shared scope locks to avoid lock upgrades by competing administrators.
CREATE FUNCTION lock_administration(ticket uuid, revision_id uuid) RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT pg_advisory_xact_lock(hashtextextended(t.organization_id::text,310))
 FROM public.auth_tickets t WHERE t.id=ticket AND t.revision=revision_id AND NOT t.locked AND t.expires_at>now()
$$;

CREATE FUNCTION covers_sites(org uuid, actor uuid, codes text[]) RETURNS boolean
LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
 SELECT EXISTS(SELECT 1 FROM public.branches WHERE organization_id=org AND active)
 AND NOT EXISTS (
    SELECT 1 FROM public.branches b WHERE b.organization_id=org AND b.active
    AND NOT EXISTS(SELECT 1 FROM public.available_scopes(actor,NULL,NULL) s
      WHERE s.organization_id=org AND s.branch_id=b.id AND codes <@ s.grants)
 )
$$;
CREATE FUNCTION require_admin(needed text,wide boolean) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE t public.auth_tickets%ROWTYPE;
BEGIN
 SELECT * INTO t FROM public.auth_tickets WHERE id=nullif(current_setting('lab.ticket',true),'')::uuid;
 IF NOT public.valid_runtime_scope() OR needed IS NULL OR
    NOT EXISTS(SELECT 1 FROM public.verify_scope(t.id,t.revision,needed)) OR
    (wide AND NOT public.covers_sites(t.organization_id,t.user_id,ARRAY[needed]))
 THEN RAISE insufficient_privilege; END IF;
END $$;

CREATE FUNCTION employee_view(org uuid, site uuid, member uuid) RETURNS jsonb
LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
 SELECT jsonb_build_object('id',m.id,'login',m.login,'displayName',m.display_name,'active',m.active,
   'version',m.version,'roleIds',coalesce((SELECT jsonb_agg(g.role_id ORDER BY g.role_id)
    FROM public.branch_memberships bm JOIN public.role_grants g ON g.branch_membership_id=bm.id
    WHERE bm.organization_id=org AND bm.branch_id=site AND bm.membership_id=m.id),'[]'::jsonb))
 FROM public.memberships m WHERE m.organization_id=org AND m.id=member
$$;
CREATE FUNCTION role_view(org uuid, rid uuid) RETURNS jsonb
LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
 SELECT jsonb_build_object('id',r.id,'name',r.name,'version',r.version,
  'permissionCodes',coalesce((SELECT jsonb_agg(p.code ORDER BY p.code) FROM public.role_permissions rp
    JOIN public.permissions p ON p.id=rp.permission_id WHERE rp.organization_id=org AND rp.role_id=r.id),'[]'::jsonb))
 FROM public.roles r WHERE r.organization_id=org AND r.id=rid
$$;

CREATE FUNCTION delegable_codes() RETURNS TABLE(code text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE org uuid:=nullif(current_setting('lab.org',true),'')::uuid;
 actor uuid:=nullif(current_setting('lab.actor',true),'')::uuid;
BEGIN
 PERFORM public.require_admin('role.manage',true);
 RETURN QUERY SELECT p.code FROM public.permissions p WHERE public.covers_sites(org,actor,ARRAY[p.code]);
END $$;

CREATE FUNCTION change_administration(cmd text,target uuid,body jsonb,correlation uuid) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE
 org uuid:=nullif(current_setting('lab.org',true),'')::uuid;
 site uuid:=nullif(current_setting('lab.branch',true),'')::uuid;
 actor uuid:=nullif(current_setting('lab.actor',true),'')::uuid;
 ticket uuid:=nullif(current_setting('lab.ticket',true),'')::uuid;
 needed text; entity text; before_data jsonb:='{}'; after_data jsonb:='{}'; result jsonb;
 new_version bigint; receipt uuid; employee uuid; bm uuid; role_id_new uuid;
 role_ids uuid[]; codes text[]; allowed text[]; old_codes text[];
 expected bigint:=(body->>'expectedVersion')::bigint;
 admin_codes text[]:=ARRAY['workspace.read','branch.manage','employee.manage','organization.manage','role.manage'];
BEGIN
 needed:=CASE WHEN cmd='PROFILE' THEN 'organization.manage'
    WHEN cmd IN ('ADD_BRANCH','EDIT_BRANCH') THEN 'branch.manage'
    WHEN cmd IN ('ENROLL','EDIT_EMPLOYEE','ASSIGN') THEN 'employee.manage'
    WHEN cmd IN ('ADD_ROLE','EDIT_ROLE') THEN 'role.manage' END;
 PERFORM public.require_admin(needed,cmd NOT IN ('ASSIGN','EDIT_BRANCH'));
 SELECT s.grants INTO allowed FROM public.available_scopes(actor,NULL,site) s WHERE s.organization_id=org;
 IF cmd='PROFILE' THEN
   entity:='organization'; target:=org;
   IF body->>'logoId' IS NOT NULL AND NOT EXISTS(
       SELECT 1 FROM public.files WHERE organization_id=org AND branch_id IS NULL AND id=(body->>'logoId')::uuid
        AND purpose='LOGO') THEN RAISE no_data_found; END IF;
   INSERT INTO public.organization_config(organization_id,created_by) VALUES(org,actor) ON CONFLICT DO NOTHING;
   UPDATE public.organization_config SET contact=coalesce(body->'contact',contact),
     registration=coalesce(body->>'registration',registration),accreditation=coalesce(body->>'accreditation',accreditation),
     currency=coalesce(body->>'currency',currency),timezone=coalesce(body->>'timezone',timezone),
     mobile_required=coalesce((body->>'mobileRequired')::boolean,mobile_required),
     logo_id=coalesce((body->>'logoId')::uuid,logo_id),numbering=coalesce(body->'numbering',numbering),
     version=version+1,updated_at=now() WHERE organization_id=org AND version=expected RETURNING version INTO new_version;
   IF NOT FOUND THEN RAISE serialization_failure; END IF;
   UPDATE public.organizations SET name=coalesce(body->>'name',name) WHERE id=org;
   SELECT jsonb_build_object('id',org,'name',o.name,'contact',c.contact,'registration',c.registration,
     'accreditation',c.accreditation,'currency',c.currency,'timezone',c.timezone,'mobileRequired',c.mobile_required,
     'logoId',c.logo_id,'numbering',c.numbering,'version',c.version) INTO result
   FROM public.organization_config c JOIN public.organizations o ON o.id=c.organization_id WHERE o.id=org;
 ELSIF cmd IN ('ADD_BRANCH','EDIT_BRANCH') THEN
   entity:='branch';
   IF cmd='ADD_BRANCH' THEN
     SELECT user_id INTO employee FROM public.memberships WHERE id=(body->>'managerId')::uuid AND organization_id=org AND active;
     IF employee IS NULL OR NOT public.covers_sites(org,employee,admin_codes)
        OR NOT public.covers_sites(org,actor,admin_codes) THEN RAISE insufficient_privilege; END IF;
     SELECT r.id INTO role_id_new FROM public.roles r WHERE r.organization_id=org AND r.name='Organization owner'
       AND NOT EXISTS(SELECT 1 FROM public.role_permissions rp JOIN public.permissions p ON rp.permission_id=p.id
            WHERE rp.role_id=r.id AND NOT public.covers_sites(org,actor,ARRAY[p.code]));
     IF NOT FOUND OR EXISTS(SELECT 1 FROM public.role_permissions rp JOIN public.permissions p ON p.id=rp.permission_id
       WHERE rp.role_id=role_id_new AND NOT public.covers_sites(org,employee,ARRAY[p.code])) THEN RAISE insufficient_privilege; END IF;
     INSERT INTO public.branches(organization_id,created_by,code,name,contact,timezone,numbering)
       VALUES(org,actor,body->>'code',body->>'name',body->'contact',body->>'timezone',coalesce(body->'numbering','[]'))
       RETURNING id INTO target;
     WITH made AS (INSERT INTO public.branch_memberships(organization_id,branch_id,membership_id)
       SELECT org,target,m.id FROM public.memberships m WHERE m.organization_id=org AND m.user_id IN (employee,actor)
       RETURNING id)
     INSERT INTO public.role_grants SELECT org,target,id,role_id_new FROM made;
   ELSE
     IF target IS DISTINCT FROM site THEN RAISE no_data_found; END IF;
     IF (body->>'active')::boolean=false AND NOT public.covers_sites(org,actor,ARRAY['branch.manage'])
        THEN RAISE insufficient_privilege; END IF;
     UPDATE public.branches SET name=coalesce(body->>'name',name),code=coalesce(body->>'code',code),
        contact=coalesce(body->'contact',contact),timezone=coalesce(body->>'timezone',timezone),
        numbering=coalesce(body->'numbering',numbering),active=coalesce((body->>'active')::boolean,active),
        version=version+1,updated_at=now() WHERE id=site AND organization_id=org AND version=expected;
     IF NOT FOUND THEN RAISE serialization_failure; END IF;
   END IF;
   SELECT jsonb_build_object('id',id,'code',code,'name',name,'contact',contact,'timezone',timezone,
      'numbering',numbering,'active',active,'version',version) INTO result FROM public.branches WHERE id=target;
 ELSIF cmd IN ('ENROLL','EDIT_EMPLOYEE','ASSIGN') THEN
   entity:='membership';
   IF cmd='ENROLL' THEN
     UPDATE public.operator_journal SET consumed_at=now() WHERE proof=(body->>'identityProofRef')::uuid
       AND organization_id=org AND login=body->>'login' AND consumed_at IS NULL AND created_at>now()-interval '24 hours'
       RETURNING subject_id INTO employee;
     IF NOT FOUND THEN RAISE insufficient_privilege; END IF;
     INSERT INTO public.memberships(organization_id,user_id,login,display_name,created_by)
       VALUES(org,employee,body->>'login',body->>'displayName',actor) RETURNING id INTO target;
   ELSE
     SELECT user_id INTO employee FROM public.memberships WHERE id=target AND organization_id=org;
     IF NOT FOUND THEN RAISE no_data_found; END IF;
     IF employee=actor THEN RAISE insufficient_privilege; END IF;
     before_data:=public.employee_view(org,site,target)-'displayName'-'login';
     IF cmd='EDIT_EMPLOYEE' THEN
       IF EXISTS(SELECT 1 FROM public.available_scopes(employee,target,NULL) s
           WHERE NOT public.covers_sites(org,actor,s.grants)) THEN RAISE insufficient_privilege; END IF;
       IF (body->>'active')::boolean=true AND EXISTS(
          SELECT 1 FROM public.branch_memberships b JOIN public.role_grants g ON g.branch_membership_id=b.id
          JOIN public.role_permissions rp ON rp.role_id=g.role_id JOIN public.permissions p ON p.id=rp.permission_id
          WHERE b.membership_id=target AND NOT public.covers_sites(org,actor,ARRAY[p.code]))
          THEN RAISE insufficient_privilege; END IF;
       UPDATE public.memberships SET display_name=coalesce(body->>'displayName',display_name),
          active=coalesce((body->>'active')::boolean,active),version=version+1,updated_at=now()
          WHERE organization_id=org AND id=target AND version=expected;
       IF NOT FOUND THEN RAISE serialization_failure; END IF;
     ELSE
       role_ids:=ARRAY(SELECT jsonb_array_elements_text(body->'roleIds')::uuid);
       IF cardinality(role_ids)<>(SELECT count(*) FROM public.roles r WHERE r.organization_id=org AND r.id=ANY(role_ids))
           THEN RAISE insufficient_privilege; END IF;
       SELECT id INTO bm FROM public.branch_memberships WHERE membership_id=target AND branch_id=site AND organization_id=org;
       IF EXISTS(SELECT 1 FROM public.role_permissions rp JOIN public.permissions p ON p.id=rp.permission_id
             WHERE (rp.role_id=ANY(role_ids) OR rp.role_id IN
                (SELECT g.role_id FROM public.role_grants g WHERE g.branch_membership_id=bm))
             AND NOT p.code=ANY(allowed)) THEN RAISE insufficient_privilege; END IF;
       IF EXISTS(SELECT 1 FROM public.roles r WHERE r.id=ANY(role_ids) AND r.privileged)
           AND NOT EXISTS(SELECT 1 FROM public.users WHERE id=employee AND active AND mfa_secret IS NOT NULL)
           THEN RAISE insufficient_privilege; END IF;
       UPDATE public.memberships SET version=version+1,updated_at=now()
           WHERE id=target AND organization_id=org AND version=expected AND active;
       IF NOT FOUND THEN RAISE serialization_failure; END IF;
       IF bm IS NULL THEN
         INSERT INTO public.branch_memberships(organization_id,branch_id,membership_id)
             VALUES(org,site,target) RETURNING id INTO bm;
       END IF;
       DELETE FROM public.role_grants WHERE organization_id=org AND branch_id=site AND branch_membership_id=bm;
       INSERT INTO public.role_grants SELECT org,site,bm,unnest(role_ids);
     END IF;
   END IF;
   result:=public.employee_view(org,site,target);
   after_data:=result-'displayName'-'login';
 ELSE
   entity:='role';
   codes:=ARRAY(SELECT jsonb_array_elements_text(body->'permissionCodes'));
   IF cardinality(codes)=0 OR cardinality(codes)<>(SELECT count(*) FROM public.permissions WHERE code=ANY(codes))
      OR NOT public.covers_sites(org,actor,codes) THEN RAISE insufficient_privilege; END IF;
   IF cmd='ADD_ROLE' THEN
     INSERT INTO public.roles(organization_id,name,created_by,privileged)
       VALUES(org,body->>'name',actor,codes && admin_codes[2:5]) RETURNING id INTO target;
   ELSE
     before_data:=public.role_view(org,target);
     IF before_data IS NULL THEN RAISE no_data_found; END IF;
     old_codes:=ARRAY(SELECT jsonb_array_elements_text(before_data->'permissionCodes'));
     IF before_data->>'name'='Organization owner' OR NOT public.covers_sites(org,actor,old_codes)
        OR EXISTS(SELECT 1 FROM public.role_grants g JOIN public.branch_memberships b ON b.id=g.branch_membership_id
           JOIN public.memberships m ON m.id=b.membership_id JOIN public.users u ON u.id=m.user_id
           JOIN public.branches br ON br.id=b.branch_id
           WHERE g.role_id=target AND (m.user_id=actor OR NOT br.active OR
              (codes && admin_codes[2:5] AND u.mfa_secret IS NULL))) THEN RAISE insufficient_privilege; END IF;
     UPDATE public.roles SET name=body->>'name',privileged=codes && admin_codes[2:5],
        version=version+1,updated_at=now() WHERE id=target AND organization_id=org AND version=expected;
     IF NOT FOUND THEN RAISE serialization_failure; END IF;
     DELETE FROM public.role_permissions WHERE organization_id=org AND role_id=target;
   END IF;
   INSERT INTO public.role_permissions SELECT org,target,id FROM public.permissions WHERE code=ANY(codes);
   result:=public.role_view(org,target);
   after_data:=result;
 END IF;

 IF NOT EXISTS(SELECT 1 FROM public.memberships m JOIN public.users u ON u.id=m.user_id
        WHERE m.organization_id=org AND m.active AND u.active AND u.mfa_secret IS NOT NULL
        AND public.covers_sites(org,u.id,admin_codes)) THEN RAISE serialization_failure; END IF;
 UPDATE public.auth_tickets SET authorization_version=(SELECT authorization_version FROM public.organizations WHERE id=org)
   WHERE id=ticket;
 INSERT INTO public.audit_events(organization_id,branch_id,actor_id,action,entity_type,entity_id,correlation_id,changes)
 VALUES(org,site,actor,cmd,entity,target,correlation,jsonb_build_object('before',before_data,'after',after_data,
    'version',result->'version','fields',ARRAY(SELECT jsonb_object_keys(body) EXCEPT SELECT 'identityProofRef')));
 INSERT INTO public.admin_receipts(organization_id,branch_id,actor_id,operation,result)
    VALUES(org,site,actor,cmd,result) RETURNING id INTO receipt;
 RETURN receipt;
END $$;
REVOKE ALL ON FUNCTION lock_administration(uuid,uuid),covers_sites(uuid,uuid,text[]),require_admin(text,boolean),
 employee_view(uuid,uuid,uuid),role_view(uuid,uuid),delegable_codes(),change_administration(text,uuid,jsonb,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION lock_administration(uuid,uuid),require_admin(text,boolean),employee_view(uuid,uuid,uuid),
 role_view(uuid,uuid),delegable_codes(),change_administration(text,uuid,jsonb,uuid) TO lab_runtime;

CREATE FUNCTION default_logo_allowed() RETURNS boolean LANGUAGE plpgsql SET search_path=pg_catalog AS $$
BEGIN
 PERFORM public.require_admin('template.manage',true);
 RETURN true;
END $$;
REVOKE ALL ON FUNCTION default_logo_allowed() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION default_logo_allowed() TO lab_runtime;
CREATE POLICY default_upload ON files FOR INSERT TO lab_runtime WITH CHECK (
 organization_id=nullif(current_setting('lab.org',true),'')::uuid AND branch_id IS NULL
 AND created_by=nullif(current_setting('lab.actor',true),'')::uuid
 AND EXISTS(SELECT 1 FROM verify_scope(nullif(current_setting('lab.ticket',true),'')::uuid,
    nullif(current_setting('lab.revision',true),'')::uuid,'template.manage'))
 AND CASE WHEN branch_id IS NULL THEN public.default_logo_allowed() ELSE false END
);
