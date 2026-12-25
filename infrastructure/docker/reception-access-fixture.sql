-- Additional independent operator scopes for the Reception access browser test.
BEGIN;
DO $$
DECLARE
    org uuid; owner_member uuid; employee uuid; site uuid; link uuid; baseline uuid; operation text;
    other_lab uuid; other_site uuid; other_user uuid; other_member uuid;
BEGIN
    SELECT id INTO STRICT org FROM organizations WHERE name='Synthetic D7 Lab' AND hostname='127.0.0.1';
    IF (SELECT count(*) FROM organizations)<>1 OR NOT EXISTS (SELECT FROM reception_fixture_tests) THEN
        RAISE EXCEPTION 'Reception access test requires the isolated fixture';
    END IF;
    SELECT id INTO STRICT owner_member FROM memberships WHERE organization_id=org AND login='d7-owner';
    SELECT id INTO STRICT employee FROM memberships WHERE organization_id=org AND login='d7-staff-nomfa';
    INSERT INTO roles(organization_id,name) VALUES(org,'Synthetic Reception read fixture') RETURNING id INTO baseline;
    INSERT INTO role_permissions SELECT org,baseline,id FROM permissions
        WHERE code IN ('workspace.read','catalog.read','estimate.read');
    FOR site IN SELECT id FROM branches WHERE organization_id=org LOOP
        INSERT INTO branch_memberships(organization_id,branch_id,membership_id) VALUES(org,site,employee) RETURNING id INTO link;
        INSERT INTO role_grants VALUES(org,site,link,baseline);
    END LOOP;
    SELECT id INTO STRICT site FROM branches WHERE organization_id=org AND code='BRA';
    FOREACH operation IN ARRAY ARRAY['GRANT','REVOKE','RESTRICT','RELAX'] LOOP
        INSERT INTO access_assignment_scopes(organization_id,id,administrator_id,branch_id,code,action,
            enabled,operator_ref,evidence_ref,reason)
        VALUES(org,gen_random_uuid(),owner_member,site,'estimate.create',operation,true,
            gen_random_uuid(),gen_random_uuid(),'Synthetic independent Reception assignment scope');
    END LOOP;

    INSERT INTO organizations(name,hostname) VALUES('Synthetic Reception Lab B','localhost') RETURNING id INTO other_lab;
    INSERT INTO access_org_config(organization_id,bounded_assignment,enabled_by_operator,evidence_ref)
    VALUES(other_lab,true,gen_random_uuid(),gen_random_uuid());
    INSERT INTO branches(organization_id,code,name) VALUES(other_lab,'B1','Reception isolate') RETURNING id INTO other_site;
    INSERT INTO users(password_hash)
    SELECT u.password_hash FROM users u JOIN memberships m ON m.user_id=u.id
    WHERE m.organization_id=org AND m.id=employee RETURNING id INTO other_user;
    INSERT INTO memberships(organization_id,user_id,login,display_name)
    VALUES(other_lab,other_user,'reception-isolate','Reception Isolate') RETURNING id INTO other_member;
    INSERT INTO access_people(organization_id,membership_id,person_id,evidence_ref)
    VALUES(other_lab,other_member,gen_random_uuid(),gen_random_uuid());
    INSERT INTO branch_memberships(organization_id,branch_id,membership_id)
    VALUES(other_lab,other_site,other_member) RETURNING id INTO link;
    INSERT INTO roles(organization_id,name) VALUES(other_lab,'Synthetic Reception isolate') RETURNING id INTO baseline;
    INSERT INTO role_permissions SELECT other_lab,baseline,id FROM permissions
        WHERE code IN ('workspace.read','catalog.read','estimate.read','estimate.create','order.create','patient.read');
    INSERT INTO role_grants VALUES(other_lab,other_site,link,baseline);
END $$;
COMMIT;
