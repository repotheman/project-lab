-- Spring Session JDBC PostgreSQL schema, version managed by Spring Boot.
CREATE TABLE spring_session (
 primary_id char(36) PRIMARY KEY, session_id char(36) NOT NULL UNIQUE,
 creation_time bigint NOT NULL, last_access_time bigint NOT NULL,
 max_inactive_interval int NOT NULL, expiry_time bigint NOT NULL, principal_name varchar(100)
);
CREATE INDEX spring_session_ix2 ON spring_session(expiry_time);
CREATE INDEX spring_session_ix3 ON spring_session(principal_name);
CREATE TABLE spring_session_attributes (
 session_primary_id char(36) REFERENCES spring_session(primary_id) ON DELETE CASCADE,
 attribute_name varchar(200), attribute_bytes bytea NOT NULL,
 PRIMARY KEY(session_primary_id,attribute_name)
);

CREATE TABLE users (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), password_hash text NOT NULL,
 active boolean NOT NULL DEFAULT true, security_epoch bigint NOT NULL DEFAULT 0,
 mfa_secret bytea, last_step bigint NOT NULL DEFAULT -1,
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE organizations (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), name text NOT NULL,
 hostname text NOT NULL UNIQUE CHECK(hostname=lower(hostname)),
 active boolean NOT NULL DEFAULT true, authorization_version bigint NOT NULL DEFAULT 0
);
CREATE TABLE branches (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), organization_id uuid NOT NULL REFERENCES organizations,
 name text NOT NULL, active boolean NOT NULL DEFAULT true,
 UNIQUE(organization_id,id), UNIQUE(organization_id,name)
);
CREATE TABLE memberships (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), organization_id uuid NOT NULL REFERENCES organizations,
 user_id uuid NOT NULL REFERENCES users, login text NOT NULL CHECK(login ~ '^[a-z0-9._-]{1,64}$'),
 display_name text NOT NULL, active boolean NOT NULL DEFAULT true,
 UNIQUE(organization_id,id), UNIQUE(organization_id,user_id), UNIQUE(organization_id,login)
);
CREATE INDEX memberships_user ON memberships(user_id);
CREATE TABLE roles (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), organization_id uuid NOT NULL REFERENCES organizations,
 name text NOT NULL, privileged boolean NOT NULL DEFAULT false,
 UNIQUE(organization_id,id), UNIQUE(organization_id,name)
);
CREATE TABLE permissions (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), code text UNIQUE NOT NULL
);
INSERT INTO permissions(code) VALUES ('workspace.read'),('audit.read'),('employee.manage'),
 ('organization.manage'),('branch.manage'),('role.manage'),('patient.read'),('patient.create'),
 ('estimate.create'),('estimate.read'),('estimate.cancel'),('estimate.convert'),('order.create'),
 ('invoice.create'),('payment.collect'),('sample.collect'),('result.enter'),('result.verify'),
 ('report.authorize'),('report.read'),('collections.read');
CREATE TABLE role_permissions (
 organization_id uuid NOT NULL, role_id uuid NOT NULL, permission_id uuid NOT NULL REFERENCES permissions,
 PRIMARY KEY(organization_id,role_id,permission_id),
 FOREIGN KEY(organization_id,role_id) REFERENCES roles(organization_id,id)
);
CREATE TABLE branch_memberships (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), organization_id uuid NOT NULL,
 branch_id uuid NOT NULL, membership_id uuid NOT NULL,
 FOREIGN KEY(organization_id,branch_id) REFERENCES branches(organization_id,id),
 FOREIGN KEY(organization_id,membership_id) REFERENCES memberships(organization_id,id),
 UNIQUE(organization_id,branch_id,id), UNIQUE(organization_id,branch_id,membership_id)
);
CREATE TABLE role_grants (
 organization_id uuid NOT NULL, branch_id uuid NOT NULL, branch_membership_id uuid NOT NULL, role_id uuid NOT NULL,
 PRIMARY KEY(organization_id,branch_id,branch_membership_id,role_id),
 FOREIGN KEY(organization_id,branch_id,branch_membership_id) REFERENCES branch_memberships(organization_id,branch_id,id),
 FOREIGN KEY(organization_id,role_id) REFERENCES roles(organization_id,id)
);

-- Auth tables are global identity infrastructure. The application role cannot inspect them.
CREATE TABLE auth_tickets (
 id uuid PRIMARY KEY, user_id uuid NOT NULL REFERENCES users, epoch bigint NOT NULL,
 hostname text NOT NULL, revision uuid NOT NULL, organization_id uuid, membership_id uuid, branch_id uuid,
 authorization_version bigint, locked boolean NOT NULL DEFAULT false,
 authenticated_at timestamptz NOT NULL DEFAULT now(), last_activity timestamptz NOT NULL DEFAULT now(),
 expires_at timestamptz NOT NULL,
 CHECK (num_nonnulls(organization_id,membership_id,branch_id) IN (0,3)),
 FOREIGN KEY(organization_id,membership_id) REFERENCES memberships(organization_id,id),
 FOREIGN KEY(organization_id,branch_id) REFERENCES branches(organization_id,id)
);
CREATE INDEX ticket_actor ON auth_tickets(user_id,expires_at);
CREATE TABLE login_limits (
 bucket text PRIMARY KEY, attempts int NOT NULL, updated_at timestamptz NOT NULL, blocked_until timestamptz
);
CREATE TABLE recovery_tokens (
 digest text PRIMARY KEY, user_id uuid NOT NULL REFERENCES users, expires_at timestamptz NOT NULL
);
CREATE INDEX recovery_user ON recovery_tokens(user_id);
CREATE TABLE security_events (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), actor_id uuid REFERENCES users, action text NOT NULL,
 correlation_id uuid, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE audit_events (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), organization_id uuid NOT NULL, branch_id uuid NOT NULL,
 actor_id uuid NOT NULL, action text NOT NULL, entity_type text NOT NULL, entity_id uuid NOT NULL,
 correlation_id uuid NOT NULL, created_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(organization_id,branch_id) REFERENCES branches(organization_id,id),
 FOREIGN KEY(organization_id,actor_id) REFERENCES memberships(organization_id,user_id)
);
CREATE INDEX audit_scope ON audit_events(organization_id,branch_id,created_at);
CREATE TABLE idempotency_records (
 organization_id uuid NOT NULL, branch_id uuid NOT NULL, actor_id uuid NOT NULL,
 operation text NOT NULL, request_key uuid NOT NULL, digest text NOT NULL,
 result_id uuid, created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(organization_id,branch_id,actor_id,operation,request_key),
 FOREIGN KEY(organization_id,branch_id) REFERENCES branches(organization_id,id),
 FOREIGN KEY(organization_id,actor_id) REFERENCES memberships(organization_id,user_id)
);

GRANT SELECT,INSERT,UPDATE,DELETE ON spring_session,spring_session_attributes,auth_tickets,
 login_limits,recovery_tokens TO lab_identity;
GRANT SELECT, UPDATE(password_hash,security_epoch,last_step) ON users TO lab_identity;
GRANT INSERT ON security_events TO lab_identity;
GRANT SELECT ON organizations,branches,memberships,roles,permissions,role_permissions,
 branch_memberships,role_grants TO lab_resolver;
GRANT SELECT(id,active,security_epoch,mfa_secret) ON users TO lab_resolver;
GRANT SELECT ON auth_tickets TO lab_resolver;
GRANT SELECT ON organizations,branches,memberships,roles,role_permissions,branch_memberships,
 role_grants,permissions TO lab_runtime;
GRANT INSERT ON audit_events TO lab_runtime;
GRANT SELECT,INSERT,UPDATE(result_id) ON idempotency_records TO lab_runtime;

-- Only provisioning/migrations have write authority over the identity graph.
CREATE FUNCTION bump_authority() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog AS $$
BEGIN
 IF TG_OP <> 'INSERT' THEN
   UPDATE public.organizations SET authorization_version=authorization_version+1 WHERE id=OLD.organization_id;
 END IF;
 IF TG_OP='INSERT' OR (TG_OP='UPDATE' AND NEW.organization_id<>OLD.organization_id) THEN
   UPDATE public.organizations SET authorization_version=authorization_version+1 WHERE id=NEW.organization_id;
 END IF;
 RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION bump_authority() FROM PUBLIC;

DO $$
DECLARE tab text; predicate text;
BEGIN
 FOREACH tab IN ARRAY ARRAY['organizations','branches','memberships','roles','role_permissions',
                            'branch_memberships','role_grants','audit_events','idempotency_records'] LOOP
   EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',tab);
   EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY',tab);
   EXECUTE format('CREATE POLICY provision ON %I TO lab_migrator USING (true) WITH CHECK (true)',tab);
   IF tab NOT IN ('audit_events','idempotency_records') THEN
     EXECUTE format('CREATE POLICY discover ON %I FOR SELECT TO lab_resolver USING (true)',tab);
     IF tab <> 'organizations' THEN
       EXECUTE format('CREATE TRIGGER authority AFTER INSERT OR UPDATE OR DELETE ON %I FOR EACH ROW EXECUTE FUNCTION bump_authority()',tab);
     END IF;
   END IF;
   predicate := (CASE WHEN tab='organizations' THEN 'id' ELSE 'organization_id' END)
      || ' = nullif(current_setting(''lab.org'',true),'''')::uuid';
   IF tab IN ('branches','branch_memberships','role_grants','audit_events','idempotency_records') THEN
     predicate := predicate || ' AND ' || (CASE WHEN tab='branches' THEN 'id' ELSE 'branch_id' END)
       || ' = nullif(current_setting(''lab.branch'',true),'''')::uuid';
   END IF;
   IF tab IN ('audit_events','idempotency_records') THEN
     predicate := predicate || ' AND actor_id=nullif(current_setting(''lab.actor'',true),'''')::uuid';
   END IF;
   EXECUTE format('CREATE POLICY scoped ON %I TO lab_runtime USING (%s) WITH CHECK (%s)',tab,predicate,predicate);
 END LOOP;
END $$;

-- Row-lock privilege for the resolver. No login or direct runtime grant.
GRANT UPDATE(authorization_version) ON organizations TO lab_resolver;
GRANT UPDATE(locked) ON auth_tickets TO lab_resolver;
GRANT UPDATE(security_epoch) ON users TO lab_resolver;
SET ROLE lab_resolver;
CREATE FUNCTION resolve_login(host text, alias_name text) RETURNS uuid
 LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT m.user_id FROM public.memberships m JOIN public.organizations o ON o.id=m.organization_id
 WHERE o.hostname=host AND m.login=alias_name AND m.active AND o.active
$$;

CREATE FUNCTION available_scopes(actor uuid, selected uuid, site uuid)
RETURNS TABLE(organization_id uuid,organization_name text,membership_id uuid,branch_id uuid,
 branch_name text,display_name text,authorization_version bigint,privileged boolean,grants text[])
 LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT o.id,o.name,m.id,b.id,b.name,m.display_name,o.authorization_version,
   bool_or(r.privileged OR p.code IN ('employee.manage','role.manage','organization.manage','branch.manage','report.authorize','refund.approve')),
   array_agg(DISTINCT p.code ORDER BY p.code)
 FROM public.memberships m
 JOIN public.organizations o ON o.id=m.organization_id AND o.active
 JOIN public.branch_memberships bm ON bm.organization_id=m.organization_id AND bm.membership_id=m.id
 JOIN public.branches b ON b.organization_id=o.id AND b.id=bm.branch_id AND b.active
 JOIN public.role_grants g ON (g.organization_id,g.branch_id,g.branch_membership_id)=(o.id,b.id,bm.id)
 JOIN public.roles r ON r.organization_id=o.id AND r.id=g.role_id
 JOIN public.role_permissions rp ON rp.organization_id=o.id AND rp.role_id=r.id
 JOIN public.permissions p ON p.id=rp.permission_id
 WHERE m.user_id=actor AND m.active AND (selected IS NULL OR m.id=selected) AND (site IS NULL OR b.id=site)
 GROUP BY o.id,m.id,b.id ORDER BY o.name,b.name
$$;

REVOKE ALL ON FUNCTION resolve_login(text,text), available_scopes(uuid,uuid,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION resolve_login(text,text),available_scopes(uuid,uuid,uuid) TO lab_identity;
CREATE FUNCTION verify_scope(ticket uuid, expected uuid, needed text)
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
 RETURN QUERY SELECT t.user_id,s.organization_id,s.branch_id,s.branch_name,t.authenticated_at
   FROM public.available_scopes(t.user_id,t.membership_id,t.branch_id) s
   WHERE s.organization_id=t.organization_id AND needed=ANY(s.grants);
END $$;
REVOKE ALL ON FUNCTION verify_scope(uuid,uuid,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION verify_scope(uuid,uuid,text) TO lab_runtime;
RESET ROLE;
