-- ADR-34. Empty private assignments. No staged grants, authorizations or reviewers imported.
CREATE TABLE mvp_permissions (
    code text PRIMARY KEY REFERENCES permissions(code),
    classification text NOT NULL CHECK(classification IN ('ORDINARY','PROTECTED','RESERVED')),
    scope text NOT NULL CHECK(scope IN ('BRANCH','EITHER','ORGANIZATION')),
    enabled boolean NOT NULL DEFAULT false,
    CHECK (NOT enabled OR classification<>'RESERVED')
);
INSERT INTO mvp_permissions(code,classification,scope,enabled)
SELECT code, CASE
    WHEN code IN ('workspace.read','patient.read','patient.create','catalog.read') THEN 'ORDINARY'
    WHEN code IN ('employee.manage','organization.manage','role.manage','branch.manage','patient.update',
        'patient.notes','catalog.manage','audit.read','doctor.manage','template.manage','result.verify',
        'report.authorize','payment.collect','invoice.create') THEN 'PROTECTED'
    ELSE 'RESERVED' END,
    CASE WHEN code='catalog.read' THEN 'EITHER' WHEN code='catalog.manage' THEN 'ORGANIZATION' ELSE 'BRANCH' END,
    code IN ('workspace.read','patient.read','patient.create','catalog.read')
FROM permissions;
REVOKE ALL ON mvp_permissions FROM PUBLIC,lab_runtime,lab_identity,lab_resolver;

-- Verified person keys come from independent operator evidence. Never use a login as person identity.
CREATE TABLE mvp_people (
    organization_id uuid NOT NULL,
    membership_id uuid NOT NULL,
    person_id uuid NOT NULL,
    evidence uuid NOT NULL,
    PRIMARY KEY(organization_id,membership_id),
    UNIQUE(organization_id,evidence),
    FOREIGN KEY(organization_id,membership_id) REFERENCES memberships(organization_id,id)
);
CREATE TABLE mvp_assignment_scopes (
    organization_id uuid NOT NULL,
    id uuid NOT NULL,
    administrator uuid NOT NULL,
    branch_id uuid,
    code text NOT NULL REFERENCES mvp_permissions,
    action text NOT NULL CHECK(action IN ('GRANT','REVOKE','RESTRICT','RELAX')),
    enabled boolean NOT NULL,
    version bigint GENERATED ALWAYS AS IDENTITY,
    PRIMARY KEY(organization_id,id),
    FOREIGN KEY(organization_id,administrator) REFERENCES mvp_people,
    FOREIGN KEY(organization_id,branch_id) REFERENCES branches(organization_id,id)
);
CREATE INDEX mvp_scope_lookup ON mvp_assignment_scopes(organization_id,administrator,branch_id,code,action,version DESC);
CREATE TABLE mvp_employee_changes (
    organization_id uuid NOT NULL,
    request_id uuid NOT NULL,
    actor uuid NOT NULL,
    employee uuid NOT NULL,
    branch_id uuid,
    action text NOT NULL CHECK(action IN ('GRANT','REVOKE','RESTRICT','RELAX')),
    role_id uuid,
    reason text NOT NULL CHECK(length(btrim(reason)) BETWEEN 1 AND 500),
    version bigint GENERATED ALWAYS AS IDENTITY,
    PRIMARY KEY(organization_id,request_id),
    FOREIGN KEY(organization_id,actor) REFERENCES mvp_people,
    FOREIGN KEY(organization_id,employee) REFERENCES mvp_people,
    FOREIGN KEY(organization_id,branch_id) REFERENCES branches(organization_id,id),
    FOREIGN KEY(organization_id,role_id) REFERENCES roles(organization_id,id),
    CHECK(actor<>employee),
    CHECK(role_id IS NULL OR action IN ('GRANT','REVOKE'))
);
CREATE INDEX mvp_employee_lookup ON mvp_employee_changes(organization_id,employee,branch_id,version DESC);
CREATE TABLE mvp_change_codes (
    organization_id uuid NOT NULL,
    request_id uuid NOT NULL,
    code text NOT NULL REFERENCES mvp_permissions,
    authority_id uuid NOT NULL,
    restored_by uuid,
    PRIMARY KEY(organization_id,request_id,code),
    FOREIGN KEY(organization_id,request_id) REFERENCES mvp_employee_changes,
    FOREIGN KEY(organization_id,authority_id) REFERENCES mvp_assignment_scopes,
    FOREIGN KEY(organization_id,restored_by) REFERENCES mvp_assignment_scopes
);
DO $$
DECLARE tab text;
BEGIN
    FOREACH tab IN ARRAY ARRAY['mvp_people','mvp_assignment_scopes','mvp_employee_changes','mvp_change_codes'] LOOP
        EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',tab);
        EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY',tab);
        EXECUTE format('REVOKE ALL ON %I FROM PUBLIC,lab_runtime,lab_identity,lab_resolver',tab);
        EXECUTE format('CREATE POLICY inspect ON %I FOR SELECT TO lab_migrator USING(true)',tab);
        EXECUTE format('CREATE POLICY append ON %I FOR INSERT TO lab_migrator WITH CHECK(true)',tab);
        IF tab<>'mvp_change_codes' THEN
            EXECUTE format('CREATE TRIGGER authority AFTER INSERT ON %I FOR EACH ROW EXECUTE FUNCTION bump_authority()',tab);
        END IF;
    END LOOP;
END $$;
