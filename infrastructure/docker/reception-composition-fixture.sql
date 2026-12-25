-- Extend the isolated Reception fixture with overlapping package and profile selections.
\set ON_ERROR_STOP on
BEGIN;
DO $$
DECLARE
    fixture reception_fixture_tests%ROWTYPE;
    group_key uuid;
    group_revision uuid;
    actor uuid;
    group_kind text;
    group_code text;
    laboratory_role uuid;
BEGIN
    SELECT * INTO STRICT fixture FROM reception_fixture_tests WHERE code='FIXTURE_ASSAY';
    IF (SELECT count(*) FROM organizations)<>1 OR EXISTS (SELECT FROM reception_fixture_groups) THEN
        RAISE EXCEPTION 'Expected an isolated Reception fixture without compositions';
    END IF;
    SELECT created_by INTO STRICT actor FROM clinical_draft_revisions
    WHERE organization_id=fixture.organization_id AND id=fixture.configuration_revision;
    SELECT id INTO STRICT laboratory_role FROM roles
    WHERE organization_id=fixture.organization_id AND name='Synthetic Reception fixture';
    INSERT INTO role_permissions SELECT fixture.organization_id,laboratory_role,id FROM permissions
    WHERE code='package.read' ON CONFLICT DO NOTHING;
    FOREACH group_kind IN ARRAY ARRAY['PROFILE','PACKAGE'] LOOP
        group_key:=gen_random_uuid();
        group_code:='FIXTURE_'||group_kind;
        INSERT INTO composition_draft_identities(organization_id,group_id,kind,code,created_by)
        VALUES(fixture.organization_id,group_key,group_kind,group_code,actor);
        INSERT INTO composition_draft_revisions(organization_id,group_id,revision,kind,name,reason,created_by)
        VALUES(fixture.organization_id,group_key,1,group_kind,'Synthetic '||lower(group_kind),'Synthetic Reception fixture',actor)
        RETURNING id INTO group_revision;
        INSERT INTO composition_draft_members(organization_id,group_revision,ordinal,definition_revision)
        VALUES(fixture.organization_id,group_revision,0,fixture.configuration_revision);
        INSERT INTO reception_fixture_groups VALUES(fixture.organization_id,fixture.branch_id,group_revision);
    END LOOP;
END $$;
COMMIT;
