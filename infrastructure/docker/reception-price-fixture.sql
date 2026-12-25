-- Explicit synthetic proposal source. Run only on the disposable Reception fixture.
\set ON_ERROR_STOP on
BEGIN;
DO $$
DECLARE
    fixture reception_fixture_tests%ROWTYPE;
    actor uuid;
    price_category uuid;
    price_list uuid;
    rate_revision uuid;
    package_revision uuid;
    laboratory_role uuid;
    version integer;
BEGIN
    SELECT * INTO STRICT fixture FROM reception_fixture_tests WHERE code='FIXTURE_ASSAY';
    IF (SELECT count(*) FROM organizations)<>1 OR EXISTS (SELECT FROM reception_fixture_prices) THEN
        RAISE EXCEPTION 'Expected the isolated Reception fixture without prices';
    END IF;
    SELECT created_by INTO STRICT actor FROM clinical_draft_revisions
    WHERE organization_id=fixture.organization_id AND id=fixture.configuration_revision;
    SELECT g.configuration_revision INTO STRICT package_revision FROM reception_fixture_groups g
    JOIN composition_draft_revisions r ON (r.organization_id,r.id)=(g.organization_id,g.configuration_revision)
    WHERE g.organization_id=fixture.organization_id AND g.branch_id=fixture.branch_id AND r.kind='PACKAGE';
    SELECT id INTO STRICT laboratory_role FROM roles
    WHERE organization_id=fixture.organization_id AND name='Synthetic Reception fixture';
    INSERT INTO role_permissions SELECT fixture.organization_id,laboratory_role,id FROM permissions
    WHERE code='price.read' ON CONFLICT DO NOTHING;

    INSERT INTO price_draft_categories(organization_id,kind,code,name,created_by)
    VALUES(fixture.organization_id,'CUSTOMER','SYN_CUSTOMER','Synthetic customer category',actor)
    RETURNING id INTO price_category;
    INSERT INTO price_draft_lists(organization_id) VALUES(fixture.organization_id) RETURNING id INTO price_list;
    INSERT INTO price_draft_list_meta(organization_id,list_id,code,name,category_kind,category_id,currency,created_by)
    VALUES(fixture.organization_id,price_list,'SYN_RECEPTION','Synthetic Reception rates',
        'CUSTOMER',price_category,'SYN',actor);
    FOR version IN 1..2 LOOP
        INSERT INTO price_draft_revisions(organization_id,list_id,revision,currency,effective_from,
            reason,created_by,category_kind,category_id)
        VALUES(fixture.organization_id,price_list,version,'SYN','2026-01-01T00:00:00Z',
            'Synthetic Reception price fixture',actor,'CUSTOMER',price_category) RETURNING id INTO rate_revision;
        INSERT INTO price_draft_eligible_branches VALUES(fixture.organization_id,rate_revision,fixture.branch_id);
        INSERT INTO price_draft_entries VALUES(fixture.organization_id,rate_revision,fixture.configuration_revision,
            CASE version WHEN 1 THEN 10.2500 ELSE 12.5000 END);
        INSERT INTO price_draft_packages VALUES(fixture.organization_id,rate_revision,package_revision,
            CASE version WHEN 1 THEN 20.2500 ELSE 22.5000 END);
        IF version=1 THEN
            INSERT INTO reception_fixture_prices(organization_id,branch_id,test_revision,price_revision,generation)
            VALUES(fixture.organization_id,fixture.branch_id,fixture.configuration_revision,rate_revision,version);
            INSERT INTO reception_fixture_prices(organization_id,branch_id,group_revision,price_revision,generation)
            VALUES(fixture.organization_id,fixture.branch_id,package_revision,rate_revision,version);
        END IF;
    END LOOP;
END $$;
COMMIT;
