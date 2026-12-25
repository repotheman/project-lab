-- Phase 6 draft-only permissions. No role grants or assignment scopes are created.
INSERT INTO permissions(code) VALUES ('visit.read'),('order.read'),('order.cancel'),('discount.apply')
ON CONFLICT (code) DO NOTHING;

UPDATE access_permission_catalog SET classification='ORDINARY', assignable=true,
    description='Branch-scoped Phase 6 estimate drafts.'
WHERE code IN ('estimate.create','estimate.read','estimate.cancel');

UPDATE access_permission_catalog SET classification='ORDINARY', assignable=false
WHERE code='estimate.convert';

INSERT INTO access_permission_catalog(code,module,display_name,description,classification,scope,assignable,requires_mfa)
VALUES ('visit.read','laboratory','Read visits','Reserved until Phase 8 visit history.','ORDINARY','BRANCH',false,false),
       ('order.read','laboratory','Read orders','Reserved until scoped order inspection is available.','ORDINARY','BRANCH',false,false),
       ('order.cancel','laboratory','Cancel orders','Reserved until Phase 8 cancellation.','PROTECTED','BRANCH',false,true),
       ('discount.apply','billing','Apply discount','Reserved until an approved discount engine is available.','PROTECTED','BRANCH',false,true)
ON CONFLICT (code) DO NOTHING;

-- Isolated environments populate this allowlist explicitly. Existing laboratory drafts are never selected automatically.
CREATE TABLE reception_fixture_tests (
    organization_id uuid NOT NULL,
    branch_id uuid NOT NULL,
    configuration_revision uuid NOT NULL,
    code text NOT NULL CHECK (code ~ '^[A-Z0-9_-]{1,24}$'),
    name text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 160),
    PRIMARY KEY (organization_id,branch_id,configuration_revision),
    UNIQUE (organization_id,branch_id,code),
    FOREIGN KEY (organization_id,branch_id) REFERENCES branches(organization_id,id),
    FOREIGN KEY (organization_id,configuration_revision) REFERENCES clinical_draft_revisions(organization_id,id)
);

CREATE TABLE reception_estimates (
    organization_id uuid NOT NULL,
    branch_id uuid NOT NULL,
    id uuid NOT NULL DEFAULT gen_random_uuid(),
    created_by uuid NOT NULL,
    created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    PRIMARY KEY (organization_id,branch_id,id),
    FOREIGN KEY (organization_id,branch_id) REFERENCES branches(organization_id,id),
    FOREIGN KEY (organization_id,created_by) REFERENCES memberships(organization_id,user_id)
);

CREATE TABLE reception_estimate_revisions (
    organization_id uuid NOT NULL,
    branch_id uuid NOT NULL,
    id uuid NOT NULL DEFAULT gen_random_uuid(),
    estimate_id uuid NOT NULL,
    revision bigint NOT NULL CHECK (revision>0),
    state text NOT NULL CHECK (state IN ('DRAFT','CANCELLED')),
    reason text NOT NULL CHECK (length(reason)<=500 AND (state='DRAFT' OR length(btrim(reason))>0)),
    created_by uuid NOT NULL,
    created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    creation_transaction xid8 NOT NULL DEFAULT pg_current_xact_id(),
    PRIMARY KEY (organization_id,branch_id,id),
    UNIQUE (organization_id,branch_id,estimate_id,revision),
    FOREIGN KEY (organization_id,branch_id,estimate_id) REFERENCES reception_estimates,
    FOREIGN KEY (organization_id,created_by) REFERENCES memberships(organization_id,user_id)
);

CREATE TABLE reception_estimate_items (
    organization_id uuid NOT NULL,
    branch_id uuid NOT NULL,
    revision_id uuid NOT NULL,
    position integer NOT NULL CHECK (position BETWEEN 1 AND 50),
    configuration_revision uuid NOT NULL,
    PRIMARY KEY (organization_id,branch_id,revision_id,position),
    UNIQUE (organization_id,branch_id,revision_id,configuration_revision),
    FOREIGN KEY (organization_id,branch_id,revision_id) REFERENCES reception_estimate_revisions,
    FOREIGN KEY (organization_id,branch_id,configuration_revision) REFERENCES reception_fixture_tests
);

CREATE FUNCTION reception_permission(permission text) RETURNS boolean
LANGUAGE sql VOLATILE SET search_path=pg_catalog AS $$
    SELECT public.bounded_assignment_active(nullif(current_setting('lab.org',true),'')::uuid)
    AND EXISTS (SELECT FROM public.verify_scope(
        nullif(current_setting('lab.ticket',true),'')::uuid,
        nullif(current_setting('lab.revision',true),'')::uuid, permission))
$$;
REVOKE ALL ON FUNCTION reception_permission(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION reception_permission(text) TO lab_runtime;

DO $$
DECLARE tab text;
BEGIN
    FOREACH tab IN ARRAY ARRAY['reception_fixture_tests','reception_estimates',
        'reception_estimate_revisions','reception_estimate_items'] LOOP
        EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',tab);
        EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY',tab);
        EXECUTE format('REVOKE ALL ON %I FROM PUBLIC,lab_runtime,lab_identity,lab_resolver',tab);
        EXECUTE format('GRANT SELECT ON %I TO lab_runtime',tab);
        EXECUTE format('CREATE POLICY inspect ON %I FOR SELECT TO lab_migrator USING (true)',tab);
        EXECUTE format($policy$CREATE POLICY branch_scope ON %I AS RESTRICTIVE TO lab_runtime USING (
            organization_id=nullif(current_setting('lab.org',true),'')::uuid
            AND branch_id=nullif(current_setting('lab.branch',true),'')::uuid
            AND (SELECT valid_runtime_scope()))$policy$,tab);
    END LOOP;
    FOREACH tab IN ARRAY ARRAY['reception_estimates','reception_estimate_revisions','reception_estimate_items'] LOOP
        EXECUTE format('GRANT INSERT ON %I TO lab_runtime',tab);
        EXECUTE format($policy$CREATE POLICY read_drafts ON %I FOR SELECT TO lab_runtime USING (
            (SELECT reception_permission('estimate.read')) OR (SELECT reception_permission('estimate.create'))
            OR (SELECT reception_permission('estimate.cancel')))$policy$,tab);
    END LOOP;
END $$;

CREATE POLICY isolated_fixture_load ON reception_fixture_tests FOR INSERT TO lab_migrator WITH CHECK (true);
CREATE POLICY fixture_read ON reception_fixture_tests FOR SELECT TO lab_runtime USING (
    (SELECT reception_permission('catalog.read')) OR (SELECT reception_permission('estimate.read'))
    OR (SELECT reception_permission('estimate.cancel')));
CREATE POLICY create_estimate ON reception_estimates FOR INSERT TO lab_runtime WITH CHECK (
    (SELECT reception_permission('estimate.create'))
    AND created_by=nullif(current_setting('lab.actor',true),'')::uuid);
CREATE POLICY append_revision ON reception_estimate_revisions FOR INSERT TO lab_runtime WITH CHECK (
    created_by=nullif(current_setting('lab.actor',true),'')::uuid
    AND creation_transaction=pg_current_xact_id()
    AND ((state='DRAFT' AND (SELECT reception_permission('estimate.create')))
        OR (state='CANCELLED' AND (SELECT reception_permission('estimate.cancel')))));
CREATE POLICY append_items ON reception_estimate_items FOR INSERT TO lab_runtime WITH CHECK (
    EXISTS (SELECT FROM reception_estimate_revisions r WHERE r.organization_id=reception_estimate_items.organization_id
        AND r.branch_id=reception_estimate_items.branch_id AND r.id=reception_estimate_items.revision_id
        AND r.creation_transaction=pg_current_xact_id() AND r.created_by=nullif(current_setting('lab.actor',true),'')::uuid));
