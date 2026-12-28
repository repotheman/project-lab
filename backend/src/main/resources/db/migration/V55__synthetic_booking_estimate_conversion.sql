CREATE TABLE synthetic_booking_conversions (
    organization_id uuid NOT NULL,
    branch_id uuid NOT NULL,
    estimate_id uuid NOT NULL,
    estimate_revision bigint NOT NULL,
    order_id uuid NOT NULL,
    patient_id uuid NOT NULL,
    accepted_expiry boolean NOT NULL,
    accepted_changed_terms boolean NOT NULL,
    created_by uuid NOT NULL,
    created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    PRIMARY KEY (organization_id,branch_id,estimate_id),
    UNIQUE (organization_id,branch_id,order_id),
    FOREIGN KEY (organization_id,branch_id,estimate_id) REFERENCES synthetic_issued_estimates(organization_id,branch_id,estimate_id),
    FOREIGN KEY (organization_id,branch_id,estimate_id,estimate_revision) REFERENCES reception_estimate_revisions
        (organization_id,branch_id,estimate_id,revision),
    FOREIGN KEY (organization_id,branch_id,order_id) REFERENCES synthetic_booked_orders,
    FOREIGN KEY (organization_id,patient_id) REFERENCES patients(organization_id,id),
    FOREIGN KEY (organization_id,created_by) REFERENCES memberships(organization_id,user_id)
);
ALTER TABLE synthetic_booking_conversions ENABLE ROW LEVEL SECURITY;
ALTER TABLE synthetic_booking_conversions FORCE ROW LEVEL SECURITY;
GRANT SELECT,INSERT ON synthetic_booking_conversions TO lab_runtime;
CREATE POLICY inspect ON synthetic_booking_conversions FOR SELECT TO lab_migrator USING (true);
CREATE POLICY read_conversion ON synthetic_booking_conversions FOR SELECT TO lab_runtime USING (
    synthetic_billing_scope(organization_id,branch_id) AND reception_permission('estimate.read'));
CREATE POLICY create_conversion ON synthetic_booking_conversions FOR INSERT TO lab_runtime WITH CHECK (
    synthetic_booking_allowed(organization_id,branch_id)
    AND reception_permission('estimate.read') AND reception_permission('estimate.convert')
    AND created_by=nullif(current_setting('lab.actor',true),'')::uuid
    AND EXISTS (
        SELECT FROM synthetic_booked_orders o WHERE (o.organization_id,o.branch_id,o.id,o.patient_id)=
            (synthetic_booking_conversions.organization_id,synthetic_booking_conversions.branch_id,
             synthetic_booking_conversions.order_id,synthetic_booking_conversions.patient_id)
          AND o.creation_xid=pg_current_xact_id()
    )
    AND EXISTS (
        SELECT FROM synthetic_issued_estimates e WHERE (e.organization_id,e.branch_id,e.estimate_id,e.draft_revision)=
            (synthetic_booking_conversions.organization_id,synthetic_booking_conversions.branch_id,
             synthetic_booking_conversions.estimate_id,synthetic_booking_conversions.estimate_revision)
    )
);

CREATE FUNCTION prevent_converted_estimate_revision() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
    IF EXISTS (SELECT FROM public.synthetic_booking_conversions c
        WHERE (c.organization_id,c.branch_id,c.estimate_id)=(NEW.organization_id,NEW.branch_id,NEW.estimate_id))
    THEN RAISE check_violation USING MESSAGE='SYNTHETIC_ESTIMATE_ALREADY_CONVERTED';
    END IF;
    RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION prevent_converted_estimate_revision() FROM PUBLIC;
CREATE TRIGGER synthetic_estimate_converted BEFORE INSERT ON reception_estimate_revisions
    FOR EACH ROW EXECUTE FUNCTION prevent_converted_estimate_revision();
