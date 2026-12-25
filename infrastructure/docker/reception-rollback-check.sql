-- Run as the native test harness administrator after registering a synthetic patient.
\set ON_ERROR_STOP on
BEGIN;
DO $$
DECLARE
    fixture reception_fixture_tests%ROWTYPE;
    patient uuid;
    employee uuid;
    visit uuid;
    booking uuid;
    line uuid;
BEGIN
    SELECT * INTO STRICT fixture FROM reception_fixture_tests WHERE code='FIXTURE_ASSAY'
    ORDER BY clinical_revision DESC LIMIT 1;
    SELECT id,created_by INTO STRICT patient,employee FROM patients
    WHERE organization_id=fixture.organization_id AND full_name LIKE 'Synthetic preview patient %'
    ORDER BY created_at DESC LIMIT 1;
    INSERT INTO patient_visits(organization_id,branch_id,patient_id,created_by)
    VALUES(fixture.organization_id,fixture.branch_id,patient,employee) RETURNING id INTO visit;
    INSERT INTO laboratory_orders(organization_id,branch_id,visit_id,patient_id,urgent,created_by)
    VALUES(fixture.organization_id,fixture.branch_id,visit,patient,false,employee) RETURNING id INTO booking;
    INSERT INTO laboratory_order_items(organization_id,branch_id,order_id,position,configuration_revision)
    VALUES(fixture.organization_id,fixture.branch_id,booking,1,fixture.configuration_revision) RETURNING id INTO line;
    INSERT INTO laboratory_order_item_status(organization_id,branch_id,item_id,revision,created_by,reason)
    VALUES(fixture.organization_id,fixture.branch_id,line,1,employee,'Synthetic initial status');
    BEGIN
        INSERT INTO laboratory_order_item_status(organization_id,branch_id,item_id,revision,created_by,reason)
        VALUES(fixture.organization_id,fixture.branch_id,line,3,employee,'Synthetic invalid status jump');
        RAISE EXCEPTION 'An order item skipped its intermediate state';
    EXCEPTION WHEN foreign_key_violation THEN
        NULL;
    END;
    INSERT INTO laboratory_order_item_status(organization_id,branch_id,item_id,revision,created_by,reason)
    VALUES(fixture.organization_id,fixture.branch_id,line,2,employee,'Synthetic started work');
    INSERT INTO laboratory_order_item_status(organization_id,branch_id,item_id,revision,created_by,reason)
    VALUES(fixture.organization_id,fixture.branch_id,line,3,employee,'Synthetic completed work');
    IF (SELECT array_agg(state ORDER BY revision) FROM laboratory_order_item_status
        WHERE organization_id=fixture.organization_id AND branch_id=fixture.branch_id AND item_id=line)
        IS DISTINCT FROM ARRAY['BOOKED','IN_PROGRESS','COMPLETED'] THEN
        RAISE EXCEPTION 'Invalid order history';
    END IF;
END $$;
ROLLBACK;
DO $$
BEGIN
    IF EXISTS (SELECT FROM patient_visits) OR EXISTS (SELECT FROM laboratory_orders)
       OR EXISTS (SELECT FROM laboratory_order_items) OR EXISTS (SELECT FROM laboratory_order_item_status) THEN
        RAISE EXCEPTION 'Preview lifecycle left durable rows';
    END IF;
END $$;
