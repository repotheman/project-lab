-- Phase 5A.1-C expand only. Nothing here enables a permission or changes a live grant.
CREATE TABLE authority_registry (
    code text PRIMARY KEY,
    permission_id uuid UNIQUE,
    state text NOT NULL CHECK (state IN ('RESERVED','DORMANT','BASELINE')),
    risk_tier text CHECK (risk_tier IN ('R1','R2','R3','R4')),
    owner_request boolean NOT NULL DEFAULT false,
    CHECK ((state='RESERVED') = (permission_id IS NULL)),
    CHECK (NOT owner_request OR
        (state='BASELINE' AND risk_tier IS NOT NULL AND risk_tier IN ('R1','R2')))
);
ALTER TABLE permissions ADD UNIQUE(id,code);
ALTER TABLE authority_registry ADD FOREIGN KEY(permission_id,code) REFERENCES permissions(id,code);
INSERT INTO authority_registry(code,permission_id,state)
SELECT code,id,CASE WHEN code IN (
    'workspace.read','organization.read','organization.manage','branch.read','branch.manage',
    'employee.manage','role.manage','template.manage','patient.read','patient.create',
    'patient.update','patient.notes','doctor.manage','catalog.read','catalog.manage'
) THEN 'BASELINE' ELSE 'DORMANT' END FROM permissions;
-- Not a permissions row. Neither the role editor nor an operator can assign this reservation.
INSERT INTO authority_registry(code,state) VALUES ('refund.approve','RESERVED')
ON CONFLICT (code) DO NOTHING;
REVOKE ALL ON authority_registry FROM PUBLIC,lab_runtime,lab_identity;
GRANT SELECT ON authority_registry TO lab_resolver;

-- Preserve exactly the V10 state at upgrade. Do not follow subsequent edits or infer
-- a mandate. Compare against current bindings again under lock before any cutover.
LOCK TABLE roles,role_permissions,role_grants,organization_role_grants IN SHARE MODE;
CREATE TABLE authority_role_baseline (
    organization_id uuid NOT NULL,
    role_id uuid NOT NULL,
    source_version bigint NOT NULL,
    name text NOT NULL,
    privileged boolean NOT NULL,
    codes text[] NOT NULL,
    captured_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (organization_id,role_id),
    FOREIGN KEY (organization_id,role_id) REFERENCES roles(organization_id,id)
);
CREATE TABLE authority_binding_baseline (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id uuid NOT NULL,
    role_id uuid NOT NULL,
    membership_id uuid NOT NULL,
    branch_id uuid,
    scope text NOT NULL CHECK (scope IN ('BRANCH','ORGANIZATION')),
    CHECK ((scope='BRANCH') = (branch_id IS NOT NULL)),
    UNIQUE NULLS NOT DISTINCT(organization_id,membership_id,branch_id,role_id),
    FOREIGN KEY (organization_id,role_id) REFERENCES authority_role_baseline(organization_id,role_id),
    FOREIGN KEY (organization_id,membership_id) REFERENCES memberships(organization_id,id),
    FOREIGN KEY (organization_id,branch_id) REFERENCES branches(organization_id,id)
);
DO $$
DECLARE tab text;
BEGIN
    FOREACH tab IN ARRAY ARRAY['authority_role_baseline','authority_binding_baseline'] LOOP
        EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',tab);
        EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY',tab);
        EXECUTE format('REVOKE ALL ON %I FROM PUBLIC,lab_runtime,lab_identity,lab_resolver',tab);
        EXECUTE format('CREATE POLICY capture ON %I FOR INSERT TO lab_migrator WITH CHECK(true)',tab);
        EXECUTE format('CREATE POLICY inspect ON %I FOR SELECT TO lab_migrator USING(true)',tab);
    END LOOP;
END $$;
INSERT INTO authority_role_baseline(organization_id,role_id,source_version,name,privileged,codes)
SELECT r.organization_id,r.id,r.version,r.name,r.privileged,ARRAY(
    SELECT p.code FROM role_permissions rp JOIN permissions p ON p.id=rp.permission_id
    WHERE rp.organization_id=r.organization_id AND rp.role_id=r.id ORDER BY p.code)
FROM roles r;
INSERT INTO authority_binding_baseline(organization_id,role_id,membership_id,branch_id,scope)
SELECT g.organization_id,g.role_id,b.membership_id,g.branch_id,'BRANCH'
FROM role_grants g JOIN branch_memberships b ON b.id=g.branch_membership_id
 AND b.organization_id=g.organization_id AND b.branch_id=g.branch_id
UNION ALL
SELECT organization_id,role_id,membership_id,NULL,'ORGANIZATION' FROM organization_role_grants;
DROP POLICY capture ON authority_role_baseline;
DROP POLICY capture ON authority_binding_baseline;
