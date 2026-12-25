-- Capture a consistent second snapshot. V11 is historical, not the upgrade source.
-- BINDING preserves the original assignment scope, never an implicit org grant.
LOCK TABLE roles,role_permissions,role_grants,organization_role_grants,branch_memberships,permissions IN SHARE MODE;

CREATE TABLE role_revisions (
    organization_id uuid NOT NULL,
    role_id uuid NOT NULL,
    revision bigint NOT NULL CHECK (revision>0),
    source_version bigint NOT NULL,
    name text NOT NULL,
    privileged boolean NOT NULL,
    origin text NOT NULL CHECK (origin='LEGACY'),
    captured_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY(organization_id,role_id,revision),
    FOREIGN KEY(organization_id,role_id) REFERENCES roles(organization_id,id)
);
CREATE TABLE role_revision_entries (
    organization_id uuid NOT NULL,
    role_id uuid NOT NULL,
    revision bigint NOT NULL,
    code text NOT NULL REFERENCES authority_registry(code),
    scope text NOT NULL CHECK (scope='BINDING'),
    PRIMARY KEY(organization_id,role_id,revision,code,scope),
    FOREIGN KEY(organization_id,role_id,revision) REFERENCES role_revisions
);
CREATE TABLE legacy_role_pins (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id uuid NOT NULL,
    role_id uuid NOT NULL,
    revision bigint NOT NULL,
    membership_id uuid NOT NULL,
    branch_id uuid,
    scope text NOT NULL CHECK (scope IN ('ORGANIZATION','BRANCH')),
    CHECK ((scope='BRANCH')=(branch_id IS NOT NULL)),
    UNIQUE NULLS NOT DISTINCT(organization_id,role_id,membership_id,branch_id),
    FOREIGN KEY(organization_id,role_id,revision) REFERENCES role_revisions,
    FOREIGN KEY(organization_id,membership_id) REFERENCES memberships(organization_id,id),
    FOREIGN KEY(organization_id,branch_id) REFERENCES branches(organization_id,id)
);

DO $$
DECLARE tab text;
BEGIN
    FOREACH tab IN ARRAY ARRAY['role_revisions','role_revision_entries','legacy_role_pins'] LOOP
        EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',tab);
        EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY',tab);
        EXECUTE format('REVOKE ALL ON %I FROM PUBLIC,lab_runtime,lab_identity,lab_resolver',tab);
        EXECUTE format('CREATE POLICY capture ON %I FOR INSERT TO lab_migrator WITH CHECK(true)',tab);
        EXECUTE format('CREATE POLICY inspect ON %I FOR SELECT TO lab_migrator USING(true)',tab);
    END LOOP;
END $$;

INSERT INTO role_revisions(organization_id,role_id,revision,source_version,name,privileged,origin)
SELECT organization_id,id,1,version,name,privileged,'LEGACY' FROM roles;

INSERT INTO role_revision_entries(organization_id,role_id,revision,code,scope)
SELECT rp.organization_id,rp.role_id,1,p.code,'BINDING'
FROM role_permissions rp JOIN permissions p ON p.id=rp.permission_id;

INSERT INTO legacy_role_pins(organization_id,role_id,revision,membership_id,branch_id,scope)
SELECT g.organization_id,g.role_id,1,b.membership_id,g.branch_id,'BRANCH'
FROM role_grants g JOIN branch_memberships b ON b.id=g.branch_membership_id
 AND b.organization_id=g.organization_id AND b.branch_id=g.branch_id
UNION ALL
SELECT organization_id,role_id,1,membership_id,NULL,'ORGANIZATION' FROM organization_role_grants;

DROP POLICY capture ON role_revisions;
DROP POLICY capture ON role_revision_entries;
DROP POLICY capture ON legacy_role_pins;
