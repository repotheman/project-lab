CREATE TABLE parameter_drafts (
    organization_id uuid NOT NULL REFERENCES organizations,
    id uuid NOT NULL DEFAULT gen_random_uuid(),
    code text NOT NULL CHECK (code ~ '^[A-Z0-9_-]{1,24}$'),
    PRIMARY KEY (organization_id,id),
    UNIQUE (organization_id,code)
);

CREATE TABLE parameter_draft_revisions (
    organization_id uuid NOT NULL,
    id uuid NOT NULL DEFAULT gen_random_uuid(),
    parameter_id uuid NOT NULL,
    revision bigint NOT NULL CHECK (revision > 0),
    definition jsonb NOT NULL CHECK (jsonb_typeof(definition) = 'object' AND pg_column_size(definition) <= 65536),
    reason text NOT NULL CHECK (length(btrim(reason)) BETWEEN 1 AND 500),
    created_by uuid NOT NULL,
    created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    PRIMARY KEY (organization_id,id),
    UNIQUE (organization_id,parameter_id,revision),
    FOREIGN KEY (organization_id,parameter_id) REFERENCES parameter_drafts(organization_id,id),
    FOREIGN KEY (organization_id,created_by) REFERENCES memberships(organization_id,user_id)
);

CREATE TABLE test_draft_parameter_pins (
    organization_id uuid NOT NULL,
    test_revision uuid NOT NULL,
    parameter_revision uuid NOT NULL,
    PRIMARY KEY (organization_id,test_revision,parameter_revision),
    FOREIGN KEY (organization_id,test_revision) REFERENCES clinical_draft_revisions(organization_id,id),
    FOREIGN KEY (organization_id,parameter_revision) REFERENCES parameter_draft_revisions(organization_id,id)
);
CREATE INDEX test_draft_parameter_usage ON test_draft_parameter_pins(organization_id,parameter_revision);

DO $$
DECLARE table_name text;
BEGIN
    FOREACH table_name IN ARRAY ARRAY['parameter_drafts','parameter_draft_revisions','test_draft_parameter_pins'] LOOP
        EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',table_name);
        EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY',table_name);
        EXECUTE format('GRANT SELECT,INSERT ON %I TO lab_runtime',table_name);
        EXECUTE format('CREATE POLICY inspect ON %I FOR SELECT TO lab_migrator USING (true)',table_name);
        EXECUTE format($policy$
            CREATE POLICY workspace ON %I TO lab_runtime USING (
                organization_id=nullif(current_setting('lab.org',true),'')::uuid
                AND (SELECT public.valid_runtime_scope())
                AND EXISTS (SELECT FROM public.verify_organization_scope(
                    nullif(current_setting('lab.ticket',true),'')::uuid,
                    nullif(current_setting('lab.revision',true),'')::uuid,'catalog.read'))
                AND EXISTS (SELECT FROM public.verify_organization_scope(
                    nullif(current_setting('lab.ticket',true),'')::uuid,
                    nullif(current_setting('lab.revision',true),'')::uuid,'catalog.manage'))
            )
        $policy$,table_name);
    END LOOP;
END $$;
CREATE POLICY author ON parameter_draft_revisions AS RESTRICTIVE FOR INSERT TO lab_runtime
    WITH CHECK (created_by=nullif(current_setting('lab.actor',true),'')::uuid);

CREATE FUNCTION pin_test_draft_parameters() RETURNS trigger
 LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
    INSERT INTO public.test_draft_parameter_pins(organization_id,test_revision,parameter_revision)
     SELECT NEW.organization_id,NEW.id,(p->>'sourceRevision')::uuid
       FROM jsonb_array_elements(NEW.definition->'parameters') p
      WHERE p->>'sourceRevision' IS NOT NULL;
    RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION pin_test_draft_parameters() FROM PUBLIC;
CREATE TRIGGER pin_reusable_parameters AFTER INSERT ON clinical_draft_revisions
    FOR EACH ROW EXECUTE FUNCTION pin_test_draft_parameters();
