ALTER TABLE reception_fixture_tests ADD COLUMN clinical_revision bigint;
CREATE POLICY populate_clinical_revision ON reception_fixture_tests FOR UPDATE TO lab_migrator USING (true) WITH CHECK (true);
UPDATE reception_fixture_tests f SET clinical_revision=r.revision
FROM clinical_draft_revisions r
WHERE (r.organization_id,r.id)=(f.organization_id,f.configuration_revision);
DROP POLICY populate_clinical_revision ON reception_fixture_tests;
ALTER TABLE reception_fixture_tests
    ALTER COLUMN clinical_revision SET NOT NULL,
    ADD CHECK (clinical_revision>0),
    ADD UNIQUE (organization_id,branch_id,code,clinical_revision),
    DROP CONSTRAINT reception_fixture_tests_organization_id_branch_id_code_key;

CREATE FUNCTION copy_reception_test_revision_number() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog AS $$
BEGIN
    SELECT r.revision INTO STRICT NEW.clinical_revision FROM public.clinical_draft_revisions r
    WHERE (r.organization_id,r.id)=(NEW.organization_id,NEW.configuration_revision);
    RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION copy_reception_test_revision_number() FROM PUBLIC;
CREATE TRIGGER fixture_revision_number BEFORE INSERT ON reception_fixture_tests
    FOR EACH ROW EXECUTE FUNCTION copy_reception_test_revision_number();
