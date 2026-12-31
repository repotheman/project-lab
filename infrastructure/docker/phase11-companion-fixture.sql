-- Disposable Phase 10 delivery database only. This creates a second independently priced test.
\set ON_ERROR_STOP on
\getenv fixture REPORT_TEST_FIXTURE
SELECT 1 / (:'fixture'='phase11-disposable' AND current_database()='labbuddy'
  AND inet_server_addr()='127.0.0.1' AND inet_server_port()=20558)::integer;
DO $$
DECLARE f record; new_price uuid; base_id uuid; pair_id uuid:=gen_random_uuid(); test_key uuid:=gen_random_uuid();
BEGIN
 SELECT configuration_revision INTO STRICT base_id FROM reception_fixture_tests WHERE code='FIXTURE_RESULT';
 IF EXISTS(SELECT FROM reception_fixture_tests WHERE code='P11_PAIR') THEN RETURN; END IF;
 INSERT INTO tests(id,organization_id,department_id,code,name,created_by)
 SELECT test_key,organization_id,department_id,'P11_PAIR','Synthetic companion assay',created_by
 FROM clinical_draft_revisions WHERE id=base_id;
 INSERT INTO clinical_draft_revisions(id,organization_id,test_id,revision,department_id,definition,reason,created_by)
 SELECT pair_id,organization_id,test_key,1,department_id,definition,'Isolated multi-item report test',created_by
 FROM clinical_draft_revisions WHERE id=base_id;
      SELECT d.organization_id, ft.branch_id, r.list_id, r.created_by, r.currency,
        r.effective_from,r.category_kind,r.category_id INTO STRICT f
      FROM reception_fixture_tests ft JOIN clinical_draft_revisions d ON d.id=ft.configuration_revision
      JOIN reception_fixture_prices fp ON (fp.organization_id,fp.branch_id,fp.test_revision)=(d.organization_id,ft.branch_id,d.id)
      JOIN price_draft_revisions r ON (r.organization_id,r.id)=(d.organization_id,fp.price_revision)
      WHERE d.id=base_id ORDER BY fp.generation DESC LIMIT 1;
      INSERT INTO reception_fixture_tests(organization_id,branch_id,configuration_revision,code,name)
      VALUES(f.organization_id,f.branch_id,pair_id,'P11_PAIR','Synthetic companion assay');
      INSERT INTO price_draft_revisions(organization_id,list_id,revision,currency,effective_from,reason,
          created_by,category_kind,category_id)
      SELECT f.organization_id,f.list_id,max(p.revision)+1,f.currency,f.effective_from,
        'Synthetic companion price',f.created_by,f.category_kind,f.category_id
      FROM price_draft_revisions p WHERE (p.organization_id,p.list_id)=(f.organization_id,f.list_id)
      RETURNING id INTO new_price;
      INSERT INTO price_draft_eligible_branches VALUES(f.organization_id,new_price,f.branch_id);
      INSERT INTO price_draft_entries VALUES(f.organization_id,new_price,pair_id,11.25);
      INSERT INTO reception_fixture_prices(organization_id,branch_id,test_revision,price_revision,generation)
      VALUES(f.organization_id,f.branch_id,pair_id,new_price,1);
      INSERT INTO test_draft_specimen_pins
      SELECT organization_id,pair_id,specimen_revision FROM test_draft_specimen_pins WHERE test_revision=base_id
      ON CONFLICT DO NOTHING;
      INSERT INTO synthetic_booking_requirements(organization_id,branch_id,test_revision,specimen_revision,
          container_revision,quantity,unit,result_processing_required)
      SELECT organization_id,branch_id,pair_id,specimen_revision,container_revision,quantity,unit,false
      FROM synthetic_booking_requirements WHERE test_revision=base_id;
    END $$;
