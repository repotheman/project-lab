-- Run only after d7-browser-fixture.mjs on a disposable V44 database.
BEGIN;
DO $$
DECLARE
    org uuid;
    site uuid;
    staff uuid;
    actor uuid;
    link uuid;
    staff_role uuid;
    department uuid := gen_random_uuid();
    test_id uuid;
    test_revision uuid;
    fixture_code text;
BEGIN
    SELECT id INTO STRICT org FROM organizations WHERE name='Synthetic D7 Lab' AND hostname='127.0.0.1';
    IF (SELECT count(*) FROM organizations)<>1 OR EXISTS (SELECT FROM reception_fixture_tests) THEN
        RAISE EXCEPTION 'Reception requires a fresh, isolated synthetic D7 fixture';
    END IF;
    SELECT id INTO STRICT site FROM branches WHERE organization_id=org AND code='BRA';
    SELECT id,user_id INTO STRICT staff,actor FROM memberships WHERE organization_id=org AND login='d7-staff-b';
    INSERT INTO roles(organization_id,name) VALUES(org,'Synthetic Reception fixture') RETURNING id INTO staff_role;
    INSERT INTO role_permissions SELECT org,staff_role,id FROM permissions
    WHERE code IN ('workspace.read','catalog.read','estimate.create','estimate.read','estimate.cancel',
                   'patient.create','patient.read','order.create');
    INSERT INTO branch_memberships(organization_id,branch_id,membership_id) VALUES(org,site,staff) RETURNING id INTO link;
    INSERT INTO role_grants VALUES(org,site,link,staff_role);
    INSERT INTO departments(id,organization_id,code,name,created_by)
    VALUES(department,org,'FIXTURE_RECEPTION','Synthetic reception test department',actor);
    FOREACH fixture_code IN ARRAY ARRAY['FIXTURE_ASSAY','FIXTURE_SECOND'] LOOP
        test_id:=gen_random_uuid();
        INSERT INTO tests(id,organization_id,code,name,department_id,created_by)
        VALUES(test_id,org,fixture_code,'Synthetic reception assay',department,actor);
        INSERT INTO clinical_draft_revisions(organization_id,test_id,revision,department_id,definition,reason,created_by)
        VALUES(org,test_id,1,department,jsonb_build_object('name','Synthetic reception assay','shortName',fixture_code||' alias',
            'department',department,'parameters','[]'::jsonb,'specimens','[]'::jsonb),'Synthetic fixture',actor)
        RETURNING id INTO test_revision;
        INSERT INTO reception_fixture_tests(organization_id,branch_id,configuration_revision,code,name)
        VALUES(org,site,test_revision,fixture_code,'Synthetic reception assay');
    END LOOP;
    INSERT INTO doctors(id,organization_id,name,contact,created_by)
    VALUES(gen_random_uuid(),org,'Synthetic reception doctor','{}',actor);
END $$;
COMMIT;
