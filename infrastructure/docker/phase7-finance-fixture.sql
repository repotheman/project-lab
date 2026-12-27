-- Initial synthetic data only. Use a disposable clone of the Phase 6 D-7 fixture.
BEGIN;
DO $$
DECLARE org uuid;
DECLARE site uuid;
DECLARE employee uuid;
DECLARE member uuid;
DECLARE branch_member uuid;
DECLARE fixture_role uuid;
DECLARE new_rate uuid;
DECLARE source_rate uuid;
DECLARE grant_code text;
BEGIN
    IF current_database() !~ '^phase7_[a-z0-9_]+$' OR EXISTS (SELECT FROM synthetic_billing_policies) THEN
        RAISE EXCEPTION 'Expected an unused disposable Phase 7 database';
    END IF;
    SELECT o.id,b.id,m.user_id,m.id,bm.id INTO STRICT org,site,employee,member,branch_member
    FROM organizations o JOIN branches b ON b.organization_id=o.id
    JOIN memberships m ON m.organization_id=o.id
    JOIN branch_memberships bm ON (bm.organization_id,bm.branch_id,bm.membership_id)=(o.id,b.id,m.id)
    WHERE o.name='Synthetic D7 Lab' AND b.name='Branch A' AND m.login='d7-owner';

    INSERT INTO roles(organization_id,name,privileged) VALUES(org,'Synthetic finance verifier',true)
    RETURNING id INTO fixture_role;
    INSERT INTO role_permissions
        SELECT org,fixture_role,id FROM permissions WHERE code IN ('invoice.read','invoice.create','payment.collect',
            'refund.approve','invoice.correct','invoice.cancel','collections.read','price.read','package.read',
            'catalog.read','estimate.read','estimate.create','estimate.cancel','discount.apply','discount.read');
    INSERT INTO role_grants VALUES(org,site,branch_member,fixture_role);

    FOREACH grant_code IN ARRAY ARRAY['invoice.read','payment.collect'] LOOP
        INSERT INTO access_assignment_scopes(organization_id,id,administrator_id,branch_id,code,action,enabled,
            operator_ref,evidence_ref,reason)
        SELECT org,gen_random_uuid(),member,site,grant_code,action,true,gen_random_uuid(),gen_random_uuid(),
            'Synthetic assignment acceptance' FROM unnest(ARRAY['GRANT','REVOKE','RESTRICT','RELAX']) action;
    END LOOP;

    INSERT INTO synthetic_billing_policies(organization_id,branch_id,revision,currency,scale,rounding,tax_rate,tax_mode,
        estimate_validity_minutes,payment_methods,prefix,number_width,yearly_series,terms)
    VALUES(org,site,1,'SYN',2,'HALF_UP',5,'EXCLUSIVE',1440,ARRAY['CASH','CARD','UPI'],'SYNFIN',6,true,
        E'Synthetic terms only.\nUse isolated verification records.');
    INSERT INTO synthetic_invoice_orders(organization_id,branch_id,billing_label)
        SELECT org,site,'Synthetic order '||to_char(i,'FM00')||' · सीमा पाटिल' FROM generate_series(1,15)i;

    SELECT price_revision INTO STRICT source_rate FROM reception_fixture_prices
        WHERE organization_id=org AND branch_id=site AND test_revision IS NOT NULL AND generation=1;
    INSERT INTO price_draft_revisions(organization_id,list_id,revision,currency,effective_from,reason,created_by,category_kind,category_id)
        SELECT org,r.list_id,(SELECT max(s.revision)+1 FROM price_draft_revisions s
            WHERE s.organization_id=org AND s.list_id=r.list_id),r.currency,r.effective_from,'Synthetic second test price',employee,
            r.category_kind,r.category_id
        FROM price_draft_revisions r WHERE r.organization_id=org AND r.id=source_rate
        RETURNING id INTO new_rate;
    INSERT INTO price_draft_entries(organization_id,revision_id,definition_revision,amount)
        SELECT org,new_rate,configuration_revision,22.50 FROM reception_fixture_tests
        WHERE organization_id=org AND branch_id=site AND code='FIXTURE_SECOND';
    INSERT INTO price_draft_eligible_branches(organization_id,revision_id,branch_id)
        SELECT org,new_rate,site FROM price_draft_revisions r
        JOIN price_draft_lists l ON (l.organization_id,l.id)=(r.organization_id,r.list_id)
        WHERE r.organization_id=org AND r.id=new_rate AND l.branch_id IS NULL;
    INSERT INTO reception_fixture_prices(organization_id,branch_id,test_revision,price_revision,generation)
        SELECT org,site,configuration_revision,new_rate,1 FROM reception_fixture_tests
        WHERE organization_id=org AND branch_id=site AND code='FIXTURE_SECOND';
END $$;
COMMIT;
