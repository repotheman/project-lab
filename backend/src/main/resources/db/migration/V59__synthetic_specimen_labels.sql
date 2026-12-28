CREATE TABLE synthetic_specimen_label_templates (
    organization_id uuid NOT NULL,
    branch_id uuid NOT NULL,
    revision integer NOT NULL CHECK (revision>0),
    width_points integer NOT NULL CHECK (width_points BETWEEN 230 AND 460),
    height_points integer NOT NULL CHECK (height_points BETWEEN 72 AND 150),
    brand text NOT NULL CHECK (length(btrim(brand)) BETWEEN 1 AND 40),
    PRIMARY KEY (organization_id,branch_id,revision),
    FOREIGN KEY (organization_id,branch_id) REFERENCES synthetic_booking_sites
);

CREATE TABLE synthetic_specimen_labels (
    organization_id uuid NOT NULL,
    branch_id uuid NOT NULL,
    specimen_id uuid NOT NULL,
    template_revision integer NOT NULL,
    body bytea NOT NULL CHECK (octet_length(body) BETWEEN 1 AND 200000),
    PRIMARY KEY (organization_id,branch_id,specimen_id),
    FOREIGN KEY (organization_id,branch_id,specimen_id) REFERENCES synthetic_booked_specimens(organization_id,branch_id,id),
    FOREIGN KEY (organization_id,branch_id,template_revision) REFERENCES synthetic_specimen_label_templates
);

CREATE TABLE synthetic_specimen_label_events (
    organization_id uuid NOT NULL,
    branch_id uuid NOT NULL,
    id uuid NOT NULL,
    specimen_id uuid NOT NULL,
    kind text NOT NULL CHECK (kind IN ('ISSUED','REPRINTED')),
    reason text CHECK (length(btrim(reason)) BETWEEN 1 AND 500),
    actor_id uuid NOT NULL,
    recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    PRIMARY KEY (organization_id,branch_id,id),
    FOREIGN KEY (organization_id,branch_id,specimen_id) REFERENCES synthetic_specimen_labels,
    FOREIGN KEY (organization_id,actor_id) REFERENCES memberships(organization_id,user_id),
    CHECK ((kind='REPRINTED')=(reason IS NOT NULL))
);
CREATE INDEX synthetic_specimen_label_history
    ON synthetic_specimen_label_events(organization_id,branch_id,specimen_id,recorded_at DESC,id);

DO $$
DECLARE tab text;
BEGIN
    FOREACH tab IN ARRAY ARRAY['synthetic_specimen_label_templates','synthetic_specimen_labels','synthetic_specimen_label_events'] LOOP
        EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',tab);
        EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY',tab);
        EXECUTE format('GRANT SELECT ON %I TO lab_runtime',tab);
        EXECUTE format('CREATE POLICY inspect ON %I FOR SELECT TO lab_migrator USING (true)',tab);
        EXECUTE format('CREATE POLICY scope_read ON %I FOR SELECT TO lab_runtime USING (
            synthetic_billing_scope(organization_id,branch_id)
            AND reception_permission(''sample.read'') AND reception_permission(''sample.label''))',tab);
    END LOOP;
END $$;

CREATE POLICY load_fixture ON synthetic_specimen_label_templates FOR INSERT TO lab_migrator WITH CHECK (true);
GRANT INSERT ON synthetic_specimen_labels,synthetic_specimen_label_events TO lab_runtime;
CREATE POLICY issue_label ON synthetic_specimen_labels FOR INSERT TO lab_runtime WITH CHECK (
    synthetic_billing_scope(organization_id,branch_id) AND reception_permission('sample.read')
    AND reception_permission('sample.label'));
CREATE POLICY log_label ON synthetic_specimen_label_events FOR INSERT TO lab_runtime WITH CHECK (
    synthetic_billing_scope(organization_id,branch_id) AND reception_permission('sample.read')
    AND reception_permission('sample.label') AND actor_id=nullif(current_setting('lab.actor',true),'')::uuid
    AND (kind='ISSUED' OR EXISTS (
        SELECT FROM verify_fresh_totp_scope(nullif(current_setting('lab.ticket',true),'')::uuid,
            nullif(current_setting('lab.revision',true),'')::uuid,'sample.label',300,false))));
