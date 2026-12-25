ALTER TABLE reception_fixture_tests
    ADD COLUMN search_alias text,
    ADD COLUMN department_name text;

-- Only the isolated fixture loader can write these snapshots. The ordinary
-- Test Master short name is the laboratory-owned alias for a pinned test.
CREATE POLICY populate_search_metadata ON reception_fixture_tests FOR UPDATE TO lab_migrator USING (true) WITH CHECK (true);
UPDATE reception_fixture_tests f
SET search_alias=r.definition->>'shortName',department_name=d.name
FROM clinical_draft_revisions r
JOIN departments d ON (d.organization_id,d.id)=(r.organization_id,r.department_id)
WHERE (r.organization_id,r.id)=(f.organization_id,f.configuration_revision);
DROP POLICY populate_search_metadata ON reception_fixture_tests;

CREATE FUNCTION copy_reception_test_search_metadata() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog AS $$
BEGIN
    SELECT r.definition->>'shortName',d.name INTO STRICT NEW.search_alias,NEW.department_name
    FROM public.clinical_draft_revisions r
    JOIN public.departments d ON (d.organization_id,d.id)=(r.organization_id,r.department_id)
    WHERE (r.organization_id,r.id)=(NEW.organization_id,NEW.configuration_revision);
    RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION copy_reception_test_search_metadata() FROM PUBLIC;
CREATE TRIGGER fixture_search_metadata BEFORE INSERT ON reception_fixture_tests
    FOR EACH ROW EXECUTE FUNCTION copy_reception_test_search_metadata();
