CREATE TABLE synthetic_estimate_successors (
    organization_id uuid NOT NULL,
    branch_id uuid NOT NULL,
    estimate_id uuid NOT NULL,
    source_estimate uuid NOT NULL,
    root_estimate uuid NOT NULL,
    created_by uuid NOT NULL,
    created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    PRIMARY KEY (organization_id,branch_id,estimate_id),
    FOREIGN KEY (organization_id,branch_id,estimate_id) REFERENCES reception_estimates,
    FOREIGN KEY (organization_id,branch_id,source_estimate) REFERENCES synthetic_issued_estimates(organization_id,branch_id,estimate_id),
    FOREIGN KEY (organization_id,branch_id,root_estimate) REFERENCES synthetic_issued_estimates(organization_id,branch_id,estimate_id),
    FOREIGN KEY (organization_id,created_by) REFERENCES memberships(organization_id,user_id),
    CHECK (estimate_id<>source_estimate AND estimate_id<>root_estimate)
);
ALTER TABLE synthetic_estimate_successors ENABLE ROW LEVEL SECURITY;
ALTER TABLE synthetic_estimate_successors FORCE ROW LEVEL SECURITY;
GRANT SELECT,INSERT ON synthetic_estimate_successors TO lab_runtime;
CREATE POLICY inspect ON synthetic_estimate_successors FOR SELECT TO lab_migrator USING (true);
CREATE POLICY read_successor ON synthetic_estimate_successors FOR SELECT TO lab_runtime USING (
    synthetic_billing_scope(organization_id,branch_id) AND reception_permission('estimate.read'));
CREATE POLICY create_successor ON synthetic_estimate_successors FOR INSERT TO lab_runtime WITH CHECK (
    synthetic_billing_scope(organization_id,branch_id) AND reception_permission('estimate.read')
    AND reception_permission('estimate.create')
    AND created_by=nullif(current_setting('lab.actor',true),'')::uuid
    AND EXISTS (SELECT FROM synthetic_booking_sites s
        WHERE (s.organization_id,s.branch_id)=(synthetic_estimate_successors.organization_id,synthetic_estimate_successors.branch_id)));

CREATE FUNCTION synthetic_estimate_root(org uuid,site uuid,estimate uuid) RETURNS uuid
LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
    SELECT coalesce((SELECT root_estimate FROM public.synthetic_estimate_successors
        WHERE (organization_id,branch_id,estimate_id)=(org,site,estimate)),estimate)
$$;
REVOKE ALL ON FUNCTION synthetic_estimate_root(uuid,uuid,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION synthetic_estimate_root(uuid,uuid,uuid) TO lab_runtime;

CREATE FUNCTION validate_synthetic_estimate_successor() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
    PERFORM pg_advisory_xact_lock(hashtextextended(NEW.organization_id||'/'||NEW.branch_id||'/'||NEW.estimate_id,643));
    -- The source is already issued. The successor is linked before issuance,
    -- so neither an existing issued estimate nor an ancestor can be reparented.
    IF EXISTS (SELECT FROM public.synthetic_issued_estimates i
        WHERE (i.organization_id,i.branch_id,i.estimate_id)=(NEW.organization_id,NEW.branch_id,NEW.estimate_id))
    THEN RAISE check_violation; END IF;
    NEW.root_estimate := public.synthetic_estimate_root(NEW.organization_id,NEW.branch_id,NEW.source_estimate);
    RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION validate_synthetic_estimate_successor() FROM PUBLIC;
CREATE TRIGGER validate_synthetic_estimate_successor BEFORE INSERT ON synthetic_estimate_successors
    FOR EACH ROW EXECUTE FUNCTION validate_synthetic_estimate_successor();

ALTER TABLE synthetic_booking_conversions ADD COLUMN lineage_root uuid;
ALTER TABLE synthetic_booking_conversions ADD FOREIGN KEY (organization_id,branch_id,lineage_root)
    REFERENCES synthetic_issued_estimates(organization_id,branch_id,estimate_id);
CREATE UNIQUE INDEX synthetic_one_conversion_per_lineage ON synthetic_booking_conversions
    (organization_id,branch_id,coalesce(lineage_root,estimate_id));

CREATE FUNCTION bind_synthetic_conversion_lineage() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
    NEW.lineage_root := public.synthetic_estimate_root(NEW.organization_id,NEW.branch_id,NEW.estimate_id);
    IF NEW.lineage_root<>NEW.estimate_id AND NOT NEW.accepted_changed_terms THEN
        RAISE check_violation;
    END IF;
    RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION bind_synthetic_conversion_lineage() FROM PUBLIC;
CREATE TRIGGER bind_synthetic_conversion_lineage BEFORE INSERT ON synthetic_booking_conversions
    FOR EACH ROW EXECUTE FUNCTION bind_synthetic_conversion_lineage();

CREATE OR REPLACE FUNCTION prevent_converted_estimate_revision() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
    IF EXISTS (SELECT FROM public.synthetic_booking_conversions c
        WHERE (c.organization_id,c.branch_id,coalesce(c.lineage_root,c.estimate_id))=
            (NEW.organization_id,NEW.branch_id,public.synthetic_estimate_root(NEW.organization_id,NEW.branch_id,NEW.estimate_id)))
    THEN RAISE check_violation USING MESSAGE='SYNTHETIC_ESTIMATE_ALREADY_CONVERTED';
    END IF;
    RETURN NEW;
END $$;
