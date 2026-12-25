-- Keep V36 account-derived placeholders for provenance, but exclude them from verified identity.
ALTER TABLE access_people ADD COLUMN verified boolean NOT NULL DEFAULT true;
ALTER TABLE operator_journal ADD COLUMN verified_access_person_id uuid
 CHECK (verified_access_person_id IS NULL OR (proof IS NOT NULL AND verified_access_person_id <> operator_ref));

UPDATE access_people p SET verified = false
 FROM memberships m, operator_journal j
 WHERE (m.organization_id, m.id) = (p.organization_id, p.membership_id)
   AND (j.organization_id, j.subject_id, j.login) = (m.organization_id, m.user_id, m.login)
   AND j.proof = p.evidence_ref AND j.consumed_at IS NOT NULL
   AND p.person_id = m.user_id;

CREATE FUNCTION guard_verified_access_person() RETURNS trigger
 LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
 IF OLD.verified THEN
   RAISE insufficient_privilege USING MESSAGE = 'VERIFIED_PERSON_IMMUTABLE';
 END IF;
 IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION guard_verified_access_person() FROM PUBLIC;

CREATE TRIGGER verified_person_immutable BEFORE UPDATE OR DELETE ON access_people
 FOR EACH ROW EXECUTE FUNCTION guard_verified_access_person();
CREATE TRIGGER authority AFTER INSERT OR UPDATE OR DELETE ON access_people
 FOR EACH ROW EXECUTE FUNCTION bump_authority();

CREATE FUNCTION require_verified_access_person(org uuid, member uuid) RETURNS uuid
 LANGUAGE plpgsql STABLE SET search_path = pg_catalog AS $$
DECLARE person uuid;
BEGIN
 SELECT p.person_id INTO person FROM public.access_people p
  WHERE p.organization_id = org AND p.membership_id = member AND p.verified;
 IF NOT FOUND THEN RAISE insufficient_privilege USING MESSAGE = 'VERIFIED_PERSON_REQUIRED'; END IF;
 RETURN person;
END $$;
REVOKE ALL ON FUNCTION require_verified_access_person(uuid, uuid) FROM PUBLIC;

-- All bounded callers must establish distinct verified people before changing employee access.
CREATE OR REPLACE FUNCTION access_same_person(org uuid, actor_member uuid, target_member uuid) RETURNS boolean
 LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE actor_person uuid; target_person uuid;
BEGIN
 IF actor_member = target_member OR EXISTS (
    SELECT 1 FROM public.memberships a JOIN public.memberships b
      ON a.organization_id = b.organization_id AND a.user_id = b.user_id
     WHERE a.organization_id = org AND a.id = actor_member AND b.id = target_member
 ) THEN RETURN true; END IF;
 actor_person := public.require_verified_access_person(org, actor_member);
 target_person := public.require_verified_access_person(org, target_member);
 RETURN actor_person = target_person;
END $$;

-- A committed cutover is forward-only. Recovery restores bounded setup with verified operator evidence.
CREATE FUNCTION guard_bounded_access_mode() RETURNS trigger
 LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
 IF TG_OP = 'DELETE' THEN
   IF OLD.bounded_assignment THEN
     RAISE insufficient_privilege USING MESSAGE = 'BOUNDED_ASSIGNMENT_CANNOT_BE_DISABLED';
   END IF;
   RETURN OLD;
 END IF;
 IF OLD.bounded_assignment AND (NOT NEW.bounded_assignment OR OLD.organization_id <> NEW.organization_id) THEN
   RAISE insufficient_privilege USING MESSAGE = 'BOUNDED_ASSIGNMENT_CANNOT_BE_DISABLED';
 END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION guard_bounded_access_mode() FROM PUBLIC;

CREATE TRIGGER bounded_access_forward_only BEFORE UPDATE OR DELETE ON access_org_config
 FOR EACH ROW EXECUTE FUNCTION guard_bounded_access_mode();

-- Old V36 databases can already contain history with the flag off. Freeze delegation
-- in that state, including where the only remaining grants are revoked.
CREATE FUNCTION bounded_access_recovery_required(org uuid) RETURNS boolean
 LANGUAGE sql STABLE SET search_path = pg_catalog AS $$
 SELECT EXISTS (SELECT 1 FROM public.access_assignment_scopes s WHERE s.organization_id = org)
     OR EXISTS (SELECT 1 FROM public.employee_permission_grants g WHERE g.organization_id = org)
     OR EXISTS (SELECT 1 FROM public.employee_permission_restrictions d WHERE d.organization_id = org)
     OR EXISTS (SELECT 1 FROM public.operator_journal j WHERE j.organization_id = org
                  AND j.intent @> '{"operation":"ACCESS_SCOPE","bounded":true}'::jsonb)
$$;
REVOKE ALL ON FUNCTION bounded_access_recovery_required(uuid) FROM PUBLIC;

-- Sessions issued before the corrected policy must establish a fresh context.
UPDATE organizations o SET authorization_version = authorization_version + 1
 WHERE bounded_assignment_active(o.id) OR bounded_access_recovery_required(o.id);

-- Replace the V36 compatibility command while retaining its call contract and grants.
CREATE OR REPLACE FUNCTION change_administration(cmd text, target uuid, body jsonb, correlation uuid) RETURNS uuid
 LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
 org uuid := nullif(current_setting('lab.org', true), '')::uuid;
 site uuid := nullif(current_setting('lab.branch', true), '')::uuid;
 actor uuid := nullif(current_setting('lab.actor', true), '')::uuid;
 ticket uuid := nullif(current_setting('lab.ticket', true), '')::uuid;
 admin_member uuid;
 is_bounded boolean;
 needed text; entity text; before_data jsonb := '{}'; after_data jsonb := '{}'; result jsonb;
 new_version bigint; receipt uuid; employee uuid; bm uuid; role_id_new uuid;
 verified_person uuid; verification_evidence uuid;
 role_ids uuid[]; codes text[]; allowed text[]; old_codes text[];
 added text[]; removed text[]; c text; b_rec record; auth_id uuid;
 affected_members uuid[] := ARRAY[]::uuid[];
 expected bigint := (body->>'expectedVersion')::bigint;
 admin_codes text[] := ARRAY['workspace.read','branch.manage','employee.manage','organization.manage','role.manage'];
 priv_codes text[] := ARRAY['employee.manage','role.manage','organization.manage','branch.manage',
                            'report.authorize','refund.approve','price.manage','discount.manage','discount.restrict'];
BEGIN
 needed := CASE WHEN cmd = 'PROFILE' THEN 'organization.manage'
    WHEN cmd IN ('ADD_BRANCH','EDIT_BRANCH') THEN 'branch.manage'
    WHEN cmd IN ('ENROLL','EDIT_EMPLOYEE','ASSIGN') THEN 'employee.manage'
    WHEN cmd IN ('ADD_ROLE','EDIT_ROLE') THEN 'role.manage' END;
 -- Serialize with ACCESS_SCOPE before revalidating the runtime ticket and mode.
 PERFORM pg_advisory_xact_lock(hashtextextended(org::text, 310));
 PERFORM public.require_admin(needed, cmd NOT IN ('ASSIGN','EDIT_BRANCH'));
 is_bounded := public.bounded_assignment_active(org);
 IF cmd NOT IN ('PROFILE','ENROLL') THEN
   IF NOT is_bounded AND public.bounded_access_recovery_required(org) THEN
     RAISE insufficient_privilege USING MESSAGE = 'BOUNDED_ACCESS_RECOVERY_REQUIRED';
   END IF;
   IF is_bounded THEN
     PERFORM public.require_verified_access_person(org, (
       SELECT m.id FROM public.memberships m WHERE m.organization_id = org AND m.user_id = actor AND m.active
     ));
   END IF;
 END IF;
 SELECT id INTO admin_member FROM public.memberships WHERE organization_id = org AND user_id = actor AND active;
 SELECT s.grants INTO allowed FROM public.available_scopes(actor, NULL, site) s WHERE s.organization_id = org;

 IF is_bounded AND cmd IN ('ADD_ROLE','EDIT_ROLE','ASSIGN','ADD_BRANCH') THEN
   IF NOT public.has_fresh_totp(300) THEN RAISE insufficient_privilege USING MESSAGE = 'FRESH_MFA_REQUIRED'; END IF;
 END IF;

 IF cmd = 'PROFILE' THEN
   entity := 'organization'; target := org;
   IF body->>'logoId' IS NOT NULL AND NOT EXISTS(
       SELECT 1 FROM public.files WHERE organization_id = org AND branch_id IS NULL AND id = (body->>'logoId')::uuid
        AND purpose = 'LOGO') THEN RAISE no_data_found; END IF;
   INSERT INTO public.organization_config(organization_id, created_by) VALUES(org, actor) ON CONFLICT DO NOTHING;
   UPDATE public.organization_config SET contact = coalesce(body->'contact', contact),
     registration = coalesce(body->>'registration', registration), accreditation = coalesce(body->>'accreditation', accreditation),
     currency = coalesce(body->>'currency', currency), timezone = coalesce(body->>'timezone', timezone),
     mobile_required = coalesce((body->>'mobileRequired')::boolean, mobile_required),
     logo_id = coalesce((body->>'logoId')::uuid, logo_id), numbering = coalesce(body->'numbering', numbering),
     version = version + 1, updated_at = now() WHERE organization_id = org AND version = expected RETURNING version INTO new_version;
   IF NOT FOUND THEN RAISE serialization_failure; END IF;
   UPDATE public.organizations SET name = coalesce(body->>'name', name) WHERE id = org;
   SELECT jsonb_build_object('id', org, 'name', o.name, 'contact', c.contact, 'registration', c.registration,
     'accreditation', c.accreditation, 'currency', c.currency, 'timezone', c.timezone, 'mobileRequired', c.mobile_required,
     'logoId', c.logo_id, 'numbering', c.numbering, 'version', c.version) INTO result
   FROM public.organization_config c JOIN public.organizations o ON o.id = c.organization_id WHERE o.id = org;

 ELSIF cmd IN ('ADD_BRANCH','EDIT_BRANCH') THEN
   entity := 'branch';
   IF cmd = 'ADD_BRANCH' THEN
     SELECT user_id INTO employee FROM public.memberships WHERE id = (body->>'managerId')::uuid AND organization_id = org AND active;
     IF is_bounded AND employee IS NOT NULL THEN
       PERFORM public.require_verified_access_person(org, (body->>'managerId')::uuid);
     END IF;
     IF employee IS NULL OR NOT public.covers_sites(org, employee, admin_codes)
        OR NOT public.covers_sites(org, actor, admin_codes) THEN RAISE insufficient_privilege; END IF;
     SELECT r.id INTO role_id_new FROM public.roles r WHERE r.organization_id = org AND r.name = 'Organization owner'
       AND NOT EXISTS(SELECT 1 FROM public.role_permissions rp JOIN public.permissions p ON rp.permission_id = p.id
            WHERE rp.role_id = r.id AND NOT public.covers_sites(org, actor, ARRAY[p.code]));
     IF NOT FOUND OR EXISTS(SELECT 1 FROM public.role_permissions rp JOIN public.permissions p ON p.id = rp.permission_id
       WHERE rp.role_id = role_id_new AND NOT public.covers_sites(org, employee, ARRAY[p.code])) THEN RAISE insufficient_privilege; END IF;
     INSERT INTO public.branches(organization_id, created_by, code, name, contact, timezone, numbering)
       VALUES(org, actor, body->>'code', body->>'name', body->'contact', body->>'timezone', coalesce(body->'numbering', '[]'))
       RETURNING id INTO target;
     -- Note: newly created branch intentionally receives ZERO access_assignment_scopes automatically.
     WITH made AS (INSERT INTO public.branch_memberships(organization_id, branch_id, membership_id)
       SELECT org, target, m.id FROM public.memberships m WHERE m.organization_id = org AND m.user_id IN (employee, actor)
       RETURNING id)
     INSERT INTO public.role_grants SELECT org, target, id, role_id_new FROM made;
   ELSE
     IF target IS DISTINCT FROM site THEN RAISE no_data_found; END IF;
     IF is_bounded AND (body->>'active') IS NOT NULL AND NOT public.has_fresh_totp(300) THEN
       RAISE insufficient_privilege USING MESSAGE = 'FRESH_MFA_REQUIRED';
     END IF;
     IF (body->>'active')::boolean = false AND NOT public.covers_sites(org, actor, ARRAY['branch.manage'])
        THEN RAISE insufficient_privilege; END IF;
     UPDATE public.branches SET name = coalesce(body->>'name', name), code = coalesce(body->>'code', code),
        contact = coalesce(body->'contact', contact), timezone = coalesce(body->>'timezone', timezone),
        numbering = coalesce(body->'numbering', numbering), active = coalesce((body->>'active')::boolean, active),
        version = version + 1, updated_at = now() WHERE id = site AND organization_id = org AND version = expected;
     IF NOT FOUND THEN RAISE serialization_failure; END IF;
   END IF;
   SELECT jsonb_build_object('id', id, 'code', code, 'name', name, 'contact', contact, 'timezone', timezone,
      'numbering', numbering, 'active', active, 'version', version) INTO result FROM public.branches WHERE id = target;

 ELSIF cmd IN ('ENROLL','EDIT_EMPLOYEE','ASSIGN') THEN
   entity := 'membership';
   IF cmd = 'ENROLL' THEN
     UPDATE public.operator_journal SET consumed_at = now() WHERE proof = (body->>'identityProofRef')::uuid
       AND organization_id = org AND login = body->>'login' AND consumed_at IS NULL AND created_at > now() - interval '24 hours'
       RETURNING subject_id, verified_access_person_id, evidence_ref
         INTO employee, verified_person, verification_evidence;
     IF NOT FOUND THEN RAISE insufficient_privilege; END IF;
     INSERT INTO public.memberships(organization_id, user_id, login, display_name, created_by)
       VALUES(org, employee, body->>'login', body->>'displayName', actor) RETURNING id INTO target;
     IF verified_person IS NOT NULL THEN
       INSERT INTO public.access_people(organization_id, membership_id, person_id, evidence_ref)
       VALUES(org, target, verified_person, verification_evidence);
     END IF;
   ELSE
     SELECT user_id INTO employee FROM public.memberships WHERE id = target AND organization_id = org;
     IF NOT FOUND THEN RAISE no_data_found; END IF;
     IF employee = actor OR (is_bounded AND public.access_same_person(org, admin_member, target)) THEN
       RAISE insufficient_privilege;
     END IF;
     before_data := public.employee_view(org, site, target) - 'displayName' - 'login';
     affected_members := ARRAY[target];
     IF cmd = 'EDIT_EMPLOYEE' THEN
       IF is_bounded THEN
         IF (body->>'active') IS NOT NULL THEN
           IF NOT public.has_fresh_totp(300) THEN RAISE insufficient_privilege USING MESSAGE = 'FRESH_MFA_REQUIRED'; END IF;
           FOR b_rec IN
             SELECT DISTINCT br.branch_id
               FROM (
                 SELECT NULL::uuid AS branch_id
                  WHERE EXISTS (SELECT 1 FROM public.organization_role_grants og WHERE og.organization_id = org AND og.membership_id = target)
                     OR EXISTS (SELECT 1 FROM public.employee_permission_grants eg WHERE eg.organization_id = org AND eg.membership_id = target AND eg.branch_id IS NULL AND eg.active)
                 UNION
                 SELECT bm.branch_id FROM public.branch_memberships bm WHERE bm.organization_id = org AND bm.membership_id = target
               ) br
           LOOP
             codes := public.access_member_codes_at_scope(org, target, b_rec.branch_id);
             FOREACH c IN ARRAY codes LOOP
               IF (body->>'active')::boolean AND EXISTS (
                 SELECT 1 FROM public.access_permission_catalog p WHERE p.code = c AND p.requires_mfa
               ) AND NOT EXISTS (
                 SELECT 1 FROM public.users u WHERE u.id = employee AND u.active AND u.mfa_secret IS NOT NULL
               ) THEN RAISE insufficient_privilege USING MESSAGE = 'MFA_REQUIRED'; END IF;
               -- Suspend checks REVOKE; reactivate checks GRANT.
               auth_id := public.access_require_scope(
                 org, admin_member, b_rec.branch_id, c,
                 CASE WHEN (body->>'active')::boolean THEN 'GRANT' ELSE 'REVOKE' END, true);
             END LOOP;
           END LOOP;
         END IF;
       ELSE
         -- Branch grants do not enumerate organization-role bindings, even on reactivation.
         IF NOT public.access_member_codes_at_scope(org, target, NULL)
                <@ public.available_organization_grants(actor, admin_member) THEN
           RAISE insufficient_privilege;
         END IF;
         IF EXISTS(SELECT 1 FROM public.available_scopes(employee, target, NULL) s
             WHERE NOT public.covers_sites(org, actor, s.grants)) THEN RAISE insufficient_privilege; END IF;
         IF (body->>'active')::boolean = true AND EXISTS(
            SELECT 1 FROM public.branch_memberships b JOIN public.role_grants g ON g.branch_membership_id = b.id
            JOIN public.role_permissions rp ON rp.role_id = g.role_id JOIN public.permissions p ON p.id = rp.permission_id
            WHERE b.membership_id = target AND NOT public.covers_sites(org, actor, ARRAY[p.code]))
            THEN RAISE insufficient_privilege; END IF;
       END IF;
       UPDATE public.memberships SET display_name = coalesce(body->>'displayName', display_name),
          active = coalesce((body->>'active')::boolean, active), version = version + 1, updated_at = now()
          WHERE organization_id = org AND id = target AND version = expected;
       IF NOT FOUND THEN RAISE serialization_failure; END IF;
     ELSE
       -- ASSIGN (legacy PUT /employees/{id}/roles)
       role_ids := ARRAY(SELECT jsonb_array_elements_text(body->'roleIds')::uuid);
       IF cardinality(role_ids) <> (SELECT count(*) FROM public.roles r WHERE r.organization_id = org AND r.id = ANY(role_ids) AND r.active)
           THEN RAISE insufficient_privilege; END IF;
       SELECT id INTO bm FROM public.branch_memberships WHERE membership_id = target AND branch_id = site AND organization_id = org;
       IF is_bounded THEN
         SELECT coalesce(array_agg(DISTINCT p.code ORDER BY p.code), ARRAY[]::text[]) INTO old_codes
           FROM public.role_grants g
           JOIN public.roles r ON r.organization_id = g.organization_id AND r.id = g.role_id AND r.active
           JOIN public.role_permissions rp ON rp.organization_id = r.organization_id AND rp.role_id = r.id
           JOIN public.permissions p ON p.id = rp.permission_id
          WHERE g.organization_id = org AND g.branch_id = site AND g.branch_membership_id = bm;
         SELECT coalesce(array_agg(DISTINCT p.code ORDER BY p.code), ARRAY[]::text[]) INTO codes
           FROM public.role_permissions rp JOIN public.permissions p ON p.id = rp.permission_id
          WHERE rp.organization_id = org AND rp.role_id = ANY(role_ids);
         added := ARRAY(SELECT x FROM unnest(codes) x WHERE NOT x = ANY(old_codes));
         removed := ARRAY(SELECT x FROM unnest(old_codes) x WHERE NOT x = ANY(codes));
         -- Legacy PUT /employees/{id}/roles is ordinary-only and strictly enforces access_assignment_scopes!
         FOREACH c IN ARRAY added LOOP
           PERFORM public.access_require_scope(org, admin_member, site, c, 'GRANT', false);
         END LOOP;
         FOREACH c IN ARRAY removed LOOP
           PERFORM public.access_require_scope(org, admin_member, site, c, 'REVOKE', false);
         END LOOP;
       ELSE
         IF EXISTS(SELECT 1 FROM public.role_permissions rp JOIN public.permissions p ON p.id = rp.permission_id
               WHERE (rp.role_id = ANY(role_ids) OR rp.role_id IN
                  (SELECT g.role_id FROM public.role_grants g WHERE g.branch_membership_id = bm))
               AND NOT p.code = ANY(allowed)) THEN RAISE insufficient_privilege; END IF;
       END IF;
       IF EXISTS(SELECT 1 FROM public.roles r WHERE r.id = ANY(role_ids) AND r.privileged)
           AND NOT EXISTS(SELECT 1 FROM public.users WHERE id = employee AND active AND mfa_secret IS NOT NULL)
           THEN RAISE insufficient_privilege; END IF;
       UPDATE public.memberships SET version = version + 1, updated_at = now()
           WHERE id = target AND organization_id = org AND version = expected AND active;
       IF NOT FOUND THEN RAISE serialization_failure; END IF;
       IF bm IS NULL THEN
         INSERT INTO public.branch_memberships(organization_id, branch_id, membership_id)
             VALUES(org, site, target) RETURNING id INTO bm;
       END IF;
       DELETE FROM public.role_grants WHERE organization_id = org AND branch_id = site AND branch_membership_id = bm;
       INSERT INTO public.role_grants SELECT org, site, bm, unnest(role_ids);
     END IF;
   END IF;
   result := public.employee_view(org, site, target);
   after_data := result - 'displayName' - 'login';

 ELSE
   -- ADD_ROLE / EDIT_ROLE (legacy /roles routes obey D-7 when bounded_assignment_active(org)!)
   entity := 'role';
   codes := ARRAY(SELECT jsonb_array_elements_text(body->'permissionCodes'));
   IF cardinality(codes) = 0 OR cardinality(codes) <> (SELECT count(*) FROM public.permissions WHERE code = ANY(codes)) THEN
     RAISE insufficient_privilege;
   END IF;
   IF is_bounded THEN
     IF cmd = 'ADD_ROLE' THEN
       FOREACH c IN ARRAY codes LOOP
         PERFORM public.access_any_scope_id(org, admin_member, c, 'GRANT', false);
       END LOOP;
       INSERT INTO public.roles(organization_id, name, created_by, privileged)
         VALUES(org, body->>'name', actor, codes && priv_codes) RETURNING id INTO target;
     ELSE
       before_data := public.access_role_view(org, target);
       IF before_data IS NULL THEN RAISE no_data_found; END IF;
       IF before_data->>'name' = 'Organization owner' OR (before_data->>'isTemplate')::boolean THEN
         RAISE insufficient_privilege;
       END IF;
       old_codes := ARRAY(SELECT jsonb_array_elements_text(before_data->'permissionCodes'));
       added := ARRAY(SELECT x FROM unnest(codes) x WHERE NOT x = ANY(old_codes));
       removed := ARRAY(SELECT x FROM unnest(old_codes) x WHERE NOT x = ANY(codes));
       FOR b_rec IN
         SELECT bm.membership_id, g.branch_id
           FROM public.role_grants g
           JOIN public.branch_memberships bm
             ON (bm.organization_id, bm.branch_id, bm.id) = (g.organization_id, g.branch_id, g.branch_membership_id)
          WHERE g.organization_id = org AND g.role_id = target
         UNION ALL
         SELECT og.membership_id, NULL::uuid AS branch_id
           FROM public.organization_role_grants og
          WHERE og.organization_id = org AND og.role_id = target
       LOOP
         IF public.access_same_person(org, admin_member, b_rec.membership_id) THEN RAISE insufficient_privilege; END IF;
         affected_members := array_append(affected_members, b_rec.membership_id);
         FOREACH c IN ARRAY added LOOP PERFORM public.access_require_scope(org, admin_member, b_rec.branch_id, c, 'GRANT', false); END LOOP;
         FOREACH c IN ARRAY removed LOOP PERFORM public.access_require_scope(org, admin_member, b_rec.branch_id, c, 'REVOKE', false); END LOOP;
       END LOOP;
       IF cardinality(affected_members) = 0 THEN
         FOREACH c IN ARRAY added LOOP PERFORM public.access_any_scope_id(org, admin_member, c, 'GRANT', false); END LOOP;
         FOREACH c IN ARRAY removed LOOP PERFORM public.access_any_scope_id(org, admin_member, c, 'REVOKE', false); END LOOP;
       END IF;
       UPDATE public.roles SET name = body->>'name', privileged = codes && priv_codes,
          version = version + 1, updated_at = now() WHERE id = target AND organization_id = org AND version = expected;
       IF NOT FOUND THEN RAISE serialization_failure; END IF;
       DELETE FROM public.role_permissions WHERE organization_id = org AND role_id = target;
     END IF;
   ELSE
     IF NOT public.covers_sites(org, actor, codes) THEN RAISE insufficient_privilege; END IF;
     IF cmd = 'ADD_ROLE' THEN
       INSERT INTO public.roles(organization_id, name, created_by, privileged)
         VALUES(org, body->>'name', actor, codes && admin_codes[2:5]) RETURNING id INTO target;
     ELSE
       before_data := public.role_view(org, target);
       IF before_data IS NULL THEN RAISE no_data_found; END IF;
       old_codes := ARRAY(SELECT jsonb_array_elements_text(before_data->'permissionCodes'));
       IF before_data->>'name' = 'Organization owner' OR NOT public.covers_sites(org, actor, old_codes)
          OR EXISTS (SELECT 1 FROM public.organization_role_grants og
                      WHERE og.organization_id = org AND og.role_id = target)
          OR EXISTS(SELECT 1 FROM public.role_grants g JOIN public.branch_memberships b ON b.id = g.branch_membership_id
             JOIN public.memberships m ON m.id = b.membership_id JOIN public.users u ON u.id = m.user_id
             JOIN public.branches br ON br.id = b.branch_id
             WHERE g.role_id = target AND (m.user_id = actor OR NOT br.active OR
                (codes && admin_codes[2:5] AND u.mfa_secret IS NULL))) THEN RAISE insufficient_privilege; END IF;
       UPDATE public.roles SET name = body->>'name', privileged = codes && admin_codes[2:5],
          version = version + 1, updated_at = now() WHERE id = target AND organization_id = org AND version = expected;
       IF NOT FOUND THEN RAISE serialization_failure; END IF;
       DELETE FROM public.role_permissions WHERE organization_id = org AND role_id = target;
     END IF;
   END IF;
   INSERT INTO public.role_permissions SELECT org, target, id FROM public.permissions WHERE code = ANY(codes);
   result := public.role_view(org, target);
   after_data := result;
 END IF;

 PERFORM public.access_ensure_last_admin(org);

 IF cardinality(affected_members) > 0 THEN
   FOREACH employee IN ARRAY ARRAY(SELECT DISTINCT unnest(affected_members)) LOOP
     PERFORM public.access_invalidate_member_tickets(org, employee);
   END LOOP;
 END IF;
 UPDATE public.auth_tickets SET authorization_version = (SELECT authorization_version FROM public.organizations WHERE id = org)
   WHERE id = ticket;
 INSERT INTO public.audit_events(organization_id, branch_id, actor_id, action, entity_type, entity_id, correlation_id, changes)
 VALUES(org, site, actor, cmd, entity, target, correlation, jsonb_build_object('before', before_data, 'after', after_data,
    'version', result->'version', 'fields', ARRAY(SELECT jsonb_object_keys(body) EXCEPT SELECT 'identityProofRef')));
 INSERT INTO public.admin_receipts(organization_id, branch_id, actor_id, operation, result)
    VALUES(org, site, actor, cmd, result) RETURNING id INTO receipt;
 RETURN receipt;
END $$;

