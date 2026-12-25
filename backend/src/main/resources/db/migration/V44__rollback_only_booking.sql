UPDATE access_permission_catalog SET classification='ORDINARY', assignable=true,
    description='Run isolated Phase 6 booking preview. Confirmed booking is unavailable.'
WHERE code='order.create';

CREATE TABLE patient_visits (
    organization_id uuid NOT NULL,
    branch_id uuid NOT NULL,
    id uuid NOT NULL DEFAULT gen_random_uuid(),
    patient_id uuid NOT NULL,
    created_by uuid NOT NULL,
    created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    PRIMARY KEY (organization_id,branch_id,id),
    UNIQUE (organization_id,branch_id,id,patient_id),
    FOREIGN KEY (organization_id,branch_id) REFERENCES branches(organization_id,id),
    FOREIGN KEY (organization_id,patient_id) REFERENCES patients(organization_id,id),
    FOREIGN KEY (organization_id,created_by) REFERENCES memberships(organization_id,user_id)
);

CREATE TABLE laboratory_orders (
    organization_id uuid NOT NULL,
    branch_id uuid NOT NULL,
    id uuid NOT NULL DEFAULT gen_random_uuid(),
    visit_id uuid NOT NULL,
    patient_id uuid NOT NULL,
    doctor_id uuid,
    urgent boolean NOT NULL,
    created_by uuid NOT NULL,
    created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    PRIMARY KEY (organization_id,branch_id,id),
    UNIQUE (organization_id,branch_id,visit_id),
    FOREIGN KEY (organization_id,branch_id,visit_id,patient_id)
        REFERENCES patient_visits(organization_id,branch_id,id,patient_id),
    FOREIGN KEY (organization_id,doctor_id) REFERENCES doctors(organization_id,id),
    FOREIGN KEY (organization_id,created_by) REFERENCES memberships(organization_id,user_id)
);

CREATE TABLE laboratory_order_items (
    organization_id uuid NOT NULL,
    branch_id uuid NOT NULL,
    order_id uuid NOT NULL,
    id uuid NOT NULL DEFAULT gen_random_uuid(),
    position integer NOT NULL CHECK (position BETWEEN 1 AND 50),
    configuration_revision uuid NOT NULL,
    PRIMARY KEY (organization_id,branch_id,id),
    UNIQUE (organization_id,branch_id,order_id,position),
    UNIQUE (organization_id,branch_id,order_id,configuration_revision),
    FOREIGN KEY (organization_id,branch_id,order_id) REFERENCES laboratory_orders,
    FOREIGN KEY (organization_id,branch_id,configuration_revision) REFERENCES reception_fixture_tests
);

CREATE TABLE laboratory_order_item_status (
    organization_id uuid NOT NULL,
    branch_id uuid NOT NULL,
    item_id uuid NOT NULL,
    revision smallint NOT NULL CHECK (revision BETWEEN 1 AND 3),
    state text GENERATED ALWAYS AS (CASE revision WHEN 1 THEN 'BOOKED' WHEN 2 THEN 'IN_PROGRESS'
        WHEN 3 THEN 'COMPLETED' END) STORED,
    previous_revision smallint GENERATED ALWAYS AS (nullif((revision-1)::smallint,0)) STORED,
    created_by uuid NOT NULL,
    created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    reason text NOT NULL CHECK (length(btrim(reason)) BETWEEN 1 AND 500),
    PRIMARY KEY (organization_id,branch_id,item_id,revision),
    FOREIGN KEY (organization_id,branch_id,item_id) REFERENCES laboratory_order_items,
    FOREIGN KEY (organization_id,branch_id,item_id,previous_revision) REFERENCES laboratory_order_item_status,
    FOREIGN KEY (organization_id,created_by) REFERENCES memberships(organization_id,user_id)
);

-- A transaction which leaves a visit in place cannot commit in Phase 6.
CREATE FUNCTION prevent_preview_visit_commit() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog AS $$
BEGIN
    RAISE check_violation USING MESSAGE='PHASE_6_PREVIEW_MUST_ROLL_BACK';
END $$;
REVOKE ALL ON FUNCTION prevent_preview_visit_commit() FROM PUBLIC;
CREATE CONSTRAINT TRIGGER rollback_only_visit AFTER INSERT ON patient_visits
    DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION prevent_preview_visit_commit();

DO $$
DECLARE tab text;
BEGIN
    FOREACH tab IN ARRAY ARRAY['patient_visits','laboratory_orders','laboratory_order_items','laboratory_order_item_status'] LOOP
        EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',tab);
        EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY',tab);
        EXECUTE format('REVOKE ALL ON %I FROM PUBLIC,lab_runtime,lab_identity,lab_resolver',tab);
        EXECUTE format('GRANT SELECT,INSERT ON %I TO lab_runtime',tab);
        EXECUTE format('CREATE POLICY inspect ON %I FOR SELECT TO lab_migrator USING (true)',tab);
        EXECUTE format($policy$CREATE POLICY preview_scope ON %I TO lab_runtime USING (
            organization_id=nullif(current_setting('lab.org',true),'')::uuid AND
            branch_id=nullif(current_setting('lab.branch',true),'')::uuid AND
            (SELECT valid_runtime_scope()) AND (SELECT reception_permission('order.create')) AND
            (SELECT reception_permission('patient.read')) AND (SELECT reception_permission('catalog.read')))$policy$,tab);
    END LOOP;
    FOREACH tab IN ARRAY ARRAY['patient_visits','laboratory_orders','laboratory_order_item_status'] LOOP
        EXECUTE format($policy$CREATE POLICY actor_bound ON %I AS RESTRICTIVE FOR INSERT TO lab_runtime WITH CHECK (
            created_by=nullif(current_setting('lab.actor',true),'')::uuid)$policy$,tab);
    END LOOP;
END $$;
