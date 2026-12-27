-- Isolated discount policy inputs for financial quotation acceptance.
BEGIN;
DO $$
DECLARE org uuid;
DECLARE site uuid;
DECLARE employee uuid;
DECLARE member uuid;
DECLARE restrictor uuid;
DECLARE definition uuid;
DECLARE revision uuid;
BEGIN
    IF current_database() !~ '^phase7_[a-z0-9_]+$' THEN
        RAISE EXCEPTION 'Expected a disposable Phase 7 database';
    END IF;
    SELECT p.organization_id,p.branch_id,m.user_id,m.id INTO STRICT org,site,employee,member
    FROM synthetic_billing_policies p JOIN memberships m ON m.organization_id=p.organization_id
    WHERE p.revision=1 AND m.login='d7-owner';
    SELECT user_id INTO STRICT restrictor FROM memberships WHERE organization_id=org AND login='d7-limited';
    INSERT INTO discount_draft_definitions(organization_id,code,kind,created_by)
        VALUES(org,'SYN_FINANCE','PERCENTAGE',employee) RETURNING id INTO definition;
    INSERT INTO discount_draft_revisions(organization_id,definition_id,kind,revision,name,active,max_value,unit,
        override_mode,requires_reason,requires_approval_ref,allow_manual_entry,effective_from,reason,created_by)
    VALUES(org,definition,'PERCENTAGE',1,'Synthetic finance discount',true,20,'PERCENT','TIGHTEN_ONLY',true,false,true,
        '2026-01-01Z','Synthetic quotation fixture',employee) RETURNING id INTO revision;
    INSERT INTO discount_draft_eligible_branches VALUES(org,revision,site);
    INSERT INTO discount_draft_restrictions(organization_id,membership_id,branch_id,definition_id,operation_code,
        field_name,kind,ceiling,unit,valid_from,approved_change_ref,reason,created_by)
    VALUES(org,member,site,definition,'discount.apply','maxValue','CEILING',5,'PERCENT','2026-01-01Z',
        gen_random_uuid(),'Synthetic employee discount cap',restrictor);
END $$;
COMMIT;
