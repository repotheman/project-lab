-- Explicitly provisioned synthetic branches only. No automatic grants or assignment scopes.
INSERT INTO permissions(code) VALUES
    ('sample.read'),('sample.label'),('sample.receive'),('sample.reject'),('sample.process')
ON CONFLICT (code) DO NOTHING;

INSERT INTO access_permission_catalog(code,module,display_name,description,classification,scope,assignable,requires_mfa)
VALUES
    ('sample.read','specimen','Read specimens','Inspect synthetic specimen tracking.','ORDINARY','BRANCH',true,false),
    ('sample.label','specimen','Print specimen labels','Generate private synthetic labels.','ORDINARY','BRANCH',true,false),
    ('sample.receive','specimen','Receive specimens','Record synthetic laboratory receipt.','ORDINARY','BRANCH',true,false),
    ('sample.reject','specimen','Reject specimens','Record synthetic specimen rejection.','PROTECTED','BRANCH',true,true),
    ('sample.process','specimen','Process specimens','Record permitted synthetic processing transitions.','PROTECTED','BRANCH',true,true)
ON CONFLICT (code) DO NOTHING;

UPDATE access_permission_catalog SET assignable=true,
    classification=CASE WHEN code='order.cancel' THEN 'PROTECTED' ELSE 'ORDINARY' END,
    requires_mfa=(code='order.cancel'),
    description='Branch-scoped synthetic booking and specimen workflows.'
WHERE code IN ('order.create','order.read','order.cancel','visit.read','estimate.convert','sample.collect');

CREATE TABLE synthetic_booking_sites (
    organization_id uuid NOT NULL,
    branch_id uuid NOT NULL,
    sample_prefix text NOT NULL CHECK (sample_prefix ~ '^[A-Z0-9]{2,12}$'),
    PRIMARY KEY (organization_id,branch_id),
    FOREIGN KEY (organization_id,branch_id) REFERENCES branches(organization_id,id)
);

CREATE TABLE synthetic_booking_requirements (
    organization_id uuid NOT NULL,
    branch_id uuid NOT NULL,
    id uuid NOT NULL DEFAULT gen_random_uuid(),
    test_revision uuid NOT NULL,
    specimen_revision uuid NOT NULL,
    container_revision uuid NOT NULL,
    grouping_ref uuid,
    quantity numeric NOT NULL CHECK (quantity>0 AND quantity<'Infinity'::numeric),
    unit text NOT NULL CHECK (length(btrim(unit)) BETWEEN 1 AND 32),
    PRIMARY KEY (organization_id,branch_id,id),
    UNIQUE (organization_id,branch_id,id,test_revision),
    FOREIGN KEY (organization_id,branch_id) REFERENCES synthetic_booking_sites,
    FOREIGN KEY (organization_id,branch_id,test_revision) REFERENCES reception_fixture_tests,
    FOREIGN KEY (organization_id,test_revision,specimen_revision) REFERENCES test_draft_specimen_pins,
    FOREIGN KEY (organization_id,specimen_revision,container_revision) REFERENCES specimen_draft_container_pins
);
CREATE INDEX synthetic_booking_requirements_test
    ON synthetic_booking_requirements(organization_id,branch_id,test_revision);

CREATE TABLE synthetic_booked_visits (
    organization_id uuid NOT NULL,
    branch_id uuid NOT NULL,
    id uuid NOT NULL,
    patient_id uuid NOT NULL,
    created_by uuid NOT NULL,
    created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    creation_xid xid8 NOT NULL DEFAULT pg_current_xact_id() CHECK (creation_xid=pg_current_xact_id()),
    PRIMARY KEY (organization_id,branch_id,id),
    UNIQUE (organization_id,branch_id,id,patient_id),
    FOREIGN KEY (organization_id,branch_id) REFERENCES synthetic_booking_sites,
    FOREIGN KEY (organization_id,patient_id) REFERENCES patients(organization_id,id),
    FOREIGN KEY (organization_id,created_by) REFERENCES memberships(organization_id,user_id)
);
CREATE INDEX synthetic_booked_patient_history
    ON synthetic_booked_visits(organization_id,branch_id,patient_id,created_at DESC,id);

CREATE TABLE synthetic_booked_orders (
    organization_id uuid NOT NULL,
    branch_id uuid NOT NULL,
    id uuid NOT NULL,
    visit_id uuid NOT NULL,
    patient_id uuid NOT NULL,
    doctor_id uuid,
    urgent boolean NOT NULL,
    quote_digest text NOT NULL CHECK (quote_digest ~ '^[a-f0-9]{64}$'),
    created_by uuid NOT NULL,
    created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    creation_xid xid8 NOT NULL DEFAULT pg_current_xact_id() CHECK (creation_xid=pg_current_xact_id()),
    PRIMARY KEY (organization_id,branch_id,id),
    UNIQUE (organization_id,branch_id,visit_id),
    FOREIGN KEY (organization_id,branch_id,visit_id,patient_id)
        REFERENCES synthetic_booked_visits(organization_id,branch_id,id,patient_id),
    FOREIGN KEY (organization_id,doctor_id) REFERENCES doctors(organization_id,id),
    FOREIGN KEY (organization_id,created_by) REFERENCES memberships(organization_id,user_id),
    FOREIGN KEY (organization_id,branch_id,id) REFERENCES synthetic_invoice_orders DEFERRABLE INITIALLY DEFERRED
);
CREATE INDEX synthetic_booked_orders_recent ON synthetic_booked_orders(organization_id,branch_id,created_at DESC,id);

CREATE TABLE synthetic_booked_items (
    organization_id uuid NOT NULL,
    branch_id uuid NOT NULL,
    order_id uuid NOT NULL,
    test_revision uuid NOT NULL,
    id uuid NOT NULL DEFAULT gen_random_uuid(),
    invoice_id uuid NOT NULL,
    group_revision uuid,
    service_name text NOT NULL CHECK (length(btrim(service_name)) BETWEEN 1 AND 160),
    PRIMARY KEY (organization_id,branch_id,order_id,test_revision),
    UNIQUE (organization_id,branch_id,id),
    FOREIGN KEY (organization_id,branch_id,order_id) REFERENCES synthetic_booked_orders,
    FOREIGN KEY (organization_id,branch_id,invoice_id,test_revision) REFERENCES synthetic_financial_line_services,
    FOREIGN KEY (organization_id,branch_id,group_revision) REFERENCES reception_fixture_groups
);

CREATE TABLE synthetic_booked_specimens (
    organization_id uuid NOT NULL,
    branch_id uuid NOT NULL,
    order_id uuid NOT NULL,
    id uuid NOT NULL,
    sample_number text NOT NULL CHECK (sample_number ~ '^[A-Z0-9-]{3,60}$'),
    specimen_revision uuid NOT NULL,
    container_revision uuid NOT NULL,
    grouping_ref uuid,
    created_by uuid NOT NULL,
    created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    PRIMARY KEY (organization_id,branch_id,order_id,id),
    UNIQUE (organization_id,branch_id,id),
    UNIQUE (organization_id,branch_id,sample_number),
    FOREIGN KEY (organization_id,branch_id,order_id) REFERENCES synthetic_booked_orders,
    FOREIGN KEY (organization_id,specimen_revision,container_revision) REFERENCES specimen_draft_container_pins,
    FOREIGN KEY (organization_id,created_by) REFERENCES memberships(organization_id,user_id)
);

CREATE TABLE synthetic_booked_specimen_links (
    organization_id uuid NOT NULL,
    branch_id uuid NOT NULL,
    order_id uuid NOT NULL,
    specimen_id uuid NOT NULL,
    test_revision uuid NOT NULL,
    requirement_id uuid NOT NULL,
    PRIMARY KEY (organization_id,branch_id,order_id,requirement_id),
    FOREIGN KEY (organization_id,branch_id,order_id,specimen_id) REFERENCES synthetic_booked_specimens,
    FOREIGN KEY (organization_id,branch_id,order_id,test_revision) REFERENCES synthetic_booked_items,
    FOREIGN KEY (organization_id,branch_id,requirement_id,test_revision)
        REFERENCES synthetic_booking_requirements(organization_id,branch_id,id,test_revision)
);

CREATE FUNCTION synthetic_booking_allowed(org uuid, site uuid) RETURNS boolean
LANGUAGE sql VOLATILE SET search_path=pg_catalog AS $$
    SELECT public.synthetic_billing_scope(org,site)
        AND EXISTS (SELECT FROM public.synthetic_booking_sites s
            WHERE (s.organization_id,s.branch_id)=(org,site))
        AND public.reception_permission('order.create')
        AND public.reception_permission('patient.read')
        AND public.reception_permission('catalog.read')
        AND public.reception_permission('price.read')
        AND public.reception_permission('invoice.create')
        AND public.reception_permission('invoice.read')
$$;
REVOKE ALL ON FUNCTION synthetic_booking_allowed(uuid,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION synthetic_booking_allowed(uuid,uuid) TO lab_runtime;

DO $$
DECLARE tab text;
BEGIN
    FOREACH tab IN ARRAY ARRAY['synthetic_booking_sites','synthetic_booking_requirements',
        'synthetic_booked_visits','synthetic_booked_orders','synthetic_booked_items',
        'synthetic_booked_specimens','synthetic_booked_specimen_links'] LOOP
        EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',tab);
        EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY',tab);
        EXECUTE format('GRANT SELECT ON %I TO lab_runtime',tab);
        EXECUTE format('CREATE POLICY inspect ON %I FOR SELECT TO lab_migrator USING (true)',tab);
    END LOOP;
    FOREACH tab IN ARRAY ARRAY['synthetic_booking_sites','synthetic_booking_requirements'] LOOP
        EXECUTE format('CREATE POLICY load_fixture ON %I FOR INSERT TO lab_migrator WITH CHECK (true)',tab);
        EXECUTE format('CREATE POLICY scope_read ON %I FOR SELECT TO lab_runtime USING
            (synthetic_billing_scope(organization_id,branch_id))',tab);
    END LOOP;
    FOREACH tab IN ARRAY ARRAY['synthetic_booked_visits','synthetic_booked_orders','synthetic_booked_items',
        'synthetic_booked_specimens','synthetic_booked_specimen_links'] LOOP
        EXECUTE format('GRANT INSERT ON %I TO lab_runtime',tab);
        EXECUTE format('CREATE POLICY book ON %I FOR INSERT TO lab_runtime WITH CHECK
            (synthetic_booking_allowed(organization_id,branch_id))',tab);
        EXECUTE format('CREATE POLICY book_read ON %I FOR SELECT TO lab_runtime USING
            (synthetic_booking_allowed(organization_id,branch_id))',tab);
    END LOOP;
    FOREACH tab IN ARRAY ARRAY['synthetic_booked_visits','synthetic_booked_orders','synthetic_booked_specimens'] LOOP
        EXECUTE format('CREATE POLICY actor_bound ON %I AS RESTRICTIVE FOR INSERT TO lab_runtime WITH CHECK
            (created_by=nullif(current_setting(''lab.actor'',true),'''')::uuid)',tab);
    END LOOP;
    FOREACH tab IN ARRAY ARRAY['synthetic_booked_items','synthetic_booked_specimens',
        'synthetic_booked_specimen_links'] LOOP
        EXECUTE format('CREATE POLICY seal_at_commit ON %1$I AS RESTRICTIVE FOR INSERT TO lab_runtime WITH CHECK
            (EXISTS (SELECT FROM synthetic_booked_orders o WHERE
                (o.organization_id,o.branch_id,o.id)=(%1$I.organization_id,%1$I.branch_id,%1$I.order_id)
                AND o.creation_xid=pg_current_xact_id()))',tab);
    END LOOP;
END $$;

-- This trigger can only create the matching financial identity for a just-inserted scoped booking.
CREATE FUNCTION link_synthetic_booking_financial_identity() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
    INSERT INTO public.synthetic_invoice_orders(organization_id,branch_id,id,billing_label)
        VALUES (NEW.organization_id,NEW.branch_id,NEW.id,'Synthetic booking '||NEW.id);
    RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION link_synthetic_booking_financial_identity() FROM PUBLIC;
CREATE TRIGGER synthetic_booking_financial_identity AFTER INSERT ON synthetic_booked_orders
    FOR EACH ROW EXECUTE FUNCTION link_synthetic_booking_financial_identity();

-- Seal visit, order, invoice coverage and specimen requirements together at commit.
CREATE FUNCTION validate_synthetic_booking() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE invoice uuid;
BEGIN
    SELECT i.id INTO invoice FROM public.synthetic_invoices i
    WHERE (i.organization_id,i.branch_id,i.order_id)=(NEW.organization_id,NEW.branch_id,NEW.id);
    IF invoice IS NULL OR NOT EXISTS (
        SELECT FROM public.synthetic_booked_items b
        WHERE (b.organization_id,b.branch_id,b.order_id)=(NEW.organization_id,NEW.branch_id,NEW.id)
    ) OR EXISTS (
        SELECT FROM public.synthetic_financial_line_services f
        WHERE (f.organization_id,f.branch_id,f.document_id)=(NEW.organization_id,NEW.branch_id,invoice)
          AND NOT EXISTS (
            SELECT FROM public.synthetic_booked_items b
            WHERE (b.organization_id,b.branch_id,b.order_id,b.invoice_id,b.test_revision)=
                (f.organization_id,f.branch_id,NEW.id,invoice,f.test_revision)
          )
    ) OR EXISTS (
        SELECT FROM public.synthetic_booked_items b
        WHERE (b.organization_id,b.branch_id,b.order_id)=(NEW.organization_id,NEW.branch_id,NEW.id)
          AND (b.invoice_id<>invoice OR NOT EXISTS (
            SELECT FROM public.synthetic_booking_requirements r
            WHERE (r.organization_id,r.branch_id,r.test_revision)=(b.organization_id,b.branch_id,b.test_revision)
          ) OR EXISTS (
            SELECT FROM public.synthetic_booking_requirements r
            WHERE (r.organization_id,r.branch_id,r.test_revision)=(b.organization_id,b.branch_id,b.test_revision)
              AND NOT EXISTS (
                SELECT FROM public.synthetic_booked_specimen_links l
                JOIN public.synthetic_booked_specimens s ON (s.organization_id,s.branch_id,s.order_id,s.id)=
                    (l.organization_id,l.branch_id,l.order_id,l.specimen_id)
                WHERE (l.organization_id,l.branch_id,l.order_id,l.requirement_id)=
                    (r.organization_id,r.branch_id,b.order_id,r.id)
                  AND s.specimen_revision=r.specimen_revision AND s.container_revision=r.container_revision
                  AND s.grouping_ref IS NOT DISTINCT FROM r.grouping_ref
              )
          ))
    ) THEN
        RAISE check_violation USING MESSAGE='SYNTHETIC_BOOKING_INCOMPLETE';
    END IF;
    RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION validate_synthetic_booking() FROM PUBLIC;
CREATE CONSTRAINT TRIGGER synthetic_booking_complete AFTER INSERT ON synthetic_booked_orders
    DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION validate_synthetic_booking();

CREATE FUNCTION require_synthetic_visit_order() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
    IF NOT EXISTS (SELECT FROM public.synthetic_booked_orders o
        WHERE (o.organization_id,o.branch_id,o.visit_id)=(NEW.organization_id,NEW.branch_id,NEW.id)
          AND o.creation_xid=NEW.creation_xid) THEN
        RAISE check_violation USING MESSAGE='SYNTHETIC_VISIT_REQUIRES_ORDER';
    END IF;
    RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION require_synthetic_visit_order() FROM PUBLIC;
CREATE CONSTRAINT TRIGGER synthetic_visit_complete AFTER INSERT ON synthetic_booked_visits
    DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION require_synthetic_visit_order();
