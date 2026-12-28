-- Provision a fresh employee for the specimen authorization case on a reused synthetic booking fixture.
BEGIN;
DO $$
DECLARE lab uuid;
DECLARE source uuid;
DECLARE employee uuid;
DECLARE member uuid;
DECLARE support_role uuid;
DECLARE branch_link uuid;
DECLARE site uuid;
BEGIN
    IF current_database() NOT IN ('phase8_sprint_verify','phase8_sprint_restored')
        OR current_setting('port') <> '55489' THEN
        RAISE EXCEPTION 'Use the isolated Phase 8 specimen authorization fixture';
    END IF;
    SELECT m.organization_id,m.user_id INTO STRICT lab,source
    FROM memberships m JOIN organizations o ON o.id=m.organization_id
    WHERE o.name='Synthetic D7 Lab' AND m.login='d7-staff-nomfa';
    INSERT INTO users(password_hash)
    SELECT password_hash FROM users WHERE id=source RETURNING id INTO employee;
    INSERT INTO memberships(organization_id,user_id,login,display_name)
    VALUES(lab,employee,'d7-specimen-staff','D7 Specimen Staff') RETURNING id INTO member;
    INSERT INTO access_people(organization_id,membership_id,person_id,evidence_ref)
    VALUES(lab,member,gen_random_uuid(),gen_random_uuid());
    INSERT INTO roles(organization_id,name) VALUES(lab,'Synthetic specimen workspace') RETURNING id INTO support_role;
    INSERT INTO role_permissions SELECT lab,support_role,id FROM permissions WHERE code IN ('workspace.read','branch.read');
    FOR site IN SELECT id FROM branches WHERE organization_id=lab LOOP
        INSERT INTO branch_memberships(organization_id,branch_id,membership_id)
        VALUES(lab,site,member) RETURNING id INTO branch_link;
        INSERT INTO role_grants VALUES(lab,site,branch_link,support_role);
    END LOOP;
END $$;
COMMIT;
