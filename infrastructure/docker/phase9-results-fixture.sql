-- Explicit fixtures for disposable synthetic Phase 9 verification.
BEGIN;
DO $$
DECLARE fixture record;
DECLARE definition_id uuid;
DECLARE revision_id uuid;
DECLARE price_id uuid;
DECLARE role_id uuid;
BEGIN
    IF current_database() NOT IN ('phase9_synthetic_verify','phase9_synthetic_final','phase9_synthetic_v73') OR current_setting('port')<>'55489' THEN
        RAISE EXCEPTION 'Use the isolated Phase 9 verification database';
    END IF;
    SELECT f.organization_id,f.branch_id,d.department_id,d.created_by,d.definition,r.list_id,r.currency,
           r.category_kind,r.category_id,r.effective_from,f.configuration_revision
    INTO STRICT fixture
    FROM reception_fixture_tests f JOIN clinical_draft_revisions d
      ON (d.organization_id,d.id)=(f.organization_id,f.configuration_revision)
    JOIN reception_fixture_prices fp ON (fp.organization_id,fp.branch_id,fp.test_revision)=
        (f.organization_id,f.branch_id,f.configuration_revision)
    JOIN price_draft_revisions r ON (r.organization_id,r.id)=(fp.organization_id,fp.price_revision)
    WHERE f.code='FIXTURE_ASSAY' ORDER BY d.revision DESC,fp.generation DESC LIMIT 1;

    SELECT id INTO STRICT role_id FROM roles WHERE organization_id=fixture.organization_id AND name='Synthetic finance verifier';
    INSERT INTO role_permissions SELECT fixture.organization_id,role_id,id FROM permissions
        WHERE code IN ('worklist.read','result.read','result.enter') ON CONFLICT DO NOTHING;
    INSERT INTO tests(id,organization_id,department_id,code,name,created_by)
    VALUES(gen_random_uuid(),fixture.organization_id,fixture.department_id,'FIXTURE_RESULT','Synthetic result fixture',fixture.created_by)
    RETURNING id INTO definition_id;
    INSERT INTO clinical_draft_revisions(organization_id,test_id,revision,department_id,definition,reason,created_by)
    VALUES(fixture.organization_id,definition_id,1,fixture.department_id,
        fixture.definition||'{"name":"Synthetic result fixture","timing":{"startEvent":"ORDER_REGISTERED","endEvent":"RESULT_ENTERED","minutes":"60"},"parameters":[
          {"code":"VALUE","label":"Synthetic numeric value","kind":"NUMERIC","unit":{"code":"1","label":"Synthetic scalar"},
            "decimalPlaces":2,"options":[],"ranges":[
              {"criteria":"Synthetic reference","display":"Synthetic interval","lower":1,"includeLower":true,"upper":10,"includeUpper":true,"purpose":"REFERENCE"},
              {"criteria":"Synthetic flag","display":"Synthetic critical band","lower":20,"includeLower":true,"purpose":"CRITICAL"}]},
          {"code":"CHOICE","label":"Synthetic option","kind":"QUALITATIVE","options":["A","B"],"ranges":[]},
          {"code":"NOTE","label":"Synthetic description","kind":"DESCRIPTIVE","options":[],"ranges":[]},
          {"code":"DOUBLE","label":"Synthetic doubled value","kind":"NUMERIC","unit":{"code":"1","label":"Synthetic scalar"},
            "decimalPlaces":2,"formula":"[VALUE] * 2","options":[],"ranges":[]}
        ]}'::jsonb,'Synthetic result verification',fixture.created_by)
    RETURNING id INTO revision_id;

    INSERT INTO reception_fixture_tests(organization_id,branch_id,configuration_revision,code,name)
    VALUES(fixture.organization_id,fixture.branch_id,revision_id,'FIXTURE_RESULT','Synthetic result fixture');
    INSERT INTO price_draft_revisions(organization_id,list_id,revision,currency,effective_from,reason,
        created_by,category_kind,category_id)
    SELECT fixture.organization_id,fixture.list_id,max(r.revision)+1,fixture.currency,fixture.effective_from,
        'Synthetic result fixture price',fixture.created_by,fixture.category_kind,fixture.category_id
    FROM price_draft_revisions r WHERE (r.organization_id,r.list_id)=(fixture.organization_id,fixture.list_id)
    RETURNING id INTO price_id;
    INSERT INTO price_draft_eligible_branches VALUES(fixture.organization_id,price_id,fixture.branch_id);
    INSERT INTO price_draft_entries VALUES(fixture.organization_id,price_id,revision_id,11.25);
    INSERT INTO reception_fixture_prices(organization_id,branch_id,test_revision,price_revision,generation)
    VALUES(fixture.organization_id,fixture.branch_id,revision_id,price_id,1);
    INSERT INTO test_draft_specimen_pins
    SELECT organization_id,revision_id,specimen_revision FROM test_draft_specimen_pins
    WHERE (organization_id,test_revision)=(fixture.organization_id,fixture.configuration_revision)
    ON CONFLICT DO NOTHING;
    INSERT INTO synthetic_booking_requirements(organization_id,branch_id,test_revision,specimen_revision,
        container_revision,quantity,unit,result_processing_required)
    SELECT organization_id,branch_id,revision_id,specimen_revision,container_revision,quantity,unit,false
    FROM synthetic_booking_requirements
    WHERE (organization_id,branch_id,test_revision)=(fixture.organization_id,fixture.branch_id,fixture.configuration_revision)
    ORDER BY id LIMIT 1;
END $$;
COMMIT;
