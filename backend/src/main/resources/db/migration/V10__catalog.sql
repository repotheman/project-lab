-- Phase 5A: Explicit organization-scoped catalog authority, org-scoped idempotency,
-- departments and inactive test definitions.
-- Clinical publication, parameters, ranges, specimens, packages and pricing remain gated
-- behind Q05, Q15b, Q08 and Q09.

INSERT INTO permissions(code) VALUES ('catalog.read'),('catalog.manage') ON CONFLICT DO NOTHING;

-- Explicit organization-level role grants (ADR-31).
-- Never derived from branch role grants across active branches.
CREATE TABLE organization_role_grants (
 organization_id uuid NOT NULL REFERENCES organizations,
 membership_id uuid NOT NULL,
 role_id uuid NOT NULL,
 granted_by uuid REFERENCES users,
 granted_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(organization_id,membership_id,role_id),
 FOREIGN KEY(organization_id,membership_id) REFERENCES memberships(organization_id,id),
 FOREIGN KEY(organization_id,role_id) REFERENCES roles(organization_id,id)
);
CREATE INDEX organization_role_grants_role ON organization_role_grants(organization_id,role_id);

CREATE TRIGGER authority
 AFTER INSERT OR UPDATE OR DELETE ON organization_role_grants
 FOR EACH ROW EXECUTE FUNCTION bump_authority();

ALTER TABLE organization_role_grants ENABLE ROW LEVEL SECURITY;
ALTER TABLE organization_role_grants FORCE ROW LEVEL SECURITY;
CREATE POLICY provision ON organization_role_grants TO lab_migrator USING (true) WITH CHECK (true);
CREATE POLICY discover ON organization_role_grants FOR SELECT TO lab_resolver USING (true);
CREATE POLICY scoped ON organization_role_grants FOR SELECT TO lab_runtime
 USING (organization_id=nullif(current_setting('lab.org',true),'')::uuid);
CREATE POLICY ticket_guard ON organization_role_grants AS RESTRICTIVE TO lab_runtime
 USING ((SELECT public.valid_runtime_scope()))
 WITH CHECK ((SELECT public.valid_runtime_scope()));
GRANT SELECT ON organization_role_grants TO lab_resolver,lab_runtime;

SET ROLE lab_resolver;
CREATE FUNCTION available_organization_grants(actor uuid, selected uuid) RETURNS text[]
 LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT coalesce(array_agg(DISTINCT p.code ORDER BY p.code),ARRAY[]::text[])
 FROM public.memberships m
 JOIN public.organizations o ON o.id=m.organization_id AND o.active
 JOIN public.organization_role_grants og ON og.organization_id=m.organization_id AND og.membership_id=m.id
 JOIN public.roles r ON r.organization_id=og.organization_id AND r.id=og.role_id
 JOIN public.role_permissions rp ON rp.organization_id=r.organization_id AND rp.role_id=r.id
 JOIN public.permissions p ON p.id=rp.permission_id
 WHERE m.user_id=actor AND m.active AND m.id=selected
$$;

CREATE FUNCTION verify_organization_scope(ticket uuid, expected uuid, needed text)
RETURNS TABLE(actor uuid, org uuid, branch uuid, label text, verified_at timestamptz)
 LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE t public.auth_tickets%ROWTYPE;
BEGIN
 SELECT * INTO t FROM public.auth_tickets WHERE id=ticket AND revision=expected
    AND NOT locked AND expires_at>clock_timestamp() FOR SHARE;
 IF NOT FOUND THEN RETURN; END IF;
 PERFORM 1 FROM public.users WHERE id=t.user_id AND active AND security_epoch=t.epoch FOR SHARE;
 IF NOT FOUND THEN RETURN; END IF;
 PERFORM 1 FROM public.organizations WHERE id=t.organization_id AND active
    AND authorization_version=t.authorization_version FOR SHARE;
 IF NOT FOUND THEN RETURN; END IF;
 IF NOT needed = ANY(public.available_organization_grants(t.user_id,t.membership_id)) THEN
    RETURN;
 END IF;
 RETURN QUERY SELECT t.user_id,s.organization_id,s.branch_id,s.branch_name,t.authenticated_at
   FROM public.available_scopes(t.user_id,t.membership_id,t.branch_id) s
   WHERE s.organization_id=t.organization_id;
END $$;

REVOKE ALL ON FUNCTION available_organization_grants(uuid,uuid),
 verify_organization_scope(uuid,uuid,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION available_organization_grants(uuid,uuid) TO lab_identity,lab_runtime;
GRANT EXECUTE ON FUNCTION verify_organization_scope(uuid,uuid,text) TO lab_runtime;
RESET ROLE;

-- Dedicated organization-scoped idempotency table so branch-scoped guarantees in
-- idempotency_records remain completely untouched.
CREATE TABLE organization_idempotency_records (
 organization_id uuid NOT NULL REFERENCES organizations,
 actor_id uuid NOT NULL,
 operation text NOT NULL,
 request_key uuid NOT NULL,
 digest text NOT NULL,
 result_id uuid,
 origin_branch_id uuid,
 created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(organization_id,actor_id,operation,request_key),
 FOREIGN KEY(organization_id,origin_branch_id) REFERENCES branches(organization_id,id),
 FOREIGN KEY(organization_id,actor_id) REFERENCES memberships(organization_id,user_id)
);
CREATE INDEX org_idempotency_created ON organization_idempotency_records(organization_id,created_at);

CREATE TRIGGER seal_org_replay BEFORE UPDATE OF result_id ON organization_idempotency_records
 FOR EACH ROW EXECUTE FUNCTION keep_replay_result();

ALTER TABLE organization_idempotency_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE organization_idempotency_records FORCE ROW LEVEL SECURITY;
CREATE POLICY provision ON organization_idempotency_records TO lab_migrator USING (true) WITH CHECK (true);
CREATE POLICY scoped ON organization_idempotency_records TO lab_runtime
 USING (organization_id=nullif(current_setting('lab.org',true),'')::uuid
    AND actor_id=nullif(current_setting('lab.actor',true),'')::uuid)
 WITH CHECK (organization_id=nullif(current_setting('lab.org',true),'')::uuid
    AND actor_id=nullif(current_setting('lab.actor',true),'')::uuid);
CREATE POLICY ticket_guard ON organization_idempotency_records AS RESTRICTIVE TO lab_runtime
 USING ((SELECT public.valid_runtime_scope()))
 WITH CHECK ((SELECT public.valid_runtime_scope()));
GRANT SELECT,INSERT,UPDATE(result_id) ON organization_idempotency_records TO lab_runtime;

-- Organization-owned departments with immutable business code.
CREATE TABLE departments (
 id uuid PRIMARY KEY,
 organization_id uuid NOT NULL REFERENCES organizations,
 code text NOT NULL CHECK (code ~ '^[A-Z0-9_-]{1,24}$'),
 name text NOT NULL CHECK (btrim(name) <> '' AND length(name) <= 120),
 active boolean NOT NULL DEFAULT true,
 version bigint NOT NULL DEFAULT 0 CHECK (version >= 0),
 created_at timestamptz NOT NULL DEFAULT now(),
 created_by uuid NOT NULL REFERENCES users,
 updated_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE (organization_id,id),
 UNIQUE (organization_id,code)
);
CREATE INDEX department_directory ON departments(organization_id,created_at,id);
CREATE INDEX department_names ON departments(organization_id,lower(name) text_pattern_ops);

-- Organization-owned test definitions. Phase 5A strictly enforces inactive state and immutable code.
-- Phase 5B forward migration will relax CHECK (NOT active) with an approved-version guard after Q05/Q15b.
CREATE TABLE tests (
 id uuid PRIMARY KEY,
 organization_id uuid NOT NULL REFERENCES organizations,
 code text NOT NULL CHECK (code ~ '^[A-Z0-9_-]{1,24}$'),
 name text NOT NULL CHECK (btrim(name) <> '' AND length(name) <= 160),
 department_id uuid NOT NULL,
 active boolean NOT NULL DEFAULT false CHECK (NOT active),
 version bigint NOT NULL DEFAULT 0 CHECK (version >= 0),
 created_at timestamptz NOT NULL DEFAULT now(),
 created_by uuid NOT NULL REFERENCES users,
 updated_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE (organization_id,id),
 UNIQUE (organization_id,code),
 FOREIGN KEY (organization_id,department_id) REFERENCES departments(organization_id,id)
);
CREATE INDEX test_directory ON tests(organization_id,created_at,id);
CREATE INDEX test_department ON tests(organization_id,department_id,active);
CREATE INDEX test_names ON tests(organization_id,lower(name) text_pattern_ops);

DO $$
DECLARE tab text;
BEGIN
 FOREACH tab IN ARRAY ARRAY['departments','tests'] LOOP
   EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',tab);
   EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY',tab);
   EXECUTE format('CREATE POLICY provision ON %I TO lab_migrator USING (true) WITH CHECK (true)',tab);
   EXECUTE format('CREATE POLICY scoped ON %I TO lab_runtime USING
      (organization_id=nullif(current_setting(''lab.org'',true),'''')::uuid)
      WITH CHECK (organization_id=nullif(current_setting(''lab.org'',true),'''')::uuid)',tab);
   EXECUTE format('CREATE POLICY ticket_guard ON %I AS RESTRICTIVE TO lab_runtime
      USING ((SELECT public.valid_runtime_scope()))
      WITH CHECK ((SELECT public.valid_runtime_scope()))',tab);
 END LOOP;
END $$;

-- Column-level UPDATE grants enforce immutable code (departments & tests) and inactive state (tests).
-- No DELETE grant (no hard deletion).
GRANT SELECT,INSERT ON departments,tests TO lab_runtime;
GRANT UPDATE(name,active,version,updated_at) ON departments TO lab_runtime;
GRANT UPDATE(name,department_id,version,updated_at) ON tests TO lab_runtime;
