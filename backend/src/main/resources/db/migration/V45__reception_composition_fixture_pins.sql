CREATE TABLE reception_fixture_groups (
    organization_id uuid NOT NULL,
    branch_id uuid NOT NULL,
    configuration_revision uuid NOT NULL,
    PRIMARY KEY (organization_id,branch_id,configuration_revision),
    FOREIGN KEY (organization_id,branch_id) REFERENCES branches(organization_id,id),
    FOREIGN KEY (organization_id,configuration_revision) REFERENCES composition_draft_revisions(organization_id,id)
);
ALTER TABLE reception_fixture_groups ENABLE ROW LEVEL SECURITY;
ALTER TABLE reception_fixture_groups FORCE ROW LEVEL SECURITY;
REVOKE ALL ON reception_fixture_groups FROM PUBLIC,lab_runtime,lab_identity,lab_resolver;
GRANT SELECT ON reception_fixture_groups TO lab_runtime;
CREATE POLICY inspect ON reception_fixture_groups FOR SELECT TO lab_migrator USING (true);
CREATE POLICY fixture_load ON reception_fixture_groups FOR INSERT TO lab_migrator WITH CHECK (true);
CREATE POLICY workspace ON reception_fixture_groups FOR SELECT TO lab_runtime USING (
    organization_id=nullif(current_setting('lab.org',true),'')::uuid
    AND branch_id=nullif(current_setting('lab.branch',true),'')::uuid
    AND (SELECT valid_runtime_scope())
    AND ((SELECT reception_permission('catalog.read')) OR (SELECT reception_permission('estimate.read'))));

CREATE FUNCTION verify_reception_fixture_test_code() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog AS $$
BEGIN
    IF NOT EXISTS (SELECT FROM public.clinical_draft_revisions r JOIN public.tests t
        ON (t.organization_id,t.id)=(r.organization_id,r.test_id)
        WHERE r.organization_id=NEW.organization_id AND r.id=NEW.configuration_revision AND t.code=NEW.code)
    THEN RAISE check_violation USING MESSAGE='RECEPTION_FIXTURE_TEST_CODE_MISMATCH';
    END IF;
    RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION verify_reception_fixture_test_code() FROM PUBLIC;
CREATE TRIGGER canonical_test_code BEFORE INSERT ON reception_fixture_tests
    FOR EACH ROW EXECUTE FUNCTION verify_reception_fixture_test_code();

ALTER TABLE reception_estimate_items ADD COLUMN composition_revision uuid;
ALTER TABLE laboratory_order_items ADD COLUMN composition_revision uuid;
ALTER TABLE reception_estimate_items
    ADD FOREIGN KEY (organization_id,branch_id,composition_revision) REFERENCES reception_fixture_groups,
    ADD FOREIGN KEY (organization_id,composition_revision,configuration_revision)
        REFERENCES composition_draft_members(organization_id,group_revision,definition_revision);
ALTER TABLE laboratory_order_items
    ADD FOREIGN KEY (organization_id,branch_id,composition_revision) REFERENCES reception_fixture_groups,
    ADD FOREIGN KEY (organization_id,composition_revision,configuration_revision)
        REFERENCES composition_draft_members(organization_id,group_revision,definition_revision);
