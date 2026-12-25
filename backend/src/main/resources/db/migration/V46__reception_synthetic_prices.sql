CREATE TABLE reception_fixture_prices (
    organization_id uuid NOT NULL,
    branch_id uuid NOT NULL,
    id uuid NOT NULL DEFAULT gen_random_uuid(),
    test_revision uuid,
    group_revision uuid,
    price_revision uuid NOT NULL,
    generation bigint NOT NULL CHECK (generation>0),
    PRIMARY KEY (organization_id,branch_id,id),
    UNIQUE NULLS NOT DISTINCT (organization_id,branch_id,test_revision,group_revision,generation),
    CHECK (num_nonnulls(test_revision,group_revision)=1),
    FOREIGN KEY (organization_id,branch_id,test_revision) REFERENCES reception_fixture_tests,
    FOREIGN KEY (organization_id,branch_id,group_revision) REFERENCES reception_fixture_groups,
    FOREIGN KEY (organization_id,price_revision,test_revision) REFERENCES price_draft_entries,
    FOREIGN KEY (organization_id,price_revision,group_revision) REFERENCES price_draft_packages
);
ALTER TABLE reception_fixture_prices ENABLE ROW LEVEL SECURITY;
ALTER TABLE reception_fixture_prices FORCE ROW LEVEL SECURITY;
REVOKE ALL ON reception_fixture_prices FROM PUBLIC,lab_runtime,lab_identity,lab_resolver;
GRANT SELECT ON reception_fixture_prices TO lab_runtime;
CREATE POLICY inspect ON reception_fixture_prices FOR SELECT TO lab_migrator USING (true);
CREATE POLICY fixture_load ON reception_fixture_prices FOR INSERT TO lab_migrator WITH CHECK (true);
CREATE POLICY workspace ON reception_fixture_prices FOR SELECT TO lab_runtime USING (
    organization_id=nullif(current_setting('lab.org',true),'')::uuid AND
    branch_id=nullif(current_setting('lab.branch',true),'')::uuid AND
    (SELECT valid_runtime_scope()) AND (SELECT reception_permission('price.read'))
);

ALTER TABLE reception_estimate_items ADD COLUMN fixture_price_id uuid;
ALTER TABLE laboratory_order_items ADD COLUMN fixture_price_id uuid;
ALTER TABLE reception_estimate_items ADD FOREIGN KEY (organization_id,branch_id,fixture_price_id)
    REFERENCES reception_fixture_prices;
ALTER TABLE laboratory_order_items ADD FOREIGN KEY (organization_id,branch_id,fixture_price_id)
    REFERENCES reception_fixture_prices;

CREATE FUNCTION verify_reception_price_subject() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
    IF NEW.fixture_price_id IS NOT NULL AND NOT EXISTS (
        SELECT FROM public.reception_fixture_prices p WHERE p.organization_id=NEW.organization_id
        AND p.branch_id=NEW.branch_id AND p.id=NEW.fixture_price_id
        AND p.test_revision IS NOT DISTINCT FROM CASE WHEN NEW.composition_revision IS NULL
            THEN NEW.configuration_revision ELSE NULL END
        AND p.group_revision IS NOT DISTINCT FROM NEW.composition_revision
    ) THEN RAISE check_violation USING MESSAGE='RECEPTION_PRICE_SUBJECT_MISMATCH';
    END IF;
    RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION verify_reception_price_subject() FROM PUBLIC;
CREATE TRIGGER price_subject BEFORE INSERT ON reception_estimate_items
    FOR EACH ROW EXECUTE FUNCTION verify_reception_price_subject();
CREATE TRIGGER price_subject BEFORE INSERT ON laboratory_order_items
    FOR EACH ROW EXECUTE FUNCTION verify_reception_price_subject();
