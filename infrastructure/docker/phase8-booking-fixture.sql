-- Apply only to a disposable database restored from the Phase 7 synthetic finance fixture.
BEGIN;
DO $$
DECLARE org uuid;
DECLARE site uuid;
DECLARE actor uuid;
DECLARE administrator uuid;
DECLARE finance_role uuid;
DECLARE approval_role uuid;
DECLARE container_model uuid;
DECLARE container_version uuid;
DECLARE specimen_model uuid;
DECLARE specimen_version uuid;
DECLARE shared_group uuid := gen_random_uuid();
BEGIN
    IF current_database() !~ '^phase8_[a-z0-9_]+$' THEN
        RAISE EXCEPTION 'Expected an isolated Phase 8 database';
    END IF;
    SELECT o.id,b.id,m.user_id,m.id,r.id INTO STRICT org,site,actor,administrator,finance_role
    FROM organizations o
    JOIN branches b ON b.organization_id=o.id AND b.name='Branch A'
    JOIN memberships m ON m.organization_id=o.id AND m.login='d7-owner'
    JOIN roles r ON r.organization_id=o.id AND r.name='Synthetic finance verifier'
    WHERE o.name='Synthetic D7 Lab';
    INSERT INTO synthetic_booking_sites VALUES(org,site,'SYN');
    INSERT INTO synthetic_specimen_rejection_reasons VALUES(org,site,'SYN_VERIFY','Synthetic fixture rejection');
    INSERT INTO access_assignment_scopes(organization_id,id,administrator_id,branch_id,code,action,enabled,
        operator_ref,evidence_ref,reason)
    SELECT org,gen_random_uuid(),administrator,site,'sample.read',action,true,gen_random_uuid(),gen_random_uuid(),
        'Synthetic specimen assignment check' FROM unnest(ARRAY['GRANT','REVOKE','RESTRICT']) action;
    INSERT INTO role_permissions
        SELECT org,finance_role,id FROM permissions WHERE code IN (
            'patient.read','patient.create','order.create','order.read','visit.read','estimate.convert',
            'sample.read','sample.label','sample.collect','sample.receive','sample.process','sample.reject',
            'order.cancel')
        ON CONFLICT DO NOTHING;
    INSERT INTO roles(organization_id,name,privileged)
        VALUES(org,'Synthetic booking cancellation reviewer',true) RETURNING id INTO approval_role;
    INSERT INTO role_permissions
        SELECT org,approval_role,id FROM permissions WHERE code IN
            ('workspace.read','branch.read','order.read','invoice.read','invoice.cancel.approve');
    INSERT INTO role_grants
        SELECT org,site,bm.id,approval_role FROM branch_memberships bm JOIN memberships m
            ON (m.organization_id,m.id)=(bm.organization_id,bm.membership_id)
        WHERE bm.organization_id=org AND bm.branch_id=site AND m.login='d7-limited';
    INSERT INTO synthetic_specimen_label_templates VALUES(org,site,1,300,90,'Synthetic D7 Lab - Branch A');

    INSERT INTO container_drafts(organization_id,code) VALUES(org,'SYN_PHASE8_CONTAINER') RETURNING id INTO container_model;
    INSERT INTO container_draft_revisions(organization_id,container_id,revision,definition,reason,created_by)
        VALUES(org,container_model,1,'{"name":"Synthetic fixture container"}','Isolated booking verification',actor)
        RETURNING id INTO container_version;
    INSERT INTO specimen_drafts(organization_id,code) VALUES(org,'SYN_PHASE8_MATERIAL') RETURNING id INTO specimen_model;
    INSERT INTO specimen_draft_revisions(organization_id,specimen_id,revision,definition,reason,created_by)
        VALUES(org,specimen_model,1,jsonb_build_object('material','Synthetic fixture material',
            'containerSourceRevision',container_version),'Isolated booking verification',actor)
        RETURNING id INTO specimen_version;

    INSERT INTO test_draft_specimen_pins
        SELECT org,configuration_revision,specimen_version FROM reception_fixture_tests
        WHERE organization_id=org AND branch_id=site AND code IN ('FIXTURE_ASSAY','FIXTURE_SECOND');
    INSERT INTO synthetic_booking_requirements
        (organization_id,branch_id,test_revision,specimen_revision,container_revision,grouping_ref,quantity,unit)
        SELECT org,site,configuration_revision,specimen_version,container_version,shared_group,1,'SYN'
        FROM reception_fixture_tests WHERE organization_id=org AND branch_id=site
          AND code IN ('FIXTURE_ASSAY','FIXTURE_SECOND');
    INSERT INTO synthetic_booking_requirements
        (organization_id,branch_id,test_revision,specimen_revision,container_revision,quantity,unit)
        SELECT org,site,configuration_revision,specimen_version,container_version,1,'SYN'
        FROM reception_fixture_tests WHERE organization_id=org AND branch_id=site AND code='FIXTURE_SECOND';
END $$;
COMMIT;
