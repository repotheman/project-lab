CREATE TABLE synthetic_specimen_events (
    organization_id uuid NOT NULL,
    branch_id uuid NOT NULL,
    order_id uuid NOT NULL,
    specimen_id uuid NOT NULL,
    version integer NOT NULL CHECK (version>0),
    prior_version integer GENERATED ALWAYS AS (nullif(version-1,0)) STORED,
    state text NOT NULL CHECK (state IN ('PENDING_COLLECTION','COLLECTED','RECEIVED','PROCESSING','PROCESSED','REJECTED')),
    reason text CHECK (length(btrim(reason)) BETWEEN 1 AND 500),
    actor_id uuid NOT NULL,
    recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    PRIMARY KEY (organization_id,branch_id,specimen_id,version),
    FOREIGN KEY (organization_id,branch_id,order_id,specimen_id) REFERENCES synthetic_booked_specimens,
    FOREIGN KEY (organization_id,branch_id,specimen_id,prior_version) REFERENCES synthetic_specimen_events,
    FOREIGN KEY (organization_id,actor_id) REFERENCES memberships(organization_id,user_id),
    CHECK ((version=1)=(state='PENDING_COLLECTION')),
    CHECK (state<>'REJECTED' OR reason IS NOT NULL)
);
ALTER TABLE synthetic_specimen_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE synthetic_specimen_events FORCE ROW LEVEL SECURITY;
GRANT SELECT,INSERT ON synthetic_specimen_events TO lab_runtime;
CREATE POLICY inspect ON synthetic_specimen_events FOR SELECT TO lab_migrator USING (true);
CREATE POLICY record_plan ON synthetic_specimen_events FOR INSERT TO lab_migrator WITH CHECK (version=1);
CREATE POLICY read_history ON synthetic_specimen_events FOR SELECT TO lab_runtime USING (
    synthetic_billing_scope(organization_id,branch_id) AND reception_permission('sample.read'));
CREATE POLICY record_transition ON synthetic_specimen_events FOR INSERT TO lab_runtime WITH CHECK (
    synthetic_billing_scope(organization_id,branch_id)
    AND actor_id=nullif(current_setting('lab.actor',true),'')::uuid
    AND reception_permission('sample.read')
    AND CASE state
        WHEN 'COLLECTED' THEN reception_permission('sample.collect')
        WHEN 'RECEIVED' THEN reception_permission('sample.receive')
        WHEN 'REJECTED' THEN reception_permission('sample.reject') AND EXISTS (
            SELECT FROM verify_fresh_totp_scope(nullif(current_setting('lab.ticket',true),'')::uuid,
                nullif(current_setting('lab.revision',true),'')::uuid,'sample.reject',300,false))
        WHEN 'PROCESSING' THEN reception_permission('sample.process') AND EXISTS (
            SELECT FROM verify_fresh_totp_scope(nullif(current_setting('lab.ticket',true),'')::uuid,
                nullif(current_setting('lab.revision',true),'')::uuid,'sample.process',300,false))
        WHEN 'PROCESSED' THEN reception_permission('sample.process') AND EXISTS (
            SELECT FROM verify_fresh_totp_scope(nullif(current_setting('lab.ticket',true),'')::uuid,
                nullif(current_setting('lab.revision',true),'')::uuid,'sample.process',300,false))
        ELSE false
    END
);

CREATE POLICY specimen_tracking ON synthetic_booked_specimens FOR SELECT TO lab_runtime USING (
    synthetic_billing_scope(organization_id,branch_id) AND reception_permission('sample.read'));
CREATE POLICY specimen_order_tracking ON synthetic_booked_orders FOR SELECT TO lab_runtime USING (
    synthetic_billing_scope(organization_id,branch_id)
    AND (reception_permission('sample.read') OR reception_permission('order.read') OR reception_permission('visit.read')));
CREATE POLICY order_items_tracking ON synthetic_booked_items FOR SELECT TO lab_runtime USING (
    synthetic_billing_scope(organization_id,branch_id) AND reception_permission('order.read'));
CREATE POLICY visit_tracking ON synthetic_booked_visits FOR SELECT TO lab_runtime USING (
    synthetic_billing_scope(organization_id,branch_id) AND reception_permission('visit.read') AND reception_permission('patient.read'));

CREATE FUNCTION record_synthetic_specimen_plan() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
    INSERT INTO public.synthetic_specimen_events(organization_id,branch_id,order_id,specimen_id,version,state,actor_id)
        VALUES(NEW.organization_id,NEW.branch_id,NEW.order_id,NEW.id,1,'PENDING_COLLECTION',NEW.created_by);
    RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION record_synthetic_specimen_plan() FROM PUBLIC;
CREATE TRIGGER synthetic_specimen_planned AFTER INSERT ON synthetic_booked_specimens
    FOR EACH ROW EXECUTE FUNCTION record_synthetic_specimen_plan();

CREATE FUNCTION validate_synthetic_specimen_transition() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE previous text;
BEGIN
    IF NEW.version=1 THEN RETURN NEW; END IF;
    SELECT e.state INTO previous FROM public.synthetic_specimen_events e
    WHERE (e.organization_id,e.branch_id,e.specimen_id,e.version)=
        (NEW.organization_id,NEW.branch_id,NEW.specimen_id,NEW.version-1);
    IF NOT coalesce(CASE NEW.state
        WHEN 'COLLECTED' THEN previous='PENDING_COLLECTION'
        WHEN 'RECEIVED' THEN previous='COLLECTED'
        WHEN 'PROCESSING' THEN previous='RECEIVED'
        WHEN 'PROCESSED' THEN previous='PROCESSING'
        WHEN 'REJECTED' THEN previous IN ('COLLECTED','RECEIVED','PROCESSING')
        ELSE false END,false)
    THEN RAISE check_violation USING MESSAGE='SYNTHETIC_SPECIMEN_TRANSITION_INVALID';
    END IF;
    RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION validate_synthetic_specimen_transition() FROM PUBLIC;
CREATE TRIGGER synthetic_specimen_transition BEFORE INSERT ON synthetic_specimen_events
    FOR EACH ROW EXECUTE FUNCTION validate_synthetic_specimen_transition();
