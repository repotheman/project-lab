ALTER TABLE synthetic_booked_specimens ADD COLUMN replaces_id uuid,
    ADD COLUMN replacement_reason text CHECK (length(btrim(replacement_reason)) BETWEEN 1 AND 500),
    ADD FOREIGN KEY (organization_id,branch_id,order_id,replaces_id) REFERENCES synthetic_booked_specimens,
    ADD CHECK (replaces_id IS NULL OR replaces_id<>id),
    ADD CHECK ((replaces_id IS NULL)=(replacement_reason IS NULL)),
    ADD UNIQUE (organization_id,branch_id,replaces_id);

CREATE TABLE synthetic_specimen_rejection_reasons (
    organization_id uuid NOT NULL,
    branch_id uuid NOT NULL,
    code text NOT NULL CHECK (code ~ '^[A-Z0-9_]{2,32}$'),
    description text NOT NULL CHECK (length(btrim(description)) BETWEEN 1 AND 160),
    PRIMARY KEY (organization_id,branch_id,code),
    FOREIGN KEY (organization_id,branch_id) REFERENCES synthetic_booking_sites
);
ALTER TABLE synthetic_specimen_rejection_reasons ENABLE ROW LEVEL SECURITY;
ALTER TABLE synthetic_specimen_rejection_reasons FORCE ROW LEVEL SECURITY;
GRANT SELECT ON synthetic_specimen_rejection_reasons TO lab_runtime;
CREATE POLICY inspect ON synthetic_specimen_rejection_reasons FOR SELECT TO lab_migrator USING (true);
CREATE POLICY load_fixture ON synthetic_specimen_rejection_reasons FOR INSERT TO lab_migrator WITH CHECK (true);
CREATE POLICY scoped_read ON synthetic_specimen_rejection_reasons FOR SELECT TO lab_runtime USING (
    synthetic_billing_scope(organization_id,branch_id) AND reception_permission('sample.reject'));

ALTER TABLE synthetic_specimen_events ADD COLUMN rejection_code text,
    ADD FOREIGN KEY (organization_id,branch_id,rejection_code) REFERENCES synthetic_specimen_rejection_reasons;
-- Before V58, isolated rejection evidence used reason text only. Existing events remain immutable.
ALTER TABLE synthetic_specimen_events ADD CONSTRAINT synthetic_rejection_reason
    CHECK ((state='REJECTED')=(rejection_code IS NOT NULL)) NOT VALID;

CREATE POLICY replace_fixture ON synthetic_booked_specimens FOR INSERT TO lab_migrator WITH CHECK (replaces_id IS NOT NULL);
CREATE POLICY ordinary_plan ON synthetic_booked_specimens AS RESTRICTIVE FOR INSERT TO lab_runtime
    WITH CHECK (replaces_id IS NULL);

CREATE FUNCTION replace_synthetic_specimen(parent uuid, expected integer, replacement uuid, reason text) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE original public.synthetic_booked_specimens%ROWTYPE;
DECLARE actor uuid := nullif(current_setting('lab.actor',true),'')::uuid;
DECLARE org uuid := nullif(current_setting('lab.org',true),'')::uuid;
DECLARE site uuid := nullif(current_setting('lab.branch',true),'')::uuid;
DECLARE prefix text;
BEGIN
    IF NOT (public.synthetic_billing_scope(org,site) AND public.reception_permission('sample.read')
        AND public.reception_permission('sample.collect')) THEN
        RAISE insufficient_privilege;
    END IF;
    SELECT s.* INTO STRICT original FROM public.synthetic_booked_specimens s
    WHERE (s.organization_id,s.branch_id,s.id)=(org,site,parent);
    PERFORM pg_advisory_xact_lock(hashtextextended(org||'/'||site||'/'||parent,654));
    IF EXISTS (SELECT FROM public.synthetic_booked_specimens s
        WHERE (s.organization_id,s.branch_id,s.replaces_id)=(org,site,parent))
    OR NOT EXISTS (
        SELECT FROM public.synthetic_specimen_events e
        WHERE (e.organization_id,e.branch_id,e.specimen_id,e.version,e.state)=(org,site,parent,expected,'REJECTED')
        AND e.version=(SELECT max(h.version) FROM public.synthetic_specimen_events h
            WHERE (h.organization_id,h.branch_id,h.specimen_id)=(org,site,parent))
    ) THEN RAISE check_violation USING MESSAGE='SYNTHETIC_SPECIMEN_REPLACEMENT_UNAVAILABLE';
    END IF;
    SELECT s.sample_prefix INTO STRICT prefix FROM public.synthetic_booking_sites s
        WHERE (s.organization_id,s.branch_id)=(org,site);
    INSERT INTO public.synthetic_booked_specimens(organization_id,branch_id,order_id,id,sample_number,
        specimen_revision,container_revision,grouping_ref,created_by,replaces_id,replacement_reason)
    VALUES (org,site,original.order_id,replacement,prefix||'-'||upper(replacement::text),original.specimen_revision,
        original.container_revision,original.grouping_ref,actor,parent,reason);
    RETURN replacement;
END $$;
REVOKE ALL ON FUNCTION replace_synthetic_specimen(uuid,integer,uuid,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION replace_synthetic_specimen(uuid,integer,uuid,text) TO lab_runtime;
